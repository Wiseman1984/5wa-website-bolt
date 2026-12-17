/*
# Schedule multi-source incident sync and global advisory sync

1. New Scheduled Jobs (pg_cron)
  - `multi-source-sync-every-6h`: every 6 hours, at half past the hour
    (offset from the existing threat-sync job to avoid overlap). POSTs to the
    multi-source-sync Edge Function, which fetches GDACS RSS plus a GDELT
    article list (keyword pre-filtered) into threat_incidents.
  - `global-advisory-sync-daily`: daily at 07:40 UTC. POSTs to the
    global-advisory-sync Edge Function, which fetches UK FCDO (GOV.UK Content
    API) and Canada GAC (open data) travel advisories into
    official_travel_advisories.
  - Both use the project's anon key in the Authorization header, matching the
    existing threat-sync job pattern (functions have verify_jwt off).

2. Security
  - No table or policy changes; functions run under service_role internally.

3. Notes
  - Schedules are offset from the existing threat-sync job so the three
    pipelines never fire in the same minute.
*/

SELECT cron.schedule(
  'multi-source-sync-every-6h',
  '30 */6 * * *',
  $$
    SELECT net.http_post(
      url := 'https://vyihdihilcvppffrzxcd.supabase.co/functions/v1/multi-source-sync',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ5aWhkaWhpbGN2cHBmZnJ6eGNkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk4MjUyNjcsImV4cCI6MjEwNTQwMTI2N30._m4b7cFmA_h55itmE942ntIkYyiemUPvxk2JInz--Wo'
      ),
      body := '{}'::jsonb
    );
  $$
);

SELECT cron.schedule(
  'global-advisory-sync-daily',
  '40 7 * * *',
  $$
    SELECT net.http_post(
      url := 'https://vyihdihilcvppffrzxcd.supabase.co/functions/v1/global-advisory-sync',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ5aWhkaWhpbGN2cHBmZnJ6eGNkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk4MjUyNjcsImV4cCI6MjEwNTQwMTI2N30._m4b7cFmA_h55itmE942ntIkYyiemUPvxk2JInz--Wo'
      ),
      body := '{}'::jsonb
    );
  $$
);
