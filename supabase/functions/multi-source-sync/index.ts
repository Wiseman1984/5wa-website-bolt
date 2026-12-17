import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const GDACS_RSS_URL = "https://www.gdacs.org/xml/rss.xml";
const LOOKBACK_DAYS = 3;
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

function decodeXml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function readTag(item: string, tag: string): string | null {
  const m = item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return m ? decodeXml(m[1]) : null;
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s{2,}/g, " ").trim();
}

function hashId(prefix: string, value: string): string {
  let h = 0;
  for (let i = 0; i < value.length; i++) {
    h = (h * 31 + value.charCodeAt(i)) | 0;
  }
  return `${prefix}:${(h >>> 0).toString(16)}`;
}

// ---------- GDACS ----------

type GdacsEvent = { type: string; label: string };

const GDACS_EVENT_TYPES: Record<string, GdacsEvent> = {
  EQ: { type: "earthquake", label: "Earthquake" },
  TC: { type: "tropical cyclone", label: "Tropical cyclone" },
  FL: { type: "flood", label: "Flood" },
  VO: { type: "volcanic eruption", label: "Volcanic eruption" },
  WF: { type: "wildfire", label: "Wildfire" },
  DR: { type: "drought", label: "Drought" },
};

const ALERT_SEVERITY: Record<string, number> = { Green: 2, Orange: 5, Red: 8 };

function parseGdacs(xml: string, fetchedAt: Date): IncidentRow[] {
  const items = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)];
  const cutoff = fetchedAt.getTime() - LOOKBACK_DAYS * 86400000;
  const rows: IncidentRow[] = [];

  for (const item of items.map((m) => m[1])) {
    const guid = readTag(item, "guid");
    const title = readTag(item, "title");
    const link = readTag(item, "link");
    if (!guid || !title) continue;

    const eventCode = (readTag(item, "gdacs:eventtype") ?? guid.replace(/[0-9]+$/, "")).trim().toUpperCase();
    const meta = GDACS_EVENT_TYPES[eventCode];
    if (!meta) continue;

    const fromDate = readTag(item, "gdacs:fromdate");
    const publishedAt = fromDate ? new Date(fromDate) : new Date(readTag(item, "pubDate") ?? fetchedAt.toISOString());
    if (Number.isNaN(publishedAt.getTime()) || publishedAt.getTime() < cutoff) continue;

    const country = readTag(item, "gdacs:country") ?? "Unknown";
    const point = readTag(item, "georss:point");
    const [lat, lon] = point ? point.split(/\s+/).map(Number) : [NaN, NaN];
    const alertLevel = readTag(item, "gdacs:alertlevel") ?? "Green";
    const severityBase = ALERT_SEVERITY[alertLevel] ?? 2;
    const severityMatch = readTag(item, "gdacs:severity")?.match(/value="([\d.]+)"/);
    const description = readTag(item, "description");

    rows.push({
      external_id: `gdacs:${guid}`,
      source_id: "gdacs",
      country: country || "Unknown",
      published_at: publishedAt.toISOString(),
      attack_type: meta.type,
      title,
      source_url: link,
      latitude: Number.isFinite(lat) ? lat : null,
      longitude: Number.isFinite(lon) ? lon : null,
      severity: severityMatch ? Math.min(10, Math.max(1, Math.round(severityBase + Math.log10(1 + Number(severityMatch[1])) * 2))) : severityBase,
      ai_summary: description ? stripHtml(description).slice(0, 900) : null,
    });
  }
  return rows.slice(0, MAX_ITEMS_PER_SOURCE);
}

// ---------- GDELT ----------

// Physical-security keyword filter, mirroring shared/threatRelevance.ts intent.
const GDELT_QUERY = `(kidnapping OR "armed robbery" OR "home invasion" OR carjacking OR "physical assault" OR "wrench attack" OR extortion OR hostage) sourcelang:english`;

const GDELT_TITLE_DENYLIST = /(court|lawsuit|sentenc|verdict|trial|convict|arrest|charged|indict|parole|appeal|election|protest permit|memorial|anniversary|documentary|podcast|review|opinion)/i;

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
  for (const article of payload.articles ?? []) {
    if (!article.url || !article.title || !article.seendate) continue;
    if (GDELT_TITLE_DENYLIST.test(article.title)) continue;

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
  const fetchedAt = new Date();
  const rows: IncidentRow[] = [];
  const failures: string[] = [];

  try {
    const response = await fetch(GDACS_RSS_URL, { headers: { Accept: "application/rss+xml, application/xml" } });
    if (response.ok) {
      rows.push(...parseGdacs(await response.text(), fetchedAt));
    } else {
      failures.push(`gdacs: HTTP ${response.status}`);
    }
  } catch (error) {
    failures.push(`gdacs: ${error instanceof Error ? error.message : "fetch failed"}`);
  }

  // GDELT rate-limits aggressively (HTTP 429); one retry after a pause usually succeeds.
  await new Promise((r) => setTimeout(r, 3000));
  let gdeltStatus = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(GDELT_QUERY)}&mode=artlist&maxrecords=${MAX_ITEMS_PER_SOURCE}&timespan=24H&format=json`;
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
    if (attempt === 0) await new Promise((r) => setTimeout(r, 20000));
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
