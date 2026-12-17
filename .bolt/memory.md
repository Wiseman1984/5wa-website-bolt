# Project memory

## Product intent & audience

- Data monitoring app for physical security incidents ("實體安全事件"), backed by an existing Supabase database (already provisioned — do not re-setup).
- Audience tracks incident record counts, sync freshness, and filtered views (DB total vs. filtered display counts differ by design).
- Includes a globe component (地球儀) and a defense page (防禦頁).
- Heavyweight features present: map, 3D globe, share-image (OG) generator — increases build complexity.

## Brand personality & voice

- Not yet inferred.

## Visual design & UX direction

- UI currently shows only filtered counts (e.g., 1122); proposal made to display both DB total and filtered count side by side ("總數 1,244 / 篩選後 1,122"). User response pending.

## Decisions, constraints & rationale

- Framework: Vite + React.
- Two original data pipelines:
  1. **Incident data**: 6-hour cron from upstream news-aggregation DB (RSS, Google News, Reddit; classified). DB total 1,244 rows; backfill from 1,122 succeeded (2-day lookback + pagination for `country = 'Unknown'`). **Upstream frozen after 2026-11-21** (confirmed twice); sync auto-resumes if source updates.
  2. **Advisory data (`advisory-sync`)**: US State Department travel advisories RSS.
- Supabase integrity audit clean: source key unchanged since 2026/09/22, cron intact, no tampering; gap is upstream-side.
- **New secondary data lines (built, tested, scheduled 2026-12)** — user approved ReliefWeb + GDACS + GDELT (pre-filtered) + expanded advisories (UK/AU/CA):
  - **GDACS**: 7 rows ingested (quakes, floods, wildfires, volcanoes, with coords/severity) → feeds map points.
  - **GDELT**: 14 rows ingested; keyword pre-filter (kidnapping, armed robbery, home intrusion, extortion etc.), filters out court rulings/elections noise. Rate-limited (429) on first run → in-function retry added. Has own throttling needs.
  - **UK advisories**: original RSS dead → switched to UK official content API; 226 countries with restriction levels.
  - **Canada advisories**: original RSS dead → switched to official open-data API; 230 countries with risk levels.
  - All new rows source-tagged; original 1,244 rows untouched; frontend filters work as before.
- Sync functions: event-type (one), advisory-type (one), GDELT separate (throttling). One upsert issue hit: exception thrown in catch, suspected unsupported `count: "exact"` / `ignoreDuplicates` params — write approach adjusted.
- Schedules: events (GDACS+GDELT) every 6h, offset 30 min from news sync; advisories (UK+CA) daily.
- **Skipped**: Australia Smart Traveller (site entirely unresponsive, not a format issue) — add when back online. **ReliefWeb** requires app registration at apidoc.reliefweb.int first (no licensing concern, just signup).
- Deployment build fixes, in sequence:
  - Build tooling moved to production dependencies; lockfiles updated.
  - Deploy shell doesn't resolve `node_modules/.bin` → invoke via explicit `npx`/package-manager execution.
  - Deploy env may skip install → build script installs packages first.
  - Build script: install deps → `vite build` (`NODE_OPTIONS=--max-old-space-size=4096`) → esbuild bundle `server/_core/index.ts` (ESM, packages external) → copy `server/fonts/*.ttf` to `dist/fonts/`.
- Deploys run in Bolt's browser-based WebContainer (platform-controlled); previously on Manus WebDev hosting. Build script made self-sufficient.
- Latest local verification: install + build OK; aborts ~5913 modules (exit 137) due to local sandbox 3GB cap — deploy env unaffected. Backend bundle verified independently.
- Two pre-existing TypeScript errors remain (globe, defense page).

## Open questions & assumptions

- Assumption: original upstream may resume; sync auto-picks it up alongside new lines.
- Pending: ReliefWeb registration (user must request app name at apidoc.reliefweb.int) before that line can be added.
- Pending: Australia Smart Traveller line once site recovers.
- Pending: user redeploy after deps-install-in-build fix.
- Pending: user decision on displaying "DB total vs. filtered count" in UI.
- Unresolved: two type-check errors (globe, defense page).