/*
# Add threat sync monitoring

1. Modified Tables
- `threat_sync_runs`
  - `sync_mode`: 'incremental' or 'full', set by the sync function.
  - `source_record_count`: total rows in the source table at run time.
  - `inserted_count`: rows newly inserted by the run.
  - `updated_count`: existing rows refreshed by the run.
  - `failed_count`: rows in batches that failed to write.
  - `duration_ms`: total run time in milliseconds.

2. Functions
- `get_threat_sync_status(p_source_id text)`: returns the last successful sync, last
  run status, durations, record counters, consecutive failure count and last error
  for one sync source. Read-only (STABLE), runs as the table owner, does not expose
  any credentials.

3. Security
- Existing anon SELECT policy on `threat_sync_runs` is untouched; the website's
  public read posture is unchanged.
- The RPC is granted to anon and authenticated to match the existing public-read
  posture of the sync runs table.

4. Compatibility
- New columns are NOT NULL with defaults, so older rows and the current six-hour
  sync keep working; historical run records are preserved.
- No retry logic, reconciliation, soft delete or data deletion is introduced here.
*/

ALTER TABLE public.threat_sync_runs
  ADD COLUMN IF NOT EXISTS sync_mode text NOT NULL DEFAULT 'incremental',
  ADD COLUMN IF NOT EXISTS source_record_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS inserted_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS failed_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS duration_ms integer;

CREATE INDEX IF NOT EXISTS idx_threat_sync_runs_source_started_at
  ON public.threat_sync_runs (source_id, started_at DESC);

CREATE OR REPLACE FUNCTION public.get_threat_sync_status(p_source_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_latest public.threat_sync_runs;
  v_last_success public.threat_sync_runs;
  v_consecutive_failures integer := 0;
BEGIN
  SELECT * INTO v_latest
  FROM public.threat_sync_runs
  WHERE source_id = p_source_id
  ORDER BY started_at DESC, id DESC
  LIMIT 1;

  SELECT * INTO v_last_success
  FROM public.threat_sync_runs
  WHERE source_id = p_source_id
    AND status = 'success'
  ORDER BY started_at DESC, id DESC
  LIMIT 1;

  -- Failures that happened after the most recent success, plus all failures
  -- when there has never been a success.
  SELECT count(*) INTO v_consecutive_failures
  FROM public.threat_sync_runs
  WHERE source_id = p_source_id
    AND status = 'failed'
    AND (v_last_success.id IS NULL OR started_at > v_last_success.started_at);

  RETURN jsonb_build_object(
    'source_id', p_source_id,
    'last_successful_sync', v_last_success.completed_at,
    'last_successful_duration_ms', v_last_success.duration_ms,
    'last_sync_at', v_latest.completed_at,
    'last_sync_status', v_latest.status,
    'last_sync_duration_ms', v_latest.duration_ms,
    'source_record_count', v_last_success.source_record_count,
    'inserted_count', v_last_success.inserted_count,
    'updated_count', v_last_success.updated_count,
    'failed_count', v_last_success.failed_count,
    'consecutive_failure_count', v_consecutive_failures,
    'last_error_message', v_latest.error_message
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_threat_sync_status(p_source_id text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_threat_sync_status(p_source_id text) TO anon, authenticated;
