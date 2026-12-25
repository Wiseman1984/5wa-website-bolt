import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SOURCE_ID = "threat-incidents";
const ID_PAGE_SIZE = 1000;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return JSON.stringify(error);
}

async function readAllIds(database: ReturnType<typeof createClient>): Promise<{ ids: string[]; checkedAt: string }> {
  const ids: string[] = [];
  for (let pageStart = 0; ; pageStart += ID_PAGE_SIZE) {
    const { data, error } = await database
      .from("threat_incidents")
      .select("id")
      .order("id", { ascending: true })
      .range(pageStart, pageStart + ID_PAGE_SIZE - 1);
    if (error) throw error;
    const page = (data ?? []).map((row) => row.id as string);
    ids.push(...page);
    if (page.length < ID_PAGE_SIZE) {
      return { ids, checkedAt: new Date().toISOString() };
    }
  }
}

function difference(sourceIds: string[], destinationIds: string[]): { missingInDestination: string[]; missingInSource: string[] } {
  const destinationSet = new Set(destinationIds);
  const sourceSet = new Set(sourceIds);
  return {
    missingInDestination: sourceIds.filter((id) => !destinationSet.has(id)),
    missingInSource: destinationIds.filter((id) => !sourceSet.has(id)),
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  const destinationUrl = Deno.env.get("SUPABASE_URL");
  const destinationKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!destinationUrl || !destinationKey) return jsonResponse({ error: "Reconciliation service is not configured" }, 500);

  const destination = createClient(destinationUrl, destinationKey);
  const startedAt = new Date().toISOString();
  let reportId: string | null = null;
  let lockAcquired = false;
  let existingDeferredId: string | null = null;

  // A resume dispatch (from the 5-minute deferred retry checker) continues the
  // SAME report row instead of inserting a new one; if that row is no longer
  // deferred (e.g. already finalised), reconciliation is not needed.
  const url = new URL(req.url);
  const requestedResumeId = url.searchParams.get("resume_report_id") ?? (await req.text().then((t) => { try { return t ? (JSON.parse(t)?.resume_report_id as string | undefined) : undefined; } catch { return undefined; } })) ?? null;

  try {
    if (requestedResumeId) {
      const { data: deferredRow, error: resumeError } = await destination
        .from("threat_sync_reconciliation_reports")
        .select("id, status")
        .eq("id", requestedResumeId)
        .maybeSingle();
      if (resumeError) throw resumeError;
      if (!deferredRow) {
        return jsonResponse({ status: "skipped", reason: "resume_report_not_found", reportId: requestedResumeId });
      }
      if (deferredRow.status !== "deferred_sync_in_progress") {
        return jsonResponse({ status: "skipped", reason: `resume_report_status_${deferredRow.status}`, reportId: requestedResumeId });
      }
      reportId = deferredRow.id as string;
      existingDeferredId = reportId;
    } else {
      const { data: report, error: reportError } = await destination
        .from("threat_sync_reconciliation_reports")
        .insert({ source_id: SOURCE_ID, started_at: startedAt, status: "failed" })
        .select("id")
        .maybeSingle();
      if (reportError || !report?.id) throw new Error(`Could not start reconciliation report: ${getErrorMessage(reportError)}`);
      reportId = report.id as string;
    }

    // Try to atomically acquire the shared sync lock. Failure means a sync or
    // retry is running: record a deferred report and stop without reading data.
    const { data: acquired, error: lockError } = await destination.rpc("acquire_threat_sync_lock", {
      p_source_id: SOURCE_ID,
      p_locked_by: "reconcile",
      p_run_id: reportId,
    });
    if (lockError) throw new Error(`Lock check failed: ${getErrorMessage(lockError)}`);
    if (!acquired) {
      if (existingDeferredId) {
        // Keep the existing deferred row as-is (retry_count/next_retry_at were
        // already advanced by the dispatcher); just report the postponement.
        return jsonResponse({ reportId, status: "deferred_sync_in_progress", reason: "lock_held_by_sync" }, 200);
      }
      const deferredDeadline = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const { error: deferError } = await destination
        .from("threat_sync_reconciliation_reports")
        .update({
          status: "deferred_sync_in_progress",
          error_message: "Postponed: sync or retry currently holds the lock; will retry every 5 minutes up to 12 attempts within 60 minutes",
          next_retry_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
          retry_deadline_at: deferredDeadline,
        })
        .eq("id", reportId);
      if (deferError) throw deferError;
      return jsonResponse({ reportId, status: "deferred_sync_in_progress", reason: "lock_held_by_sync" }, 200);
    }
    lockAcquired = true;

    const { data, error: secretsError } = await destination
      .from("app_secrets")
      .select("key, value")
      .in("key", ["SOURCE_SUPABASE_URL", "SOURCE_SUPABASE_SERVICE_KEY"]);
    if (secretsError) throw secretsError;
    const secrets = Object.fromEntries((data ?? []).map((row) => [row.key, row.value])) as Record<string, string | undefined>;
    const sourceUrl = secrets.SOURCE_SUPABASE_URL;
    const sourceKey = secrets.SOURCE_SUPABASE_SERVICE_KEY;
    if (!sourceUrl || !sourceKey) throw new Error("Source credentials are not configured");
    const source = createClient(sourceUrl, sourceKey);

    // Snapshot each side while holding the lock, so no sync can write in
    // between; the resulting difference is a stable, real difference.
    const destinationSnapshot = await readAllIds(destination);
    const sourceSnapshot = await readAllIds(source);

    const { missingInDestination, missingInSource } = difference(sourceSnapshot.ids, destinationSnapshot.ids);
    const hasDiff = missingInDestination.length > 0 || missingInSource.length > 0;

    // Lock ownership validation immediately before committing formal results:
    // if the lock was taken over (15-minute expiry), this stale run may not
    // commit a report or alert.
    const { data: owned, error: ownedError } = await destination.rpc("reconcile_lock_is_owned", {
      p_source_id: SOURCE_ID,
      p_report_id: reportId,
    });
    if (ownedError) throw new Error(`Lock ownership validation failed: ${getErrorMessage(ownedError)}`);
    if (!owned) {
      const { error: forfeitError } = await destination
        .from("threat_sync_reconciliation_reports")
        .update({
          completed_at: new Date().toISOString(),
          status: "failed",
          error_message: "Lock ownership validation failed: lock was taken over by another process; results discarded (no diff list, no alert)",
          next_retry_at: null,
        })
        .eq("id", reportId);
      if (forfeitError) throw forfeitError;
      lockAcquired = false;
      return jsonResponse({ reportId, status: "failed", reason: "lock_taken_over" }, 200);
    }

    const { error: completeError } = await destination
      .from("threat_sync_reconciliation_reports")
      .update({
        completed_at: new Date().toISOString(),
        status: "success",
        source_checked_at: sourceSnapshot.checkedAt,
        destination_checked_at: destinationSnapshot.checkedAt,
        source_record_count: sourceSnapshot.ids.length,
        destination_record_count: destinationSnapshot.ids.length,
        missing_in_destination: missingInDestination,
        missing_in_source: missingInSource,
        error_message: null,
        next_retry_at: null,
      })
      .eq("id", reportId);
    if (completeError) throw completeError;

    if (hasDiff) {
      await destination
        .from("threat_sync_alerts")
        .insert({
          source_id: SOURCE_ID,
          sync_group_id: `reconciliation:${reportId}`,
          alert_type: "reconciliation_diff",
          message: `Reconciliation ${reportId}: ${missingInDestination.length} missing in destination, ${missingInSource.length} missing in source`,
          last_error_message: null,
        });
    }

    const { error: releaseError } = await destination.rpc("release_threat_sync_lock", {
      p_source_id: SOURCE_ID,
      p_run_id: reportId,
    });
    if (releaseError) throw releaseError;
    lockAcquired = false;

    return jsonResponse({
      reportId,
      status: "success",
      sourceRecordCount: sourceSnapshot.ids.length,
      destinationRecordCount: destinationSnapshot.ids.length,
      sourceCheckedAt: sourceSnapshot.checkedAt,
      destinationCheckedAt: destinationSnapshot.checkedAt,
      missingInDestinationCount: missingInDestination.length,
      missingInSourceCount: missingInSource.length,
      missingInDestinationSample: missingInDestination.slice(0, 10),
      missingInSourceSample: missingInSource.slice(0, 10),
    });
  } catch (error) {
    console.error("threat reconciliation failed", error);
    if (reportId) {
      await destination
        .from("threat_sync_reconciliation_reports")
        .update({
          completed_at: new Date().toISOString(),
          status: "failed",
          error_message: getErrorMessage(error).slice(0, 240),
        })
        .eq("id", reportId);
    }
    if (lockAcquired) {
      await destination.rpc("release_threat_sync_lock", {
        p_source_id: SOURCE_ID,
        p_run_id: reportId,
      });
    }
    return jsonResponse({ error: "Threat reconciliation failed", message: getErrorMessage(error).slice(0, 240) }, 502);
  }
});
