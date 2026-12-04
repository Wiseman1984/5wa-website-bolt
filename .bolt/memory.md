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
- Sync pipeline: scheduled every 6 hours; fetches from an upstream source whose data currently ends 2024-11-21 (stale upstream, not a DB fault).
- Sync cursor fix deployed: 2-day lookback window, paginated fetching (previous 500-row cap caused incomplete syncs due to `country = 'Unknown'` records), per-run sync result logging. Backfill succeeded: DB went 1239 → 1244 rows.
- Deployment build failure fixed: build tooling (7 packages incl. Vite and build plugins) was in devDependencies but the deploy environment installs only production deps. Moved to production dependencies; both npm and pnpm lockfiles updated and verified consistent.
- Sandbox builds abort at ~5913 modules transformed (exit 137) due to 3GB memory / no swap — environment limitation, not a code error; deploy environment has more memory. Memory-lean build settings already at minimum.
- Backend build verified independently: shares page, OG image, fonts all bundled correctly.
- Two pre-existing TypeScript type-check errors remain: one in the globe component, one in the defense page.

## Open questions & assumptions

- Assumption: upstream source will resume posting data after 11/21; sync should pick it up automatically once fixed.
- Unresolved: two pre-existing type-check errors (globe component, defense page) — need triage/fix.
- Unresolved: whether UI should distinguish DB total vs. filtered count more clearly.
- Pending: user to redeploy after dependency fix; watch for new deployment errors.