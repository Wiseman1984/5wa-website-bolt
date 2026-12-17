import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const MAX_ITEMS_PER_SOURCE = 200;

type IncidentRow = {
  external_id: string;
  source_id: string;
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
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function hashId(prefix: string, value: string): string {
  let h = 0;
  for (let i = 0; i < value.length; i++) {
    h = (h * 31 + value.charCodeAt(i)) | 0;
  }
  return `${prefix}:${(h >>> 0).toString(16)}`;
}

// ---------- GDELT ----------

// Physical-security keyword filter, mirroring shared/threatRelevance.ts intent.
// Two adjacent groups AND together in GDELT syntax: the article must match both a
// crypto term and a physical-attack term. Keeps celebrity/political crime noise out.
const GDELT_QUERY = `(crypto OR cryptocurrency OR bitcoin OR ethereum OR wallet) (kidnapping OR abduction OR "armed robbery" OR "home invasion" OR carjacking OR extortion OR hostage OR "wrench attack" OR "physical assault") sourcelang:english`;

const GDELT_TITLE_DENYLIST = /(court|lawsuit|sentenc|verdict|trial|convict|arrest|charged|indict|parole|appeal|election|protest permit|memorial|anniversary|documentary|podcast|review|opinion|obit|dies at|letters to the editor|outage|price prediction|market analysis|white house|senate|congress|governor|mayor|president(?:ial)?|summit|sanction|tariff|embassy)/i;

// The GDELT query matches articles mentioning crypto anywhere in the body, but an
// article is only relevant to 5WA when the headline itself carries the crypto angle;
// this is what keeps political pieces that merely graze "extortion" out.
const GDELT_TITLE_REQUIRE = /(crypto|bitcoin|btc|ethereum|wallet|blockchain|digital assets?|coin)/i;

function mapGdeltAttackType(title: string): string {
  const t = title.toLowerCase();
  if (t.includes("kidnap") || t.includes("hostage")) return "kidnapping";
  if (t.includes("carjack")) return "carjacking";
  if (t.includes("home invasion")) return "home invasion";
  if (t.includes("robbery")) return "robbery";
  if (t.includes("extort")) return "extortion";
  return "assault";
}

type GdeltArticle = {
  url: string;
  title: string;
  seendate: string;
  sourcecountry?: string;
};

function parseGdelt(payload: { articles?: GdeltArticle[] }): IncidentRow[] {
  const rows: IncidentRow[] = [];
  const seenTitles = new Set<string>();
  for (const article of payload.articles ?? []) {
    if (!article.url || !article.title || !article.seendate) continue;
    if (GDELT_TITLE_DENYLIST.test(article.title)) continue;
    if (!GDELT_TITLE_REQUIRE.test(article.title)) continue;

    // Syndicated copies of one story carry different URLs but identical headlines;
    // keep only the first copy so one event becomes one row.
    const titleKey = article.title.trim().toLowerCase().replace(/\s+/g, " ");
    if (seenTitles.has(titleKey)) continue;
    seenTitles.add(titleKey);

    const seen = new Date(
      `${article.seendate.slice(0, 4)}-${article.seendate.slice(4, 6)}-${article.seendate.slice(6, 8)}T${article.seendate.slice(9, 11)}:${article.seendate.slice(11, 13)}:${article.seendate.slice(13, 15)}Z`
    );
    if (Number.isNaN(seen.getTime())) continue;

    rows.push({
      external_id: hashId("gdelt", article.url),
      source_id: "gdelt",
      country: article.sourcecountry?.trim() || "Unknown",
      published_at: seen.toISOString(),
      attack_type: mapGdeltAttackType(article.title),
      title: article.title,
      source_url: article.url,
      latitude: null,
      longitude: null,
      severity: 4,
      ai_summary: null,
    });
  }
  return rows.slice(0, MAX_ITEMS_PER_SOURCE);
}

// ---------- Sync runner ----------

async function runIncidentSync(database: ReturnType<typeof createClient>): Promise<{ source: string; seen: number; written: number; error?: string }> {
  const rows: IncidentRow[] = [];
  const failures: string[] = [];

  // GDELT rate-limits aggressively (HTTP 429) and its cooldown can span minutes,
  // so retry up to 3 times with generous spacing between attempts.
  await new Promise((r) => setTimeout(r, 3000));
  let gdeltStatus = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(GDELT_QUERY)}&mode=artlist&maxrecords=${MAX_ITEMS_PER_SOURCE}&timespan=72H&format=json`;
      const response = await fetch(url, { headers: { Accept: "application/json" } });
      gdeltStatus = `HTTP ${response.status}`;
      if (response.ok) {
        rows.push(...parseGdelt(await response.json()));
        gdeltStatus = "";
        break;
      }
    } catch (error) {
      gdeltStatus = error instanceof Error ? error.message : "fetch failed";
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 60000));
  }
  if (gdeltStatus) failures.push(`gdelt: ${gdeltStatus}`);

  let written = 0;
  const seenExternalIds = new Set<string>();
  const { data: existingIds, error: idError } = await database
    .from("threat_incidents")
    .select("external_id")
    .in("external_id", rows.map((r) => r.external_id));
  if (idError) throw idError;
  for (const row of existingIds ?? []) seenExternalIds.add(row.external_id as string);
  const newRows = rows.filter((r) => !seenExternalIds.has(r.external_id));

  if (newRows.length > 0) {
    const { error } = await database.from("threat_incidents").insert(newRows);
    if (error) throw error;
  }
  written = newRows.length;

  return { source: failures.length === 0 ? "ok" : "partial", seen: rows.length, written, error: failures.join("; ") || undefined };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });

  const destinationUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!destinationUrl || !serviceRoleKey) return jsonResponse({ error: "Sync service is not configured" }, 500);

  const database = createClient(destinationUrl, serviceRoleKey);
  const startedAt = new Date().toISOString();
  let runId: string | null = null;

  try {
    const { data: run, error: runError } = await database
      .from("threat_sync_runs")
      .insert({ source_id: "multi-source", started_at: startedAt, status: "failed" })
      .select("id")
      .maybeSingle();
    if (runError || !run?.id) throw new Error("Could not start sync run");
    runId = run.id as string;

    const result = await runIncidentSync(database);

    const { error: completeError } = await database
      .from("threat_sync_runs")
      .update({
        completed_at: new Date().toISOString(),
        status: result.error && result.written === 0 ? "failed" : "success",
        records_seen: result.seen,
        records_written: result.written,
        error_message: result.error ? result.error.slice(0, 240) : null,
      })
      .eq("id", runId);
    if (completeError) throw completeError;

    return jsonResponse({ sourceId: "multi-source", status: result.source, recordsSeen: result.seen, recordsWritten: result.written, warnings: result.error ?? null });
  } catch (error) {
    console.error("multi-source sync failed", error);
    if (runId) {
      await database
        .from("threat_sync_runs")
        .update({
          completed_at: new Date().toISOString(),
          status: "failed",
          error_message: error instanceof Error ? error.message.slice(0, 240) : "Sync failed",
        })
        .eq("id", runId);
    }
    return jsonResponse({ error: "Multi-source incident sync failed" }, 502);
  }
});
