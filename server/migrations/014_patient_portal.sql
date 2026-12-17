-- Patient portal: running late, reschedule, reason for visit, per-patient messages and inpatient consult requests.
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS late_minutes int;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS late_at timestamptz;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS rescheduled_to bigint;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS rescheduled_from bigint;
ALTER TABLE patient_inbox ADD COLUMN IF NOT EXISTS patient_id int;

-- A family asks for another specialist to see someone who is already admitted. The care team decides.
CREATE TABLE IF NOT EXISTS consult_requests (
  id             bigserial PRIMARY KEY,
  account_id     int NOT NULL REFERENCES patient_accounts(id) ON DELETE CASCADE,
  patient_id     int NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  admission_id   int NOT NULL REFERENCES admissions(id) ON DELETE CASCADE,
  department_id  int NOT NULL REFERENCES departments(id),
  note           text,
  status         text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','accepted','declined')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  decided_by     text,
  decided_at     timestamptz,
  decision_note  text
);
CREATE INDEX IF NOT EXISTS consult_requests_adm_idx ON consult_requests(admission_id, created_at);
