-- Basil — foundation schema (demo build)
-- One database per hospital. No data is shared across hospitals.

CREATE TABLE IF NOT EXISTS hospital (
  id            int PRIMARY KEY DEFAULT 1,
  name          text NOT NULL,
  city          text NOT NULL,
  tagline       text,
  beds_total    int NOT NULL,
  CHECK (id = 1)
);

CREATE TABLE IF NOT EXISTS buildings (
  id      serial PRIMARY KEY,
  code    text UNIQUE NOT NULL,
  name    text NOT NULL,
  floors  int NOT NULL
);

CREATE TABLE IF NOT EXISTS departments (
  id           serial PRIMARY KEY,
  code         text UNIQUE NOT NULL,
  name         text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('clinical','diagnostic','support','admin')),
  building_id  int REFERENCES buildings(id),
  has_opd      boolean NOT NULL DEFAULT false,
  opd_fee      int NOT NULL DEFAULT 0,
  daily_opd    int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS wards (
  id             serial PRIMARY KEY,
  code           text UNIQUE NOT NULL,
  name           text NOT NULL,
  kind           text NOT NULL CHECK (kind IN ('general','private','icu','nicu','picu','hdu','er','daycare')),
  building_id    int NOT NULL REFERENCES buildings(id),
  floor          int NOT NULL,
  department_id  int REFERENCES departments(id),
  bed_rate       int NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  code     text PRIMARY KEY,
  name     text NOT NULL,
  modules  text[] NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS staff (
  id             serial PRIMARY KEY,
  emp_code       text UNIQUE NOT NULL,
  name           text NOT NULL,
  gender         text NOT NULL,
  role_code      text NOT NULL REFERENCES roles(code),
  designation    text NOT NULL,
  department_id  int REFERENCES departments(id),
  phone          text,
  active         boolean NOT NULL DEFAULT true,
  joined_on      date NOT NULL
);
CREATE INDEX IF NOT EXISTS staff_dept_idx ON staff(department_id);
CREATE INDEX IF NOT EXISTS staff_role_idx ON staff(role_code);

CREATE TABLE IF NOT EXISTS users (
  id             serial PRIMARY KEY,
  staff_id       int REFERENCES staff(id),
  username       text UNIQUE NOT NULL,
  password_hash  text NOT NULL,
  role_code      text NOT NULL REFERENCES roles(code),
  display_name   text NOT NULL,
  title          text NOT NULL,
  active         boolean NOT NULL DEFAULT true,
  last_login     timestamptz
);

CREATE TABLE IF NOT EXISTS patients (
  id              serial PRIMARY KEY,
  uhid            text UNIQUE NOT NULL,
  abha            text,
  name            text NOT NULL,
  gender          text NOT NULL,
  dob             date NOT NULL,
  phone           text NOT NULL,
  city            text NOT NULL,
  blood_group     text,
  payer           text NOT NULL DEFAULT 'cash',
  insurer         text,
  language        text NOT NULL DEFAULT 'Telugu',
  synthetic       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS patients_name_idx ON patients (lower(name));
CREATE INDEX IF NOT EXISTS patients_phone_idx ON patients (phone);

CREATE TABLE IF NOT EXISTS beds (
  id            serial PRIMARY KEY,
  code          text UNIQUE NOT NULL,
  ward_id       int NOT NULL REFERENCES wards(id),
  status        text NOT NULL CHECK (status IN ('occupied','vacant','cleaning','blocked')),
  status_since  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS beds_ward_idx ON beds(ward_id);

CREATE TABLE IF NOT EXISTS admissions (
  id              serial PRIMARY KEY,
  ip_no           text UNIQUE NOT NULL,
  patient_id      int NOT NULL REFERENCES patients(id),
  department_id   int NOT NULL REFERENCES departments(id),
  doctor_id       int NOT NULL REFERENCES staff(id),
  bed_id          int REFERENCES beds(id),
  admitted_at     timestamptz NOT NULL,
  discharged_at   timestamptz,
  status          text NOT NULL CHECK (status IN ('admitted','discharged')),
  payer           text NOT NULL,
  diagnosis       text NOT NULL,
  expected_los    int NOT NULL DEFAULT 4
);
CREATE INDEX IF NOT EXISTS adm_status_idx ON admissions(status);
CREATE INDEX IF NOT EXISTS adm_patient_idx ON admissions(patient_id);
CREATE UNIQUE INDEX IF NOT EXISTS adm_active_bed_idx ON admissions(bed_id) WHERE status = 'admitted';

CREATE TABLE IF NOT EXISTS op_visits (
  id             serial PRIMARY KEY,
  patient_id     int NOT NULL REFERENCES patients(id),
  department_id  int NOT NULL REFERENCES departments(id),
  doctor_id      int NOT NULL REFERENCES staff(id),
  visit_at       timestamptz NOT NULL,
  token_no       int NOT NULL,
  status         text NOT NULL CHECK (status IN ('waiting','in_consult','done','no_show')),
  fee            int NOT NULL
);
CREATE INDEX IF NOT EXISTS op_visit_at_idx ON op_visits(visit_at);
CREATE INDEX IF NOT EXISTS op_patient_idx ON op_visits(patient_id);

CREATE TABLE IF NOT EXISTS er_visits (
  id           serial PRIMARY KEY,
  patient_id   int NOT NULL REFERENCES patients(id),
  triage       text NOT NULL CHECK (triage IN ('red','yellow','green')),
  complaint    text NOT NULL,
  arrived_at   timestamptz NOT NULL,
  seen_at      timestamptz,
  status       text NOT NULL CHECK (status IN ('waiting','treating','admitted','discharged')),
  mlc          boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS er_arrived_idx ON er_visits(arrived_at);

CREATE TABLE IF NOT EXISTS ot_rooms (
  id           serial PRIMARY KEY,
  name         text NOT NULL,
  building_id  int NOT NULL REFERENCES buildings(id)
);

CREATE TABLE IF NOT EXISTS ot_cases (
  id            serial PRIMARY KEY,
  ot_room_id    int NOT NULL REFERENCES ot_rooms(id),
  patient_id    int NOT NULL REFERENCES patients(id),
  surgeon_id    int NOT NULL REFERENCES staff(id),
  procedure     text NOT NULL,
  scheduled_at  timestamptz NOT NULL,
  started_at    timestamptz,
  ended_at      timestamptz,
  status        text NOT NULL CHECK (status IN ('scheduled','in_progress','done','delayed','cancelled'))
);
CREATE INDEX IF NOT EXISTS ot_sched_idx ON ot_cases(scheduled_at);

CREATE TABLE IF NOT EXISTS lab_results (
  id             bigserial PRIMARY KEY,
  patient_id     int NOT NULL REFERENCES patients(id),
  admission_id   int REFERENCES admissions(id),
  test_code      text NOT NULL,
  test_name      text NOT NULL,
  value          numeric NOT NULL,
  unit           text NOT NULL,
  ref_low        numeric,
  ref_high       numeric,
  flag           text NOT NULL CHECK (flag IN ('normal','low','high','critical')),
  resulted_at    timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS lab_patient_idx ON lab_results(patient_id, test_code, resulted_at);

CREATE TABLE IF NOT EXISTS vitals (
  id            bigserial PRIMARY KEY,
  patient_id    int NOT NULL REFERENCES patients(id),
  admission_id  int REFERENCES admissions(id),
  hr            int, sbp int, dbp int, spo2 int, rr int,
  temp          numeric(4,1),
  consciousness text NOT NULL DEFAULT 'A',
  news2         int,
  recorded_at   timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS vitals_patient_idx ON vitals(patient_id, recorded_at);

CREATE TABLE IF NOT EXISTS bills (
  id            bigserial PRIMARY KEY,
  bill_no       text UNIQUE NOT NULL,
  patient_id    int NOT NULL REFERENCES patients(id),
  admission_id  int REFERENCES admissions(id),
  category      text NOT NULL CHECK (category IN ('op','ip','pharmacy','lab','radiology','er','procedure')),
  department_id int REFERENCES departments(id),
  amount        int NOT NULL,
  paid          int NOT NULL DEFAULT 0,
  payer         text NOT NULL,
  created_at    timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS bills_created_idx ON bills(created_at);

CREATE TABLE IF NOT EXISTS daily_stats (
  day                date PRIMARY KEY,
  op_visits          int NOT NULL,
  er_visits          int NOT NULL,
  admissions         int NOT NULL,
  discharges         int NOT NULL,
  surgeries          int NOT NULL,
  occupancy_pct      numeric(5,1) NOT NULL,
  revenue            bigint NOT NULL,
  collections        bigint NOT NULL,
  claims_submitted   int NOT NULL,
  claims_rejected    int NOT NULL,
  avg_op_wait_min    int NOT NULL,
  ot_delays          int NOT NULL
);

CREATE TABLE IF NOT EXISTS dept_daily (
  day            date NOT NULL,
  department_id  int NOT NULL REFERENCES departments(id),
  op_visits      int NOT NULL,
  revenue        bigint NOT NULL,
  PRIMARY KEY (day, department_id)
);

CREATE TABLE IF NOT EXISTS access_zones (
  id           serial PRIMARY KEY,
  code         text UNIQUE NOT NULL,
  name         text NOT NULL,
  building_id  int REFERENCES buildings(id),
  level        text NOT NULL CHECK (level IN ('general','restricted','critical')),
  roles        text[] NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS door_events (
  id          bigserial PRIMARY KEY,
  zone_id     int NOT NULL REFERENCES access_zones(id),
  staff_id    int REFERENCES staff(id),
  result      text NOT NULL CHECK (result IN ('granted','denied','forced','held_open')),
  reason      text,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS door_at_idx ON door_events(at);

-- The event stream: every action in the hospital is written here once.
CREATE TABLE IF NOT EXISTS events (
  id           bigserial PRIMARY KEY,
  type         text NOT NULL,
  module       text NOT NULL,
  summary      text NOT NULL,
  entity       text,
  entity_id    bigint,
  patient_id   int,
  building_id  int,
  payload      jsonb NOT NULL DEFAULT '{}',
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_created_idx ON events(created_at);

CREATE TABLE IF NOT EXISTS alerts (
  id              bigserial PRIMARY KEY,
  rule            text NOT NULL,
  severity        text NOT NULL CHECK (severity IN ('critical','high','medium','info')),
  category        text NOT NULL CHECK (category IN ('clinical','revenue','operations','security')),
  title           text NOT NULL,
  explanation     text NOT NULL,
  evidence        jsonb NOT NULL DEFAULT '[]',
  patient_id      int REFERENCES patients(id),
  route_role      text NOT NULL,
  route_staff_id  int REFERENCES staff(id),
  escalate_role   text,
  escalate_at     timestamptz,
  escalated       boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','resolved','dismissed')),
  outcome_note    text,
  dedupe_key      text,
  source_event_id bigint,
  created_at      timestamptz NOT NULL DEFAULT now(),
  acted_at        timestamptz,
  acted_by        text
);
CREATE INDEX IF NOT EXISTS alerts_status_idx ON alerts(status, created_at);
CREATE INDEX IF NOT EXISTS alerts_dedupe_idx ON alerts(dedupe_key, created_at);

CREATE TABLE IF NOT EXISTS audit_log (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  user_id     int,
  username    text,
  role_code   text,
  action      text NOT NULL,
  entity      text,
  entity_id   text,
  detail      jsonb NOT NULL DEFAULT '{}',
  ip          text
);
CREATE INDEX IF NOT EXISTS audit_at_idx ON audit_log(at);

CREATE TABLE IF NOT EXISTS app_meta (
  key    text PRIMARY KEY,
  value  text NOT NULL
);
