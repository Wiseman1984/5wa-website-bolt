/*
# Reconciliation mutual-exclusion lock protection + deferred retry infrastructure

1. Purpose
   Weekly reconciliation must not run while the main sync or retry checker is
   writing data, otherwise it may record a temporary (mid-sync) difference as
   a real one. This migration makes reconciliation participate in the SAME
   atomic lock used by sync/retry (threat_sync_locks), adds a bounded
   deferred-retry mechanism when the lock is busy, and adds a lock-ownership
   validation before any formal report/alert is committed.

2. Modified table: threat_sync_reconciliation_reports
   - status CHECK widened: now allows 'deferred_sync_in_progress'
     (meaning: reconciliation was postponed because a sync holds the lock).
   - New columns:
     - retry_count integer NOT NULL DEFAULT 0 -- number of retry DISPATCH
       attempts consumed for this deferred report.
     - next_retry_at timestamptz -- earliest time the next retry dispatch may
       claim this row (set to now()+5 minutes on each claim).
     - retry_deadline_at timestamptz -- abandonment deadline (created_at + 60
       minutes); past this, retries stop and the row is finalised as failed.

3. New index
   - Partial unique index uq_reconcile_deferred_per_source on (source_id)
     WHERE status = 'deferred_sync_in_progress': guarantees at most one open
     deferred report per source (cron replays cannot create duplicates).

4. New functions (both SECURITY DEFINER, fixed search_path, executable ONLY
   by service_role and postgres; revoked from PUBLIC/anon/authenticated)
   - reconcile_lock_is_owned(p_source_id text, p_report_id uuid) RETURNS boolean
     Read-only check that the source lock row currently exists with
     run_id = p_report_id AND locked_by = 'reconcile'. Called by the
     threat-reconcile edge function immediately before writing the formal
     report and any reconciliation_diff alert: if the lock was taken over
     (15-minute expiry rule), the stale run may not commit formal results.
   - dispatch_deferred_reconciliations() RETURNS jsonb
     Runs every 5 minutes via pg_cron. Atomically claims at most ONE due
     deferred report using the agreed single-statement pattern:
       UPDATE ... SET retry_count = retry_count + 1,
                      next_retry_at = now() + interval '5 minutes'
       WHERE status = 'deferred_sync_in_progress'
         AND retry_count < 12
         AND now() < retry_deadline_at
         AND next_retry_at <= now()
     Concurrent checker runs can never claim the same row: the second runner
     re-evaluates the WHERE clause against the committed next_retry_at and
     updates 0 rows. After a successful claim it fire-and-forget dispatches
     threat-reconcile with resume_report_id (60s timeout). Rows past their
     retry_deadline_at are first finalised as failed (abandoned) so retries
     stop with a clear final state.

5. Cron schedule changes
   - threat-reconcile-weekly moved from 0 3 * * 1 to 10 3 * * 1
     (staggered away from the on-the-hour main sync; same convention as the
     multi-source sync offset).
   - New job threat-reconcile-retry-checker, running every 5 minutes, calls
     public.dispatch_deferred_reconciliations().
   - All other existing jobs are untouched.

6. Security
   - No RLS/policy changes (tables stay closed to anon by default).
   - New functions follow the least-privilege grant pattern described above.

7. Notes
   - Strictly read-only with respect to threat_incidents: no INSERT/UPDATE/
     DELETE on incident data anywhere in this change.
   - Accepted risk R-1: if reconciliation holds the lock, a main sync that
     starts during those seconds is skipped once and catches up on the next
     6-hour cycle (2-day lookback + idempotent upsert).
*/

-- 1. Widen status CHECK
ALTER TABLE public.threat_sync_reconciliation_reports
  DROP CONSTRAINT threat_sync_reconciliation_reports_status_check;
ALTER TABLE public.threat_sync_reconciliation_reports
  ADD CONSTRAINT threat_sync_reconciliation_reports_status_check
  CHECK (status = ANY (ARRAY['success'::text, 'failed'::text, 'deferred_sync_in_progress'::text]));

-- 2. Retry persistence columns
ALTER TABLE public.threat_sync_reconciliation_reports
  ADD COLUMN IF NOT EXISTS retry_count integer NOT NULL DEFAULT 0;
ALTER TABLE public.threat_sync_reconciliation_reports
  ADD COLUMN IF NOT EXISTS next_retry_at timestamptz;
ALTER TABLE public.threat_sync_reconciliation_reports
  ADD COLUMN IF NOT EXISTS retry_deadline_at timestamptz;

-- 3. One open deferred report per source
CREATE UNIQUE INDEX IF NOT EXISTS uq_reconcile_deferred_per_source
  ON public.threat_sync_reconciliation_reports (source_id)
  WHERE status = 'deferred_sync_in_progress';

-- 4a. Lock ownership validation (read-only)
CREATE OR REPLACE FUNCTION public.reconcile_lock_is_owned(p_source_id text, p_report_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
SELECT EXISTS (
  SELECT 1
  FROM public.threat_sync_locks
  WHERE source_id = p_source_id
    AND run_id = p_report_id
    AND locked_by = 'reconcile'
);
$function$;

-- 4b. Every-5-minutes deferred reconciliation dispatcher
CREATE OR REPLACE FUNCTION public.dispatch_deferred_reconciliations()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_candidate_id uuid;
  v_claimed_id uuid;
  v_request_id bigint;
BEGIN
  -- Finalise abandoned deferred rows (retries exhausted by deadline)
  UPDATE public.threat_sync_reconciliation_reports
  SET status = 'failed',
      completed_at = now(),
      error_message = 'Sync still in progress beyond 60-minute retry deadline; reconciliation abandoned for this cycle'
  WHERE status = 'deferred_sync_in_progress'
    AND now() >= retry_deadline_at;

  -- Pick the single most-due candidate
  SELECT id INTO v_candidate_id
  FROM public.threat_sync_reconciliation_reports
  WHERE status = 'deferred_sync_in_progress'
    AND retry_count < 12
    AND now() < retry_deadline_at
    AND next_retry_at <= now()
  ORDER BY next_retry_at ASC
  LIMIT 1;

  IF v_candidate_id IS NULL THEN
    RETURN jsonb_build_object('dispatched', false, 'reason', 'no_due_deferred');
  END IF;

  -- Atomic claim: concurrent runners re-evaluate next_retry_at; only one wins
  UPDATE public.threat_sync_reconciliation_reports
  SET retry_count = retry_count + 1,
      next_retry_at = now() + interval '5 minutes'
  WHERE id = v_candidate_id
    AND status = 'deferred_sync_in_progress'
    AND retry_count < 12
    AND now() < retry_deadline_at
    AND next_retry_at <= now()
  RETURNING id INTO v_claimed_id;

  IF v_claimed_id IS NULL THEN
    RETURN jsonb_build_object('dispatched', false, 'reason', 'claimed_by_concurrent_runner');
  END IF;

  SELECT net.http_post(
    url := 'https://vyihdihilcvppffrzxcd.supabase.co/functions/v1/threat-reconcile',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ5aWhkaWhpbGN2cHBmZnJ6eGNkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk4MjUyNjcsImV4cCI6MjEwNTQwMTI2N30._m4b7cFmA_h55itmE942ntIkYyiemUPvxk2JInz--Wo'
    ),
    body := jsonb_build_object('resume_report_id', v_claimed_id),
    timeout_milliseconds := 60000
  ) INTO v_request_id;

  IF v_request_id IS NULL THEN
    RETURN jsonb_build_object('dispatched', false, 'reason', 'enqueue_failed', 'report_id', v_claimed_id);
  END IF;

  RETURN jsonb_build_object(
    'dispatched', true,
    'report_id', v_claimed_id,
    'retry_count', (SELECT retry_count FROM public.threat_sync_reconciliation_reports WHERE id = v_claimed_id),
    'request_id', v_request_id
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.reconcile_lock_is_owned(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.dispatch_deferred_reconciliations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_lock_is_owned(text, uuid) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION public.dispatch_deferred_reconciliations() TO service_role, postgres;

-- 5. Cron: stagger weekly reconcile to 03:10 UTC, add 5-minute dispatcher
SELECT cron.unschedule('threat-reconcile-weekly');
SELECT cron.schedule(
  'threat-reconcile-weekly',
  '10 3 * * 1',
  $$
  SELECT net.http_post(
    url := 'https://vyihdihilcvppffrzxcd.supabase.co/functions/v1/threat-reconcile',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ5aWhkaWhpbGN2cHBmZnJ6eGNkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk4MjUyNjcsImV4cCI6MjEwNTQwMTI2N30._m4b7cFmA_h55itmE942ntIkYyiemUPvxk2JInz--Wo'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);

SELECT cron.schedule(
  'threat-reconcile-retry-checker',
  '*/5 * * * *',
  $$SELECT public.dispatch_deferred_reconciliations();$$
);
