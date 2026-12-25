/*
# Resolve threat sync alerts by source on any success

1. Modified Functions
- `resolve_threat_sync_alerts(p_source_id text)`: now resolves ALL open alerts for
  the source, regardless of sync group. Rationale: a recovery sync starts a new
  sync group, so matching on group id would leave the previous group's alert open
  forever even after data is healthy again.

2. Security
- Unchanged: SECURITY DEFINER, fixed search_path, EXECUTE only for service_role
  and postgres.
*/

CREATE OR REPLACE FUNCTION public.resolve_threat_sync_alerts(p_source_id text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.threat_sync_alerts
  SET resolved_at = now(),
      resolved_status = 'success'
  WHERE source_id = p_source_id
    AND resolved_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.resolve_threat_sync_alerts(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_threat_sync_alerts(text) TO service_role, postgres;
