/*
# Threat reconciliation reports (Phase 3)

1. New Tables
- `threat_sync_reconciliation_reports` — one row per weekly full reconciliation
  run of the threat incidents table. Report only: nothing in this pipeline ever
  writes to `threat_incidents`.
  - `id` (uuid, primary key)
  - `source_id` (text, not null) — logical sync source, e.g. 'threat-incidents'.
  - `source_checked_at` / `destination_checked_at` (timestamptz) — the moment the
    source DB and the destination (website) DB ID snapshots were taken, so a
    concurrent sync between the two reads is visible in the report.
  - `started_at` / `completed_at` (timestamptz)
  - `status` (text, not null, check success/failed) with `error_message`.
  - `source_record_count` / `destination_record_count` (integer)
  - `missing_in_destination` / `missing_in_source` (jsonb, not null, default [])
    — UUID lists usable directly for backfill (feed them to the existing
    threat-sync upsert path).
  - `created_at`

2. Alert Lifecycle Change
- Reconciliation differences raise an alert in the EXISTING `threat_sync_alerts`
  table with alert_type 'reconciliation_diff' (message + counts; the ID lists
  live in the report row). These alerts resolve through the same existing rule:
  any later successful sync (or reconciliation with zero differences) resolves
  all open alerts for the source. No new alert machinery is introduced.

3. Security
- RLS enabled on the new table, NO policies: anon/authenticated have no access;
  only service_role (edge function) and postgres read/write it, via explicit
  grants. No EXECUTE-bearing new functions are exposed to client roles.

4. Notes
- Strictly read-only against threat_incidents on both sides.
- No soft delete columns are added or used.
- Weekly schedule and the threat-reconcile edge function are created separately.
*/

CREATE TABLE IF NOT EXISTS public.threat_sync_reconciliation_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id text NOT NULL,
  source_checked_at timestamptz,
  destination_checked_at timestamptz,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  status text NOT NULL DEFAULT 'success',
  error_message text,
  source_record_count integer NOT NULL DEFAULT 0,
  destination_record_count integer NOT NULL DEFAULT 0,
  missing_in_destination jsonb NOT NULL DEFAULT '[]'::jsonb,
  missing_in_source jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT threat_sync_reconciliation_reports_status_check
    CHECK (status = ANY (ARRAY['success'::text, 'failed'::text]))
);

ALTER TABLE public.threat_sync_reconciliation_reports ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.threat_sync_reconciliation_reports TO service_role;
GRANT SELECT ON public.threat_sync_reconciliation_reports TO postgres;

CREATE INDEX IF NOT EXISTS idx_threat_sync_recon_reports_source_started
  ON public.threat_sync_reconciliation_reports (source_id, started_at DESC);
