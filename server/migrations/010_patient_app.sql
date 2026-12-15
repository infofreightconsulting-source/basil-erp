-- The patient's side of Basil: a phone app where a patient (or a family member) signs in with an OTP,
-- books a token, waits at home with a live queue, and receives prescriptions, reports, bills and
-- in-patient updates. Every step is an event on the same stream the hospital's staff screens use.

CREATE TABLE IF NOT EXISTS patient_accounts (
  id              serial PRIMARY KEY,
  phone           text UNIQUE NOT NULL,
  name            text NOT NULL,
  travel_minutes  int NOT NULL DEFAULT 30 CHECK (travel_minutes BETWEEN 5 AND 240),
  language        text NOT NULL DEFAULT 'English',
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- People an account books for: the account holder and family. Each is a full patient record with a UHID.
CREATE TABLE IF NOT EXISTS account_members (
  account_id  int NOT NULL REFERENCES patient_accounts(id) ON DELETE CASCADE,
  patient_id  int NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  relation    text NOT NULL DEFAULT 'Self',
  added_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, patient_id)
);

CREATE TABLE IF NOT EXISTS patient_otps (
  phone       text PRIMARY KEY,
  code        text NOT NULL,
  expires_at  timestamptz NOT NULL,
  attempts    int NOT NULL DEFAULT 0
);

-- What the patient receives on WhatsApp / SMS. Simulated in the demo: the app's inbox shows each message.
CREATE TABLE IF NOT EXISTS patient_inbox (
  id           bigserial PRIMARY KEY,
  account_id   int NOT NULL REFERENCES patient_accounts(id) ON DELETE CASCADE,
  kind         text NOT NULL,
  title        text NOT NULL,
  body         text NOT NULL DEFAULT '',
  link         text,
  channel      text NOT NULL DEFAULT 'whatsapp',
  source_event_id bigint,
  dedupe_key   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  read_at      timestamptz
);
CREATE INDEX IF NOT EXISTS patient_inbox_acct_idx ON patient_inbox(account_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS patient_inbox_dedupe_idx ON patient_inbox(account_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

-- Outpatient visits booked from the app carry the session, the booking and each step's time.
ALTER TABLE op_visits DROP CONSTRAINT IF EXISTS op_visits_status_check;
ALTER TABLE op_visits ADD CONSTRAINT op_visits_status_check CHECK (status IN ('booked','waiting','in_consult','done','no_show','cancelled'));
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS account_id    int REFERENCES patient_accounts(id) ON DELETE SET NULL;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS visit_date    date;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS session       text;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS visit_type    text NOT NULL DEFAULT 'new';
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS booking_ref   text;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS bill_id       bigint;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS booked_at     timestamptz;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS on_the_way_at timestamptz;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS checked_in_at timestamptz;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS called_at     timestamptz;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS done_at       timestamptz;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS leave_alert_at timestamptz;
CREATE INDEX IF NOT EXISTS op_visits_session_idx ON op_visits(doctor_id, visit_date, session) WHERE source = 'app';
CREATE INDEX IF NOT EXISTS op_visits_account_idx ON op_visits(account_id) WHERE account_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS visit_feedback (
  id           serial PRIMARY KEY,
  op_visit_id  int UNIQUE NOT NULL REFERENCES op_visits(id) ON DELETE CASCADE,
  account_id   int REFERENCES patient_accounts(id) ON DELETE SET NULL,
  rating       int NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment      text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Doctors run their own clinic queue; every role can open the live journey view.
UPDATE roles SET modules = array_append(modules, 'clinic') WHERE code = 'doctor' AND NOT ('clinic' = ANY(modules));
UPDATE roles SET modules = array_append(modules, 'journey')
 WHERE code IN ('admin','ceo','cfo','coo','md','cio','doctor','nurse','reception','security','pharmacist') AND NOT ('journey' = ANY(modules));
