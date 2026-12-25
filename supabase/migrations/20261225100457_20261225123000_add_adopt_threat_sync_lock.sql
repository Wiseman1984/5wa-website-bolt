/*
# Let retry attempts adopt the lock reserved by the retry checker

1. Problem
The per-minute retry checker acquires the source lock before dispatching the
retry, so the dispatched threat-sync attempt found the lock held (by its own
reservation), treated it as a concurrent sync, and skipped. Retries were
therefore never executed.

2. New Functions
- `adopt_threat_sync_lock(p_source_id text, p_sync_group_id text, p_run_id uuid)`:
  atomically hands the lock to a retry attempt when the current holder is the
  retry checker's reservation for the SAME sync group, or when the lock is stale
  (> 15 minutes). Returns true when the caller now holds the lock.

3. Security
- SECURITY DEFINER, fixed search_path, EXECUTE only for service_role and
  postgres; revoked from PUBLIC/anon/authenticated like the other lock helpers.
*/

CREATE OR REPLACE FUNCTION public.adopt_threat_sync_lock(
  p_source_id text,
  p_sync_group_id text,
  p_run_id uuid
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.threat_sync_locks AS l
  SET run_id = p_run_id,
      locked_at = now(),
      locked_by = 'retry'
  WHERE l.source_id = p_source_id
    AND (
      (
        l.locked_by = 'retry'
        AND EXISTS (
          SELECT 1 FROM public.threat_sync_runs r
          WHERE r.id = l.run_id
            AND r.sync_group_id = p_sync_group_id
        )
      )
      OR l.locked_at < now() - interval '15 minutes'
    )
  RETURNING true;
$$;

REVOKE ALL ON FUNCTION public.adopt_threat_sync_lock(text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adopt_threat_sync_lock(text, text, uuid) TO service_role, postgres;
