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

  try {
    const { data: report, error: reportError } = await destination
      .from("threat_sync_reconciliation_reports")
      .insert({ source_id: SOURCE_ID, started_at: startedAt, status: "failed" })
      .select("id")
      .maybeSingle();
    if (reportError || !report?.id) throw new Error(`Could not start reconciliation report: ${getErrorMessage(reportError)}`);
    reportId = report.id as string;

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

    // Snapshot each side and record the exact read moment, so a sync that runs
    // between the two reads is visible when interpreting the report.
    const destinationSnapshot = await readAllIds(destination);
    const sourceSnapshot = await readAllIds(source);

    const { missingInDestination, missingInSource } = difference(sourceSnapshot.ids, destinationSnapshot.ids);
    const hasDiff = missingInDestination.length > 0 || missingInSource.length > 0;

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
    return jsonResponse({ error: "Threat reconciliation failed", message: getErrorMessage(error).slice(0, 240) }, 502);
  }
});
