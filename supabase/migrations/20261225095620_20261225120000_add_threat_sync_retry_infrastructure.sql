/*
# Threat sync retry infrastructure

1. Modified Tables
- `threat_sync_runs`
  - `status`: CHECK now also allows 'running', so an in-flight sync is no longer
    recorded as 'failed'. The sync function marks a run 'running' at start and
    updates it to 'success' or 'failed' with next_retry_at when finished.
  - `sync_group_id` (text): groups a scheduled run with its retries.
  - `attempt_number` (integer, default 1): 1 = scheduled attempt, 2..4 = retries.
  - `next_retry_at` (timestamptz): when a failed run becomes retry-eligible;
    cleared on dispatch and on success.

2. New Tables
- `threat_sync_locks` — one row per source: locked_at, locked_by ('scheduled' or
  'retry'), run_id. Taken atomically by `acquire_threat_sync_lock` so the main
  schedule and the retry checker never process the same batch together. Locks
  held longer than 15 minutes are treated as expired.
- `threat_sync_alerts` — open alerts (resolved_at NULL) when retries are
  exhausted; resolved by a later successful sync.

3. New Functions
- `acquire_threat_sync_lock(source, by, run)`: atomic INSERT ... ON CONFLICT
  ... WHERE locked_at < now()-'15 minutes' RETURNING true.
- `release_threat_sync_lock(source, run)`: releases only if the run owns it.
- `maybe_retry_threat_sync()`: per-minute retry checker. SELECT ... FOR UPDATE
  SKIP LOCKED picks one due retry (oldest first, attempt_number < 4); takes the
  database lock as 'retry'; dispatches threat-sync via net.http_post (returns a
  queue id, fire-and-forget); clears next_retry_at only when the enqueue
  succeeded. Overlapping invocations are serialized by SKIP LOCKED and the lock.
- `resolve_threat_sync_alerts(source, group)`: resolves open alerts after success.

4. Security
- RLS enabled on both new tables, NO policies: anon/authenticated have no access.
- Lock/retry/alert functions are SECURITY DEFINER, fixed search_path, EXECUTE
  revoked from PUBLIC/anon/authenticated and granted only to service_role and
  postgres (pg_cron runs as postgres). Visitors cannot trigger retries or
  manipulate locks.

5. Notes
- No deletion of any data; historical runs keep NULL group/attempt values.
- Retry idempotency: retries reuse sync_group_id; the sync upserts on the
  incidents primary key, so repeated attempts never duplicate incident data.
- net.http_post is asynchronous; if the dispatched attempt itself fails, the run
  records the failure and the checker schedules the next backoff.
*/

ALTER TABLE public.threat_sync_runs
  ADD COLUMN IF NOT EXISTS sync_group_id text,
  ADD COLUMN IF NOT EXISTS attempt_number integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS next_retry_at timestamptz;

ALTER TABLE public.threat_sync_runs DROP CONSTRAINT IF EXISTS threat_sync_runs_status_check;
ALTER TABLE public.threat_sync_runs ADD CONSTRAINT threat_sync_runs_status_check
  CHECK (status = ANY (ARRAY['success'::text, 'partial'::text, 'failed'::text, 'running'::text]));

CREATE INDEX IF NOT EXISTS idx_threat_sync_runs_retry_due
  ON public.threat_sync_runs (next_retry_at)
  WHERE status = 'failed' AND next_retry_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_threat_sync_runs_sync_group
  ON public.threat_sync_runs (sync_group_id);

CREATE TABLE IF NOT EXISTS public.threat_sync_locks (
  source_id text PRIMARY KEY,
  locked_at timestamptz NOT NULL DEFAULT now(),
  locked_by text NOT NULL DEFAULT 'scheduled',
  run_id uuid
);

ALTER TABLE public.threat_sync_locks ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.threat_sync_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id text NOT NULL,
  sync_group_id text NOT NULL,
  alert_type text NOT NULL DEFAULT 'retries_exhausted',
  message text NOT NULL,
  last_error_message text,
  resolved_at timestamptz,
  resolved_status text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.threat_sync_alerts ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.threat_sync_locks TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.threat_sync_alerts TO service_role;

CREATE OR REPLACE FUNCTION public.acquire_threat_sync_lock(
  p_source_id text,
  p_locked_by text,
  p_run_id uuid
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.threat_sync_locks AS l (source_id, locked_at, locked_by, run_id)
  VALUES (p_source_id, now(), p_locked_by, p_run_id)
  ON CONFLICT (source_id) DO UPDATE
    SET locked_at = EXCLUDED.locked_at,
        locked_by = EXCLUDED.locked_by,
        run_id = EXCLUDED.run_id
    WHERE l.locked_at < now() - interval '15 minutes'
  RETURNING true;
$$;

CREATE OR REPLACE FUNCTION public.release_threat_sync_lock(
  p_source_id text,
  p_run_id uuid
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.threat_sync_locks
  WHERE source_id = p_source_id
    AND run_id = p_run_id;
$$;

CREATE OR REPLACE FUNCTION public.maybe_retry_threat_sync()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_run public.threat_sync_runs;
  v_request_id bigint;
BEGIN
  SELECT * INTO v_run
  FROM public.threat_sync_runs
  WHERE status = 'failed'
    AND next_retry_at IS NOT NULL
    AND next_retry_at <= now()
    AND attempt_number < 4
  ORDER BY next_retry_at ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF v_run.id IS NULL THEN
    RETURN jsonb_build_object('dispatched', false, 'reason', 'no_due_retry');
  END IF;

  IF NOT public.acquire_threat_sync_lock(v_run.source_id, 'retry', v_run.id) THEN
    RETURN jsonb_build_object('dispatched', false, 'reason', 'locked');
  END IF;

  SELECT net.http_post(
    url := 'https://vyihdihilcvppffrzxcd.supabase.co/functions/v1/threat-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ5aWhkaWhpbGN2cHBmZnJ6eGNkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk4MjUyNjcsImV4cCI6MjEwNTQwMTI2N30._m4b7cFmA_h55itmE942ntIkYyiemUPvxk2JInz--Wo'
    ),
    body := jsonb_build_object(
      'retry_group_id', v_run.sync_group_id,
      'attempt_number', v_run.attempt_number + 1
    )
  ) INTO v_request_id;

  IF v_request_id IS NULL THEN
    RETURN jsonb_build_object('dispatched', false, 'reason', 'enqueue_failed');
  END IF;

  UPDATE public.threat_sync_runs
  SET next_retry_at = NULL
  WHERE id = v_run.id;

  RETURN jsonb_build_object(
    'dispatched', true,
    'run_id', v_run.id,
    'sync_group_id', v_run.sync_group_id,
    'attempt', v_run.attempt_number + 1,
    'request_id', v_request_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_threat_sync_alerts(
  p_source_id text,
  p_sync_group_id text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.threat_sync_alerts
  SET resolved_at = now(),
      resolved_status = 'success'
  WHERE source_id = p_source_id
    AND sync_group_id = p_sync_group_id
    AND resolved_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.maybe_retry_threat_sync() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.acquire_threat_sync_lock(text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_threat_sync_lock(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_threat_sync_alerts(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maybe_retry_threat_sync() TO service_role, postgres;
GRANT EXECUTE ON FUNCTION public.acquire_threat_sync_lock(text, text, uuid) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION public.release_threat_sync_lock(text, uuid) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION public.resolve_threat_sync_alerts(text, text) TO service_role, postgres;
