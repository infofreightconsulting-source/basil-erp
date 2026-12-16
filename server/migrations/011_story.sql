-- The doctor's working diagnosis for an outpatient visit, so tests and the AI read the same context
-- they would for an admitted patient.
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS diagnosis text;

-- Demo only: one played-out patient story (booking to monitoring) at a time, for the "Patient journey, live" screen.
CREATE TABLE IF NOT EXISTS demo_stories (
  id           serial PRIMARY KEY,
  visit_id     int NOT NULL REFERENCES op_visits(id) ON DELETE CASCADE,
  patient_id   int NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  started_at   timestamptz NOT NULL DEFAULT now(),
  alert_id     int,
  recall_at    timestamptz,
  admission_id int,
  ended_at     timestamptz
);
