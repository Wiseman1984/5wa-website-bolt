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
- **Globe quality bar**: user rejects low-resolution (1024×512) fallback textures as "粗糙"; expects high-resolution (2048) textures and instant presentation. Re-initialization on tab switch (~6.7s rebuild) is unacceptable — globe should persist across route changes (keep home mounted, hide on leave) and restore instantly when returning.
- Use preloading of globe packages/world data to reduce first-load wait.

## Decisions, constraints & rationale

- Framework: Vite + React.
- Data pipelines:
  1. **Incident data (upstream news DB)**: 6-hour cron (RSS, Google News, Reddit; classified). Original 1,244 rows untouched; backfill from 1,122 succeeded. Upstream source frozen after 2026-11-21 — verified: recent syncs only re-send 13 existing rows within 2-day lookback, true new adds = 0. Sync auto-resumes if source updates.
  2. **GDELT**: requires crypto terms in the **title** plus physical-attack terms; political blacklist also kept. Title dedup on sync (syndicated copies share titles under different URLs). Retry spacing 60s (GDELT rate-limits hard). Fetch window 72h; unique-ID dedup prevents re-writing old articles. Empty result sets from the strict filter are expected/normal.
  3. **Advisories**: UK (content API) + Canada (open-data API), daily schedule; US State Dept line (`advisory-sync`) also exists.
- **GDACS line fully removed** (user decision). Schedules: GDELT every 6h offset 30 min from news sync; advisories daily.
- **Sync stats fix (deployed & verified)**: sync logging now counts only genuinely new rows, so "re-synced existing data" is no longer misreported as new inserts.
- All new rows source-tagged; frontend filters unchanged.
- One upsert issue: unsupported `count: "exact"` / `ignoreDuplicates` params suspected — write approach adjusted.
- Supabase integrity audit clean; cron intact.
- **Skipped data lines**: Australia Smart Traveller (site unresponsive); ReliefWeb (needs app registration at apidoc.reliefweb.int first).
- Deployment build fixes (in sequence): build tooling in production deps; deploy shell doesn't resolve `node_modules/.bin` → use explicit `npx`; deploy env may skip install → build script installs packages first. Build script: install deps → `vite build` (`NODE_OPTIONS=--max-old-space-size=4096`) → esbuild bundle `server/_core/index.ts` (ESM, packages external) → copy `server/fonts/*.ttf` to `dist/fonts/`.
- Deploys run in Bolt's WebContainer (previously Manus WebDev). Local builds abort ~5913 modules (exit 137) due to 3GB sandbox cap — deploy env unaffected; use lightweight `typecheck` for local verification. Dependency auto-install intermittently fails; retry or avoid re-install to work around.
- **Globe persistence fix (implemented, build passed)**: home route kept mounted but hidden when navigating away, WebGL/globe instance reused across route changes; texture cache upgraded back to 2048; globe package + world data preloaded on page load. Awaiting user redeploy/verification.
- Two pre-existing TypeScript errors remain (globe, defense pages).

## Open questions & assumptions

- Assumption: original upstream may resume; sync auto-picks it up alongside new lines. User was informed that no new events are being written currently (source frozen at 2026/11/21; GDELT strict filter finding nothing).
- Pending: ReliefWeb registration (user must request app name) before that line can be added.
- Pending: Australia Smart Traveller once site recovers.
- Pending: user decision on DB-total vs. filtered-count display.
- Pending: user visual confirmation that Museum dedup removes on-screen duplicates.
- Pending: user verification that globe persists across tab switches and renders at high resolution after redeploy.
- Unresolved: two type-check errors (globe, defense page).