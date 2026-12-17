# Project memory

## Product intent & audience

- **5WA**: data monitoring app for physical security incidents targeting cryptocurrency holders (綁架、搶劫、勒索、入侵等), backed by an existing Supabase database (already provisioned — do not re-setup).
- Audience tracks incident record counts, sync freshness, and filtered views (DB total vs. filtered display counts differ by design).
- Includes a globe component (地球儀) and a defense page (防禦頁); features: map, 3D globe, share-image (OG) generator.
- Scope guard: natural disasters (earthquakes, floods, wildfires, volcanoes) are out of scope — user confirmed this explicitly.

## Brand personality & voice

- Not yet inferred.

## Visual design & UX direction

- UI currently shows only filtered counts (e.g., 1122); proposal made to display both DB total and filtered count side by side ("總數 1,244 / 篩選後 1,122"). User response pending.
- Frontend has physical-security keyword filters on homepage and AI assistant, hiding off-topic rows from visitors.

## Decisions, constraints & rationale

- Framework: Vite + React.
- Data pipelines (current state):
  1. **Incident data**: 6-hour cron from upstream news-aggregation DB (RSS, Google News, Reddit; classified). DB total 1,244 rows; backfill from 1,122 succeeded (2-day lookback + pagination for `country = 'Unknown'`). **Upstream frozen after 2026-11-21**; sync auto-resumes if source updates.
  2. **GDELT**: 14 rows ingested; keyword pre-filter (kidnapping, armed robbery, home intrusion, extortion etc.), filters out court rulings/elections noise. Rate-limited (429) on first run → in-function retry added; own throttling needs.
  3. **Advisories**: UK (official content API, 226 countries) + Canada (open-data API, 230 countries), both replaced dead RSS feeds; daily schedule. US State Dept advisory line also exists (`advisory-sync`).
- **GDACS line fully removed** (user decision): disasters irrelevant to 5WA's crypto-security theme. The 7 ingested disaster rows deleted; sync code removed, redeployed and tested. Schedules now: events (GDELT) every 6h offset 30 min from news sync; advisories daily.
- All remaining new rows source-tagged; original 1,244 rows untouched; frontend filters unchanged.
- One upsert issue hit: exception thrown in catch, suspected unsupported `count: "exact"` / `ignoreDuplicates` params — write approach adjusted.
- Supabase integrity audit clean: source key unchanged since 2026/09/22, cron intact.
- **Skipped**: Australia Smart Traveller (site unresponsive) — add when back online. **ReliefWeb** requires app registration at apidoc.reliefweb.int first.
- Deployment build fixes, in sequence:
  - Build tooling moved to production dependencies; lockfiles updated.
  - Deploy shell doesn't resolve `node_modules/.bin` → invoke via explicit `npx`/package-manager execution.
  - Deploy env may skip install → build script installs packages first.
  - Build script: install deps → `vite build` (`NODE_OPTIONS=--max-old-space-size=4096`) → esbuild bundle `server/_core/index.ts` (ESM, packages external) → copy `server/fonts/*.ttf` to `dist/fonts/`.
- Deploys run in Bolt's browser-based WebContainer; previously on Manus WebDev hosting. Build script made self-sufficient.
- Latest local verification: install + build OK; aborts ~5913 modules (exit 137) due to local sandbox 3GB cap — deploy env unaffected. Backend bundle verified independently.
- Two pre-existing TypeScript errors remain (globe, defense page).

## Open questions & assumptions

- Assumption: original upstream may resume; sync auto-picks it up alongside new lines.
- Pending: ReliefWeb registration (user must request app name) before that line can be added.
- Pending: Australia Smart Traveller line once site recovers.
- Pending: user redeploy after deps-install-in-build fix.
- Pending: user decision on displaying "DB total vs. filtered count" in UI.
- Unresolved: two type-check errors (globe, defense page).