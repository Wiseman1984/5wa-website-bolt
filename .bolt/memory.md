# Project memory

## Product intent & audience

- **5WA**: data monitoring app for physical security incidents targeting cryptocurrency holders (綁架、搶劫、勒索、入侵等), backed by an existing Supabase database (already provisioned — do not re-setup).
- Audience tracks incident record counts, sync freshness, and filtered views (DB total vs. filtered display counts differ by design).
- Includes a globe component (地球儀), a defense page (防禦頁), and a Museum page (main incident list); features: map, 3D globe, share-image (OG) generator.
- Scope guard: natural disasters (earthquakes, floods, wildfires, volcanoes) are out of scope — user confirmed explicitly. Politically flavored content (elections, presidents, court cases, obituaries) is also unwanted; relevance requires the incident itself involve crypto assets.

## Brand personality & voice

- Not yet inferred.

## Visual design & UX direction

- Frontend has physical-security keyword filters on homepage and AI assistant, hiding off-topic rows from visitors.
- Proposal made to display DB total and filtered count side by side ("總數 1,244 / 篩選後 1,122") — user response pending.
- Museum page now applies title-based dedup at render time (duplicate syndicated headlines collapse into one event).

## Decisions, constraints & rationale

- Framework: Vite + React.
- Data pipelines:
  1. **Incident data (upstream news DB)**: 6-hour cron (RSS, Google News, Reddit; classified). Original 1,244 rows untouched; backfill from 1,122 succeeded (2-day lookback + pagination for `country = 'Unknown'`). Upstream frozen after 2026-11-21; sync auto-resumes if source updates.
  2. **GDELT**: tightened after user reported off-topic/duplicate news. Now requires crypto terms in the **title** plus physical-attack terms; political blacklist also kept (too coarse alone — "Trump plan" bypassed it). Title dedup on sync (syndicated copies share titles under different URLs). Retry spacing widened to 60s (GDELT rate-limits hard; 20s retry caused 429 loops). Fetch window widened to 72h; unique-ID dedup prevents re-writing old articles. All 14 previously ingested GDELT rows deleted after user confirmed noise; DB back to clean 1,244. Empty result sets from the strict filter are expected/normal.
  3. **Advisories**: UK (content API, 226 countries) + Canada (open-data API, 230 countries), daily schedule; US State Dept line (`advisory-sync`) also exists.
- **GDACS line fully removed** (user decision). Schedules: GDELT every 6h offset 30 min from news sync; advisories daily.
- All new rows source-tagged; frontend filters unchanged.
- One upsert issue: unsupported `count: "exact"` / `ignoreDuplicates` params suspected — write approach adjusted.
- Supabase integrity audit clean; source key unchanged since 2026/09/22, cron intact.
- **Skipped data lines**: Australia Smart Traveller (site unresponsive); ReliefWeb (needs app registration at apidoc.reliefweb.int first).
- Deployment build fixes (in sequence): build tooling in production deps; deploy shell doesn't resolve `node_modules/.bin` → use explicit `npx`; deploy env may skip install → build script installs packages first. Build script: install deps → `vite build` (`NODE_OPTIONS=--max-old-space-size=4096`) → esbuild bundle `server/_core/index.ts` (ESM, packages external) → copy `server/fonts/*.ttf` to `dist/fonts/`.
- Deploys run in Bolt's WebContainer (previously Manus WebDev). Local builds abort ~5913 modules (exit 137) due to 3GB sandbox cap — deploy env unaffected; use lightweight `typecheck` for local verification.
- Two pre-existing TypeScript errors remain (globe, defense pages).

## Open questions & assumptions

- Assumption: original upstream may resume; sync auto-picks it up alongside new lines.
- Pending: ReliefWeb registration (user must request app name) before that line can be added.
- Pending: Australia Smart Traveller once site recovers.
- Pending: user redeploy after deps-install-in-build fix.
- Pending: user decision on DB-total vs. filtered-count display.
- Pending: user visual confirmation that Museum dedup removes on-screen duplicates.
- Pending: user follow-up — previous run hit its time limit mid-task; remaining work continued in next turn.
- Unresolved: two type-check errors (globe, defense page).