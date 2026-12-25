/*
# Fix retry dispatch timeout in maybe_retry_threat_sync

1. Modified Functions
- `maybe_retry_threat_sync()`: net.http_post now passes timeout_milliseconds :=
  60000. The previous default (5 s) aborted the request during the threat-sync
  function's cold start, so retries were silently lost while next_retry_at had
  already been cleared.

2. Security
- Unchanged: SECURITY DEFINER, fixed search_path, EXECUTE only for service_role
  and postgres.
*/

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
    ),
    timeout_milliseconds := 60000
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

REVOKE ALL ON FUNCTION public.maybe_retry_threat_sync() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.maybe_retry_threat_sync() TO service_role, postgres;
