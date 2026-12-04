# Project memory

## Product intent & audience

- Data monitoring app for physical security incidents ("實體安全事件"), backed by an existing Supabase database (already provisioned — do not re-setup).
- Audience tracks incident record counts, sync freshness, and filtered views (DB total vs. filtered display counts differ by design).

## Brand personality & voice

- Not yet inferred.

## Visual design & UX direction

- UI displays filtered record counts (e.g., 1122 filtered vs. 1244 total DB rows); consider surfacing both to avoid confusion between "missing data" and "filtered view".

## Decisions, constraints & rationale

- Framework: Vite + React.
- Sync pipeline: scheduled every 6 hours; fetches from an upstream source whose data currently ends 2024-11-21 (stale upstream, not a DB fault).
- Root cause fixed: sync cursor was blocked by records with country `Unknown`; fetch capped at 500 rows per run caused incomplete syncs. Fix deployed: 2-day lookback window, paginated fetching, and per-run sync result logging.
- Backfill succeeded: DB went 1239 → 1244 rows.
- Build uses a memory-lean frontend build strategy; environment memory limit aborts standard heavy builds (Vite transform of large modules) — not a code error.
- Two pre-existing TypeScript type-check errors remain, unrelated to the sync fix.

## Open questions & assumptions

- Assumption: upstream source will resume posting data after 11/21; sync should pick it up automatically once fixed.
- Unresolved: the two pre-existing type-check errors (need triage/fix).
- Unresolved: whether UI should distinguish DB total vs. filtered count more clearly.