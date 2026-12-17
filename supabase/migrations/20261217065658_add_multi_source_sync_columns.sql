/*
# Add multi-source sync support to threat_incidents and sync_runs

1. Modified Tables
  - `threat_incidents`
    - `external_id` (text, nullable): stable identifier from the upstream source
      (e.g. "gdacs:EQ1582943", "gdelt:<url-hash>"). Used for idempotent upserts
      across sources. Nullable so existing rows are unaffected.
    - `source_id` (text, nullable, default 'threat-incidents'): which pipeline
      produced the row ("threat-incidents" = original upstream news source,
      "gdacs", "gdelt").
    - Unique index on external_id (partial — only rows that have one) so
      duplicate fetches upsert instead of doubling rows.
  - `threat_sync_runs`
    - No schema change; source_id column already distinguishes pipelines.

2. Security
  - No policy changes: existing anon SELECT policy still applies; new columns
    are written only by the service_role sync functions.

3. Notes
  - Migration is idempotent (IF NOT EXISTS / DO block for the index).
  - Existing 1,244 rows keep working: their external_id is null and the unique
    index only applies to rows where external_id is not null.
*/

ALTER TABLE threat_incidents ADD COLUMN IF NOT EXISTS external_id text;
ALTER TABLE threat_incidents ADD COLUMN IF NOT EXISTS source_id text DEFAULT 'threat-incidents';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE tablename = 'threat_incidents'
      AND indexname = 'idx_threat_incidents_external_id'
  ) THEN
    CREATE UNIQUE INDEX idx_threat_incidents_external_id
      ON threat_incidents (external_id)
      WHERE external_id IS NOT NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_threat_incidents_source_id ON threat_incidents (source_id);
