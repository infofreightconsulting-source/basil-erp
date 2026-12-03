-- Keep each step of an alert's life separately, so acknowledgement is never mistaken for resolution.
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS ack_at timestamptz;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS ack_by text;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS closed_at timestamptz;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS closed_by text;
UPDATE alerts SET ack_at = acted_at, ack_by = acted_by WHERE status = 'acknowledged' AND ack_at IS NULL;
UPDATE alerts SET closed_at = acted_at, closed_by = acted_by WHERE status IN ('resolved','dismissed') AND closed_at IS NULL;
CREATE INDEX IF NOT EXISTS alerts_patient_idx ON alerts(patient_id);
