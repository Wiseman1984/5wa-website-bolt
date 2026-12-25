/*
# Atomic reconciliation commit RPC

1. Purpose
   Closing the last gap identified before Phase 3 sign-off: the reconcile edge
   function previously performed three SEPARATE operations when committing
   formal results (lock-ownership validation RPC, report UPDATE, alert INSERT).
   If the alert INSERT failed after the report UPDATE succeeded, the database
   kept a completed report with NO alert (inconsistent state). This migration
   merges validation + report commit + alert creation into ONE atomic
   database transaction.

2. New function: public.commit_reconciliation_report(...)
   SECURITY DEFINER, search_path fixed to 'public', executable ONLY by
   service_role and postgres (revoked from PUBLIC/anon/authenticated).
   Single PL/pgSQL transaction that, in order:
     a. Validates lock ownership: threat_sync_locks row for p_source_id must
        exist with run_id = p_report_id AND locked_by = 'reconcile'.
     b. If validation FAILS: returns committed=false with reason; writes
        NOTHING (no diff list, no alert). The caller then records the failed
        status via the existing safe path (report UPDATE only).
     c. If validation SUCCEEDS: updates the reconciliation report to
        status='success' with counts, checked timestamps and diff lists.
     d. If a difference exists AND no reconciliation_diff alert for the same
        report (sync_group_id = 'reconciliation:<report_id>') exists:
        inserts ONE alert. This keeps the existing alert lifecycle rules and
        prevents duplicate alerts on repeated RPC calls.
   The report update and alert insert commit together or roll back together.

3. Modified code paths
   - threat-reconcile edge function (deployed separately) calls this RPC
     instead of the separate validate-then-update-then-insert sequence.
   - No changes to main sync, retry checker, schedules, or any other function.
   - No writes to threat_incidents anywhere.

4. Duplicate-alert guard
   - Partial unique index uq_reconcile_alert_per_report on
     threat_sync_alerts (sync_group_id) WHERE alert_type='reconciliation_diff':
     database-enforced guarantee that one report can never have two diff
     alerts, even under concurrent RPC calls. The RPC checks for an existing
     alert first and skips the insert when one exists.
*/

CREATE UNIQUE INDEX IF NOT EXISTS uq_reconcile_alert_per_report
  ON public.threat_sync_alerts (sync_group_id)
  WHERE alert_type = 'reconciliation_diff';

CREATE OR REPLACE FUNCTION public.commit_reconciliation_report(
  p_report_id uuid,
  p_source_id text,
  p_source_checked_at timestamptz,
  p_destination_checked_at timestamptz,
  p_source_record_count integer,
  p_destination_record_count integer,
  p_missing_in_destination jsonb,
  p_missing_in_source jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_owned boolean;
  v_has_diff boolean;
  v_alert_exists boolean;
  v_alert_created boolean;
BEGIN
  -- (a) Lock ownership validation, first statement of the same transaction
  SELECT EXISTS (
    SELECT 1
    FROM public.threat_sync_locks
    WHERE source_id = p_source_id
      AND run_id = p_report_id
      AND locked_by = 'reconcile'
  ) INTO v_owned;

  IF NOT v_owned THEN
    -- (b) Validation failed: write nothing, report back to caller
    RETURN jsonb_build_object(
      'committed', false,
      'reason', 'lock_ownership_validation_failed',
      'alert_created', false
    );
  END IF;

  v_has_diff := jsonb_array_length(p_missing_in_destination) > 0
             OR jsonb_array_length(p_missing_in_source) > 0;

  -- (c) Formal report update (same transaction as the alert insert below)
  UPDATE public.threat_sync_reconciliation_reports
  SET completed_at = now(),
      status = 'success',
      source_checked_at = p_source_checked_at,
      destination_checked_at = p_destination_checked_at,
      source_record_count = p_source_record_count,
      destination_record_count = p_destination_record_count,
      missing_in_destination = p_missing_in_destination,
      missing_in_source = p_missing_in_source,
      error_message = NULL,
      next_retry_at = NULL
  WHERE id = p_report_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'reconciliation report % not found', p_report_id;
  END IF;

  -- (d) Create the diff alert only when a difference exists and no alert
  --     for this report has been created before (duplicate guard)
  v_alert_created := false;
  IF v_has_diff THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.threat_sync_alerts
      WHERE sync_group_id = 'reconciliation:' || p_report_id::text
        AND alert_type = 'reconciliation_diff'
    ) INTO v_alert_exists;

    IF NOT v_alert_exists THEN
      INSERT INTO public.threat_sync_alerts (
        source_id,
        sync_group_id,
        alert_type,
        message,
        last_error_message
      ) VALUES (
        p_source_id,
        'reconciliation:' || p_report_id::text,
        'reconciliation_diff',
        'Reconciliation ' || p_report_id::text || ': '
          || jsonb_array_length(p_missing_in_destination)::text
          || ' missing in destination, '
          || jsonb_array_length(p_missing_in_source)::text
          || ' missing in source',
        NULL
      );
      v_alert_created := true;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'committed', true,
    'alert_created', v_alert_created
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.commit_reconciliation_report(uuid, text, timestamptz, timestamptz, integer, integer, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_reconciliation_report(uuid, text, timestamptz, timestamptz, integer, integer, jsonb, jsonb) TO service_role, postgres;
