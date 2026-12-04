# Project memory

## Product intent & audience

- Data monitoring app for physical security incidents ("實體安全事件"), backed by an existing Supabase database (already provisioned — do not re-setup).
- Audience tracks incident record counts, sync freshness, and filtered views (DB total vs. filtered display counts differ by design).
- Includes a globe component (地球儀) and a defense page (防禦頁).

## Brand personality & voice

- Not yet inferred.

## Visual design & UX direction

- UI displays filtered record counts (e.g., 1122 filtered vs. 1244 total DB rows); consider surfacing both to avoid confusion between "missing data" and "filtered view".

## Decisions, constraints & rationale

- Framework: Vite + React.
- Sync pipeline: scheduled every 6 hours; upstream data currently ends 2024-11-21 (stale upstream, not a DB fault). Cursor fix deployed: 2-day lookback, paginated fetching (old 500-row cap missed `country = 'Unknown'` rows), per-run logging. Backfill succeeded: 1239 → 1244 rows.
- Deployment build fixes, in sequence:
  - Build tooling (Vite + build plugins, 7 packages) moved from devDependencies to production dependencies (deploy installs prod deps only); lockfiles updated.
  - Deploy shell still failed with `vite: command not found` even after dep fix — deploy shell doesn't resolve binaries from `node_modules/.bin`. Build script now invokes tooling explicitly via `npx`/package-manager execution instead of bare `vite`.
  - Build script runs frontend (`vite build` with `NODE_OPTIONS=--max-old-space-size=4096`), then bundles `server/_core/index.ts` via esbuild (ESM, packages external), then copies `server/fonts/*.ttf` to `dist/fonts/`.
- Sandbox builds abort at ~5913 modules (exit 137) due to 3GB memory cap — environment limitation, not a code error; memory-lean settings already at minimum.
- Backend build verified independently: shares page, OG image, fonts all bundle correctly.
- Two pre-existing TypeScript type-check errors remain: globe component and defense page.

## Open questions & assumptions

- Assumption: upstream source will resume posting data after 11/21; sync should pick it up automatically.
- Unresolved: two type-check errors (globe, defense page) need triage.
- Unresolved: whether UI should distinguish DB total vs. filtered count more clearly.
- Pending: user to redeploy after `npx` fix; if a new error (not "vite not found") appears, it's the next layer to debug.