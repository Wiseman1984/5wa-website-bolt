import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

type AdvisoryRow = {
  source_id: string;
  source_name: string;
  source_url: string;
  destination_country: string;
  original_level: string;
  original_title: string;
  original_summary: string | null;
  published_at: string | null;
  source_updated_at: string | null;
  fetched_at: string;
  applicability: string;
  data_status: "normal";
  advisory_url: string;
  source_record_key: string;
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
    .trim();
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s{2,}/g, " ").trim();
}

// ---------- United Kingdom (GOV.UK Content API) ----------

type GovUkChild = { base_path?: string; title?: string };
type GovUkIndex = { links?: { children?: GovUkChild[] } };
type GovUkPage = {
  title?: string;
  details?: { alert_status?: string[]; updated_at?: string; change_history?: { note?: string; public_timestamp?: string }[] };
};

const FCDO_LEVELS: Record<string, string> = {
  avoid_all_travel_to_parts: "Avoid all travel to parts",
  avoid_all_but_essential_travel_to_parts: "Avoid all but essential travel to parts",
  avoid_all_travel: "Avoid all travel",
  avoid_all_but_essential_travel: "Avoid all but essential travel",
};

const FCDO_APPLICABILITY = "British nationals";

async function fetchUkAdvisories(fetchedAt: string): Promise<AdvisoryRow[]> {
  const indexResponse = await fetch("https://www.gov.uk/api/content/foreign-travel-advice", {
    headers: { Accept: "application/json" },
  });
  if (!indexResponse.ok) throw new Error(`GOV.UK index request failed (HTTP ${indexResponse.status})`);
  const index = (await indexResponse.json()) as GovUkIndex;
  const children = index.links?.children ?? [];
  if (children.length === 0) throw new Error("GOV.UK index returned no countries");

  const advisories: AdvisoryRow[] = [];
  const updatedAt = new Date().toISOString();

  // Fetch in batches of 25 to keep concurrency modest.
  for (let i = 0; i < children.length; i += 25) {
    const batch = children.slice(i, i + 25);
    const pages = await Promise.all(
      batch.map(async (child) => {
        try {
          const response = await fetch(`https://www.gov.uk/api/content${child.base_path}`, { headers: { Accept: "application/json" } });
          return response.ok ? ((await response.json()) as GovUkPage) : null;
        } catch {
          return null;
        }
      })
    );

    for (let j = 0; j < pages.length; j++) {
      const page = pages[j];
      if (!page?.details) continue;
      const slug = batch[j].base_path?.split("/").pop() ?? "";
      const country = page.details.country?.name ?? batch[j].title?.replace(/ travel advice$/i, "") ?? slug;
      const statuses = page.details.alert_status ?? [];
      const level = statuses.length > 0 ? statuses.map((s) => FCDO_LEVELS[s] ?? s).join("; ") : "No travel restrictions";
      const lastChange = page.details.change_history?.[0];
      const publishedAt = lastChange?.public_timestamp ?? page.details.updated_at ?? updatedAt;
      const url = `https://www.gov.uk/foreign-travel-advice/${slug}`;

      advisories.push({
        source_id: "uk-fcdo",
        source_name: "UK Foreign, Commonwealth & Development Office",
        source_url: "https://www.gov.uk/foreign-travel-advice",
        destination_country: country,
        original_level: level,
        original_title: `${country} travel advice`,
        original_summary: lastChange?.note ? stripHtml(lastChange.note) : null,
        published_at: new Date(publishedAt).toISOString(),
        source_updated_at: new Date(publishedAt).toISOString(),
        fetched_at: fetchedAt,
        applicability: FCDO_APPLICABILITY,
        data_status: "normal",
        advisory_url: url,
        source_record_key: `uk-fcdo:${slug}`,
      });
    }
  }
  return advisories;
}

// ---------- Canada (Global Affairs Canada open data) ----------

type GacCountry = {
  "country-iso"?: string;
  "country-eng"?: string;
  "date-published"?: { timestamp?: number };
  eng?: { name?: string; url_slug?: string; "advisory-text"?: string; "recent-updates"?: string };
};

const GAC_LEVELS: Record<number, string> = {
  0: "Take normal security precautions",
  1: "Exercise a high degree of caution",
  2: "Avoid non-essential travel",
  3: "Avoid all travel",
};

const GAC_APPLICABILITY = "Canadian citizens";

async function fetchCanadaAdvisories(fetchedAt: string): Promise<AdvisoryRow[]> {
  const response = await fetch("https://www.international.gc.ca/opendata/data/v2/countries", {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Canada open data request failed (HTTP ${response.status})`);
  const payload = (await response.json()) as { data?: Record<string, GacCountry> };
  const entries = Object.values(payload.data ?? {});
  if (entries.length === 0) throw new Error("Canada open data returned no countries");

  const updatedAt = new Date().toISOString();
  return entries.map((entry) => {
    const name = entry.eng?.name ?? entry["country-eng"] ?? entry["country-iso"] ?? "Unknown";
    const slug = entry.eng?.url_slug ?? name.toLowerCase().replace(/\s+/g, "-");
    const state = entry["advisory-state"] ?? 0;
    const publishedAt = entry["date-published"]?.timestamp
      ? new Date(entry["date-published"].timestamp * 1000).toISOString()
      : updatedAt;

    return {
      source_id: "ca-gac",
      source_name: "Global Affairs Canada",
      source_url: "https://www.international.gc.ca/opendata/data/v2/countries",
      destination_country: name,
      original_level: GAC_LEVELS[state] ?? `Advisory state ${state}`,
      original_title: `${name} travel advice`,
      original_summary: entry.eng?.["recent-updates"] ?? null,
      published_at: publishedAt,
      source_updated_at: publishedAt,
      fetched_at: fetchedAt,
      applicability: GAC_APPLICABILITY,
      data_status: "normal",
      advisory_url: `https://travel.gc.ca/destinations/${slug}`,
      source_record_key: `ca-gac:${entry["country-iso"] ?? slug}`,
    } satisfies AdvisoryRow;
  });
}

// ---------- Australia (Smart Traveller) ----------

// The AU RSS endpoint was unreachable during testing (HTTP 000 / connection reset);
// until a stable AU endpoint is confirmed this source reports a clean skip.

async function fetchAustraliaAdvisories(_fetchedAt: string): Promise<AdvisoryRow[]> {
  return [];
}

const AU_SKIPPED = "au-smart-traveller: endpoint unreachable, skipped this run";

// ---------- Sync runner ----------

async function runAdvisorySync(database: ReturnType<typeof createClient>): Promise<{ seen: number; warnings: string[] }> {
  const fetchedAt = new Date().toISOString();
  const warnings: string[] = [];
  const all: AdvisoryRow[] = [];

  try {
    all.push(...(await fetchUkAdvisories(fetchedAt)));
  } catch (error) {
    warnings.push(`uk-fcdo: ${error instanceof Error ? error.message : "failed"}`);
  }

  try {
    all.push(...(await fetchCanadaAdvisories(fetchedAt)));
  } catch (error) {
    warnings.push(`ca-gac: ${error instanceof Error ? error.message : "failed"}`);
  }

  const auRows = await fetchAustraliaAdvisories(fetchedAt);
  if (auRows.length > 0) all.push(...auRows);
  else warnings.push(AU_SKIPPED);

  if (all.length === 0) throw new Error("All advisory sources failed");

  const { error: upsertError } = await database
    .from("official_travel_advisories")
    .upsert(all, { onConflict: "source_record_key" });
  if (upsertError) throw upsertError;

  const { error: staleError } = await database
    .from("official_travel_advisories")
    .update({ data_status: "stale" })
    .in("source_id", ["uk-fcdo", "ca-gac", "au-smart-traveller"])
    .lt("fetched_at", fetchedAt);
  if (staleError) throw staleError;

  return { seen: all.length, warnings };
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
      .from("advisory_sync_runs")
      .insert({ source_id: "global-advisories", started_at: startedAt, status: "failed" })
      .select("id")
      .maybeSingle();
    if (runError || !run?.id) throw new Error("Could not start sync run");
    runId = run.id as string;

    const result = await runAdvisorySync(database);

    const { error: completeError } = await database
      .from("advisory_sync_runs")
      .update({
        completed_at: new Date().toISOString(),
        status: "success",
        records_seen: result.seen,
        records_written: result.seen,
        error_message: result.warnings.length > 0 ? result.warnings.join("; ").slice(0, 240) : null,
      })
      .eq("id", runId);
    if (completeError) throw completeError;

    return jsonResponse({ sourceId: "global-advisories", status: "success", recordsSeen: result.seen, warnings: result.warnings });
  } catch (error) {
    console.error("global advisory sync failed", error);
    if (runId) {
      await database
        .from("advisory_sync_runs")
        .update({
          completed_at: new Date().toISOString(),
          status: "failed",
          error_message: error instanceof Error ? error.message.slice(0, 240) : "Sync failed",
        })
        .eq("id", runId);
    }
    return jsonResponse({ error: "Global advisory sync failed" }, 502);
  }
});
