# Project memory

## Product intent & audience

- Data monitoring app for physical security incidents ("實體安全事件"), backed by an existing Supabase database (already provisioned — do not re-setup).
- Audience tracks incident record counts, sync freshness, and filtered views (DB total vs. filtered display counts differ by design).
- Includes a globe component (地球儀) and a defense page (防禦頁).
- Heavyweight features present: map, 3D globe, share-image (OG) generator — increases build complexity.

## Brand personality & voice

- Not yet inferred.

## Visual design & UX direction

- UI currently shows only filtered counts (e.g., 1122); proposal made to display both DB total and filtered count side by side ("總數 1,244 / 篩選後 1,122") to avoid users mistaking filtered views for missing data. User response pending.

## Decisions, constraints & rationale

- Framework: Vite + React.
- Two data pipelines exist:
  1. **Incident data**: 6-hour cron fetching from an upstream news-aggregation database (upstream crawls RSS, Google News, Reddit, then classifies). GitHub is NOT part of the pipeline. Syncs all succeed; DB total 1,244 rows; backfill from 1,122 succeeded (cursor fix: 2-day lookback + pagination for `country = 'Unknown'` rows).
  2. **Advisory data (`advisory-sync`)**: pulls official US State Department travel advisories RSS (travel.state.gov), independent of the news upstream.
- Upstream news source frozen after 2026-11-21 — confirmed twice (sync sees ~13 unchanged records; direct upstream query healthy but data stopped). Sync auto-resumes when source updates.
- Supabase integrity audit: source URL/service key unchanged since creation (2026/09/22), cron schedule intact, `threat_incidents` intact at 1,244 rows, no tampering evidence; only recent DB change was 2026/12/04 sync observability feature. Gap is upstream-side. Supabase catalogs don't reveal operator identity.
- Recommended fallback/secondary sources offered to user (pending choice): ACLED (free non-commercial), ReliefWeb (UN OCHA), GDELT, GDACS; plus extending advisory-sync with UK FCDO, Australia Smart Traveller, Canada government advisories. Idea: second data line so site stays fresh even if upstream stalls.
- Deployment build fixes, in sequence:
  - Build tooling moved to production dependencies; lockfiles updated.
  - Deploy shell doesn't resolve `node_modules/.bin` → invoke tooling via explicit `npx`/package-manager execution.
  - Deploy env may skip dependency install → build script installs packages first.
  - Build script: install deps → `vite build` (`NODE_OPTIONS=--max-old-space-size=4096`) → esbuild bundle `server/_core/index.ts` (ESM, packages external) → copy `server/fonts/*.ttf` to `dist/fonts/`.
- Deploys run in Bolt's browser-based WebContainer (platform-controlled, changes over time); previously on Manus WebDev hosting. Build script made self-sufficient rather than relying on environment defaults.
- Latest local verification: install + build OK; aborts ~5913 modules (exit 137) due to local sandbox 3GB cap — deploy environment unaffected. Backend bundle (shares page, OG image, fonts) verified independently.
- Two pre-existing TypeScript errors remain (globe, defense page).

## Open questions & assumptions

- Assumption: upstream source will resume posting; sync picks it up automatically.
- Pending: user's choice of a secondary data source (ACLED / ReliefWeb / GDELT / GDACS / extra advisory feeds) to build as a second sync line.
- Pending: user redeploy after deps-install-in-build fix; new non-tooling errors would be the next debug layer.
- Pending: user decision on displaying "DB total vs. filtered count" in UI.
- Unresolved: two type-check errors (globe, defense page) need triage.