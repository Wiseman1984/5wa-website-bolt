# Project memory

## Product intent & audience

- Data monitoring app for physical security incidents ("實體安全事件"), backed by an existing Supabase database (already provisioned — do not re-setup).
- Audience tracks incident record counts, sync freshness, and filtered views (DB total vs. filtered display counts differ by design).
- Includes a globe component (地球儀) and a defense page (防禦頁).
- Recently added heavyweight features: map, 3D globe, share-image (OG) generator — increases build complexity.

## Brand personality & voice

- Not yet inferred.

## Visual design & UX direction

- UI displays filtered record counts (e.g., 1122 filtered vs. 1244 total DB rows); consider surfacing both (e.g., "總數 1,244 / 篩選後 1,122") to avoid user confusion between "missing data" and "filtered view". Offer to add this was made; user response pending.

## Decisions, constraints & rationale

- Framework: Vite + React.
- Sync pipeline: scheduled every 6 hours via DB cron, fetching directly from upstream news source (does NOT involve GitHub). Confirmed healthy: recent runs succeed, per-run logging, daily writes occurring; DB total is 1,244 rows (was 1,122 pre-backfill). Cursor fix deployed: 2-day lookback, paginated fetching (old 500-row cap missed `country = 'Unknown'` rows). Backfill succeeded: 1239 → 1244 rows.
- Upstream source stopped publishing after 2024-11-21 (stale upstream, not a sync fault). Each sync now sees ~13 unchanged records (sees 13, writes 13) — further evidence source is frozen, not sync breakage. Sync will auto-resume when source updates.
- User confusion pattern: seeing "1122" in UI led them to suspect GitHub integration was broken; clarified filtered-vs-total distinction and that GitHub isn't part of the data pipeline.
- Deployment build fixes, in sequence:
  - Build tooling moved from devDependencies to production dependencies; lockfiles updated.
  - Deploy shell doesn't resolve binaries from `node_modules/.bin` → build script invokes tooling explicitly via `npx`/package-manager execution instead of bare `vite`.
  - Deploy environment may not install project deps at all → build script now installs required packages as its first step, before bundling.
  - Build script: install deps → `vite build` (with `NODE_OPTIONS=--max-old-space-size=4096`) → bundle `server/_core/index.ts` via esbuild (ESM, packages external) → copy `server/fonts/*.ttf` to `dist/fonts/`.
- Deployment runs in Bolt's browser-based WebContainer environment (platform-controlled, changes over time); previously deployed on Manus WebDev hosting. Recent break root causes: platform environment change + project grew heavier. Plan tier is unrelated to deploys.
- All build fixes make the build script self-sufficient rather than relying on environment defaults.
- Latest fix verified locally: 577 packages auto-installed, build starts; aborts at ~5913 modules (exit 137) due to local sandbox 3GB memory cap — deploy environment unaffected.
- Backend build verified independently: shares page, OG image, fonts all bundle correctly.
- Two pre-existing TypeScript type-check errors remain: globe component and defense page.

## Open questions & assumptions

- Assumption: upstream source will resume posting data after 11/21; sync will pick it up automatically.
- Assumption: prior Bolt deploys succeeded on an older platform environment (user's recollection; no records to confirm).
- Unresolved: two type-check errors (globe, defense page) need triage.
- Pending: user to redeploy after deps-install-in-build fix; if a new error appears (not missing-tool errors), it's the next layer to debug.
- Pending: user response on whether to display "DB total vs. filtered count" side by side in UI.