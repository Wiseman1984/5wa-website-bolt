# Project memory

## Product intent & audience

- **5WA**: data monitoring app for physical security incidents targeting cryptocurrency holders (綁架、搶劫、勒索、入侵等), backed by an existing Supabase database (already provisioned — do not re-setup).
- Audience tracks incident record counts, sync freshness, and filtered views (DB total vs. filtered display counts differ by design).
- Includes a globe component (地球儀), a defense page (Defense Hub / 防禦頁), a Roadmap page, and a Museum page (main incident list); features: map, 3D globe, share-image (OG) generator.
- Scope guard: natural disasters (earthquakes, floods, wildfires, volcanoes) are out of scope — user confirmed explicitly. Politically flavored content (elections, presidents, court cases, obituaries) is also unwanted; relevance requires the incident itself involve crypto assets.

## Brand personality & voice

- Not yet inferred.

## Visual design & UX direction

- Frontend has physical-security keyword filters on homepage and AI assistant, hiding off-topic rows from visitors.
- Proposal made to display DB total and filtered count side by side ("總數 1,244 / 篩選後 1,122") — user response pending.
- Museum page applies title-based dedup at render time (duplicate syndicated headlines collapse into one event).
- **Globe quality bar**: user rejects low-resolution (1024×512) fallback textures as "粗糙"; expects high-resolution (2048) textures and instant presentation. Globe should persist across route changes (keep home mounted, hide on leave) and restore instantly; preloading of globe packages/world data reduces first-load wait.
- **Globe pulse rings** (user feedback: rings too faint/hard to see): per-event randomized ring max radius (0.9–1.64), expansion speed (0.25–0.79), and repeat period (2.4–7.6s) derived from event ID, so rings vary in size and rhythm instead of being uniform. Center red dot enlarged 0.24 → 0.28 for focus. Implemented and build-verified; whole-scale size adjustment offered if user wants more/less.

## Decisions, constraints & rationale

- Framework: Vite + React.
- Data pipelines:
  1. **Incident data (upstream news DB)**: 6-hour cron (RSS, Google News, Reddit; classified). Original 1,244 rows untouched; backfill from 1,122 succeeded. Upstream source frozen after 2026-11-21 — recent syncs only re-send 13 existing rows, true new adds = 0. Sync auto-resumes if source updates.
  2. **GDELT**: requires crypto terms in the **title** plus physical-attack terms; political blacklist kept. Title dedup on sync. Retry spacing 60s (hard rate limits). Fetch window 72h; unique-ID dedup. Empty results from the strict filter are expected/normal.
  3. **Advisories**: UK (content API) + Canada (open-data API), daily; US State Dept line (`advisory-sync`) also exists.
- **GDACS line fully removed** (user decision). Schedules: GDELT every 6h offset 30 min from news sync; advisories daily.
- **Sync stats fix (deployed & verified)**: logging counts only genuinely new rows, not re-synced existing data.
- All new rows source-tagged; frontend filters unchanged.
- One upsert issue: unsupported `count: "exact"` / `ignoreDuplicates` params suspected — write approach adjusted.
- Supabase integrity audit clean; cron intact.
- **Skipped data lines**: Australia Smart Traveller (site unresponsive); ReliefWeb (needs app registration first).
- Deployment build fixes: build tooling in production deps; deploy shell needs explicit `npx`; build script installs packages first, then `vite build` (`NODE_OPTIONS=--max-old-space-size=4096`) → esbuild bundle `server/_core/index.ts` (ESM, packages external) → copy `server/fonts/*.ttf` to `dist/fonts/`.
- Deploys run in Bolt's WebContainer. Local builds abort ~5913 modules (exit 137) due to 3GB sandbox cap — use lightweight `typecheck` for local verification. Dependency auto-install intermittently fails; retry or avoid re-install.
- **Globe persistence fix (implemented, build passed)**: home route kept mounted but hidden when navigating away, WebGL/globe instance reused across route changes; 2048 texture cache; preload on page load. Awaiting user redeploy/verification.
- After globe-related changes, user must redeploy and hard-refresh (Ctrl+Shift+R) to see updates.
- Two pre-existing TypeScript errors remain (globe, defense pages).

## Open questions & assumptions

- Assumption: original upstream may resume; sync auto-picks it up. User informed no new events are being written currently (source frozen at 2026/11/21; GDELT strict filter finding nothing).
- Pending: ReliefWeb registration (user must request app name) before that line can be added.
- Pending: Australia Smart Traveller once site recovers.
- Pending: user decision on DB-total vs. filtered-count display.
- Pending: user visual confirmation that Museum dedup removes on-screen duplicates.
- Pending: user verification that globe persists across tab switches and renders at high resolution after redeploy.
- Pending: user feedback on new pulse-ring sizing (may need overall scale up/down).
- Unresolved: two type-check errors (globe, defense page).