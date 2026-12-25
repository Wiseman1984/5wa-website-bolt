import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SOURCE_ID = "threat-incidents";
const PAGE_SIZE = 1000;
const LOOKBACK_DAYS = 2;
const INCIDENT_COLUMNS = "id, country, published_at, attack_type, title, source_url, latitude, longitude, severity, ai_summary";

type Incident = {
  id: string;
  country: string;
  published_at: string;
  attack_type: string;
  title: string;
  source_url: string | null;
  latitude: number | null;
  longitude: number | null;
  severity: number | null;
  ai_summary: string | null;
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function readSecrets(database: ReturnType<typeof createClient>): Promise<{ sourceUrl: string; sourceKey: string }> {
  const { data, error } = await database
    .from("app_secrets")
    .select("key, value")
    .in("key", ["SOURCE_SUPABASE_URL", "SOURCE_SUPABASE_SERVICE_KEY"]);

  if (error) throw error;

  const secrets = Object.fromEntries((data ?? []).map((row) => [row.key, row.value])) as Record<string, string | undefined>;
  const sourceUrl = secrets.SOURCE_SUPABASE_URL;
  const sourceKey = secrets.SOURCE_SUPABASE_SERVICE_KEY;
  if (!sourceUrl || !sourceKey) throw new Error("Source credentials are not configured");
  return { sourceUrl, sourceKey };
}

async function readSourceIncidents(source: ReturnType<typeof createClient>, since: string): Promise<Incident[]> {
  const incidents: Incident[] = [];

  for (let pageStart = 0; ; pageStart += PAGE_SIZE) {
    const { data, error } = await source
      .from("threat_incidents")
      .select(INCIDENT_COLUMNS)
      .gte("published_at", since)
      .order("published_at", { ascending: true })
      .range(pageStart, pageStart + PAGE_SIZE - 1);

    if (error) throw error;
    const page = (data ?? []) as Incident[];
    incidents.push(...page);
    if (page.length < PAGE_SIZE) return incidents;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  const destinationUrl = Deno.env.get("SUPABASE_URL");
  const destinationKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!destinationUrl || !destinationKey) return jsonResponse({ error: "Sync service is not configured" }, 500);

  const destination = createClient(destinationUrl, destinationKey);
  const startedAt = new Date().toISOString();
  let runId: string | null = null;

  try {
    const { data: run, error: runError } = await destination
      .from("threat_sync_runs")
      .insert({ source_id: SOURCE_ID, started_at: startedAt, status: "failed" })
      .select("id")
      .maybeSingle();
    if (runError || !run?.id) throw new Error("Could not start sync run");
    runId = run.id as string;

    const { sourceUrl, sourceKey } = await readSecrets(destination);
    const source = createClient(sourceUrl, sourceKey);

    const { data: latest, error: latestError } = await destination
      .from("threat_incidents")
      .select("published_at")
      .order("published_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latestError) throw latestError;

    // One-off full backfill: ?full=true reads the entire source table instead of
    // only the incremental lookback window, so a new source can be brought over in full.
    const fullSync = new URL(req.url).searchParams.get("full") === "true";
    const sinceDate = fullSync || !latest?.published_at
      ? new Date("2020-01-01T00:00:00Z")
      : new Date(new Date(latest.published_at as string).getTime() - LOOKBACK_DAYS * 86400000);
    const incidents = await readSourceIncidents(source, sinceDate.toISOString());

    const { count: beforeCount, error: beforeError } = await destination
      .from("threat_incidents")
      .select("id", { count: "exact", head: true });
    if (beforeError) throw beforeError;

    const UPSERT_CHUNK = 500;
    for (let i = 0; i < incidents.length; i += UPSERT_CHUNK) {
      const { error: upsertError } = await destination
        .from("threat_incidents")
        .upsert(incidents.slice(i, i + UPSERT_CHUNK), { onConflict: "id" });
      if (upsertError) throw upsertError;
    }

    const { count: afterCount, error: afterError } = await destination
      .from("threat_incidents")
      .select("id", { count: "exact", head: true });
    if (afterError) throw afterError;
    const recordsWritten = Math.max(0, (afterCount ?? 0) - (beforeCount ?? 0));
    const completedAt = new Date().toISOString();
    const { error: completeError } = await destination
      .from("threat_sync_runs")
      .update({
        completed_at: completedAt,
        status: "success",
        records_seen: incidents.length,
        records_written: recordsWritten,
        error_message: null,
      })
      .eq("id", runId);
    if (completeError) throw completeError;

    return jsonResponse({
      sourceId: SOURCE_ID,
      status: "success",
      recordsSeen: incidents.length,
      recordsWritten,
      sinceDate: sinceDate.toISOString(),
      sourceLatestPublished: incidents.at(-1)?.published_at ?? null,
    });
  } catch (error) {
    console.error("threat incident sync failed", error);
    if (runId) {
      await destination
        .from("threat_sync_runs")
        .update({
          completed_at: new Date().toISOString(),
          status: "failed",
          error_message: (error instanceof Error ? error.message : JSON.stringify(error)).slice(0, 240),
        })
        .eq("id", runId);
    }
    return jsonResponse({ error: "Threat incident sync failed" }, 502);
  }
});
