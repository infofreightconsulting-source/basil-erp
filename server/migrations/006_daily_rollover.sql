-- Days closed by the live system (not the generator) record only what the hospital actually tracks.
-- Insurance claims and outpatient wait are not tracked live yet, so they stay empty rather than invented.
ALTER TABLE daily_stats ALTER COLUMN claims_submitted DROP NOT NULL;
ALTER TABLE daily_stats ALTER COLUMN claims_rejected DROP NOT NULL;
ALTER TABLE daily_stats ALTER COLUMN avg_op_wait_min DROP NOT NULL;
ALTER TABLE daily_stats ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'generator';
CREATE INDEX IF NOT EXISTS bills_created_idx ON bills(created_at);
CREATE INDEX IF NOT EXISTS op_visit_dept_idx ON op_visits(department_id, visit_at);
