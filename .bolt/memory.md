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
- Sync pipeline: DB cron every 6 hours, fetching directly from an upstream news source (GitHub is NOT part of the pipeline — user previously suspected it was).
- Sync status verified healthy: per-run logging succeeds, daily writes occurring, DB total 1,244 rows (backfill from 1,122 succeeded; cursor fix: 2-day lookback + pagination for `country = 'Unknown'` rows).
- Upstream source stopped publishing after 2026-11-21 — confirmed twice: (1) each sync sees ~13 unchanged records; (2) direct query of the upstream database returns a healthy API response but data frozen at 11/21. Sync will auto-resume when the source updates.
- Supabase integrity audit (in response to user worry that someone altered their DB, causing the month-long news gap):
  - Source URL and source service key unchanged since creation (2026/09/22); no `updated_at` changes.
  - `threat-sync` function enabled; 6-hour cron schedule intact and active; all recent syncs succeeded.
  - `threat_incidents` intact at 1,244 rows; latest event still 2026-11-21.
  - Only recent DB change: 2026/12/04 addition of sync observability/logging feature — not a source modification.
  - Supabase catalogs don't reveal operator identity, so "who" can't be determined; but no evidence of tampering. Conclusion: upstream supplier stopped producing data, not a Supabase fault.
- Deployment build fixes, in sequence:
  - Build tooling moved to production dependencies; lockfiles updated.
  - Deploy shell doesn't resolve `node_modules/.bin` → build invokes tooling via explicit `npx`/package-manager execution.
  - Deploy env may skip dependency install → build script installs packages first.
  - Build script: install deps → `vite build` (`NODE_OPTIONS=--max-old-space-size=4096`) → esbuild bundle `server/_core/index.ts` (ESM, packages external) → copy `server/fonts/*.ttf` to `dist/fonts/`.
- Deploys run in Bolt's browser-based WebContainer (platform-controlled, changes over time); previously on Manus WebDev hosting. Plan tier is irrelevant. Build script made self-sufficient rather than relying on environment defaults.
- Latest local verification: install + build start OK; aborts ~5913 modules (exit 137) due to local sandbox 3GB cap — deploy environment unaffected. Backend bundle (shares page, OG image, fonts) verified independently.
- Two pre-existing TypeScript errors remain (globe, defense page).

## Open questions & assumptions

- Assumption: upstream source will resume posting after 2026-11-21; sync picks it up automatically. User informed that the gap is upstream-side; no signs of Supabase tampering.
- Assumption: prior Bolt deploys succeeded on an older platform environment (user's recollection; unverified).
- Unresolved: two type-check errors (globe, defense page) need triage.
- Pending: user redeploy after deps-install-in-build fix; new non-tooling errors would be the next debug layer.
- Pending: user decision on displaying "DB total vs. filtered count" in UI.