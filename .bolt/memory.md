# Project memory

## Product intent & audience

- Data monitoring app for physical security incidents ("實體安全事件"), backed by an existing Supabase database (already provisioned — do not re-setup).
- Audience tracks incident record counts, sync freshness, and filtered views (DB total vs. filtered display counts differ by design).
- Includes a globe component (地球儀) and a defense page (防禦頁).
- Recently added heavyweight features: map, 3D globe, share-image (OG) generator — increases build complexity.

## Brand personality & voice

- Not yet inferred.

## Visual design & UX direction

- UI displays filtered record counts (e.g., 1122 filtered vs. 1244 total DB rows); consider surfacing both to avoid confusion between "missing data" and "filtered view".

## Decisions, constraints & rationale

- Framework: Vite + React.
- Sync pipeline: scheduled every 6 hours; upstream data currently ends 2024-11-21 (stale upstream, not a DB fault). Cursor fix deployed: 2-day lookback, paginated fetching (old 500-row cap missed `country = 'Unknown'` rows), per-run logging. Backfill succeeded: 1239 → 1244 rows.
- Deployment build fixes, in sequence:
  - Build tooling moved from devDependencies to production dependencies; lockfiles updated.
  - Deploy shell doesn't resolve binaries from `node_modules/.bin` → build script invokes tooling explicitly via `npx`/package-manager execution instead of bare `vite`.
  - Deploy environment may not install project deps at all → build script now installs required packages as its first step, before bundling.
  - Build script: install deps → `vite build` (with `NODE_OPTIONS=--max-old-space-size=4096`) → bundle `server/_core/index.ts` via esbuild (ESM, packages external) → copy `server/fonts/*.ttf` to `dist/fonts/`.
- Environment explanation (confirmed to user): deployment runs in Bolt's browser-based WebContainer environment — platform-controlled and updated over time. Previously the project deployed on Manus WebDev managed hosting. Per user recollection, earlier Bolt deployments also succeeded — likely on an older environment version; no project records exist of prior Bolt deploy details, so this can't be verified. Root causes of the recent break: (1) platform-side environment change, (2) project grew heavier (map/globe/share-image) since last successful deploy. Plan tier is unrelated — plans only affect quotas, traffic, custom domains, DB connections, branding.
- All build fixes therefore make the build script self-sufficient rather than relying on environment defaults.
- Latest fix verified locally: 577 packages auto-installed, four key tools at correct versions, build starts transforming; aborts at ~5913 modules (exit 137) due to sandbox 3GB memory cap — local sandbox limitation, deploy environment unaffected.
- Backend build verified independently: shares page, OG image, fonts all bundle correctly.
- Two pre-existing TypeScript type-check errors remain: globe component and defense page.

## Open questions & assumptions

- Assumption: upstream source will resume posting data after 11/21; sync should pick it up automatically.
- Assumption: prior Bolt deploys succeeded on an older platform environment (user's recollection; no records to confirm).
- Unresolved: two type-check errors (globe, defense page) need triage.
- Unresolved: whether UI should distinguish DB total vs. filtered count more clearly.
- Pending: user to redeploy after deps-install-in-build fix; if a new error appears (not missing-tool errors), it's the next layer to debug.