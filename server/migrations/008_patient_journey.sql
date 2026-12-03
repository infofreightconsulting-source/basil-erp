-- The patient journey worked by staff: registration, admission, test orders, notes, discharge planning,
-- itemised final bill and payments. Simulated activity keeps using the older shortcuts; journeys run
-- by staff are marked source='desk' so the simulator never touches them.

ALTER TABLE patients ADD COLUMN IF NOT EXISTS registered_by int;
ALTER TABLE admissions ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'simulator';
ALTER TABLE admissions ADD COLUMN IF NOT EXISTS discharge_ordered_at timestamptz;
ALTER TABLE admissions ADD COLUMN IF NOT EXISTS discharge_ordered_by int;
ALTER TABLE admissions ADD COLUMN IF NOT EXISTS final_bill_id bigint;
ALTER TABLE op_visits ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'simulator';
ALTER TABLE bills ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'final';
ALTER TABLE bills ADD COLUMN IF NOT EXISTS created_by int;

-- Tests that can be ordered, with the price charged.
CREATE TABLE IF NOT EXISTS test_catalogue (
  code   text PRIMARY KEY,
  name   text NOT NULL,
  price  int NOT NULL,
  tat_min int NOT NULL
);
INSERT INTO test_catalogue (code, name, price, tat_min) VALUES
  ('HB', 'Haemoglobin', 250, 30), ('WBC', 'WBC count', 250, 30), ('PLT', 'Platelet count', 250, 30),
  ('CREAT', 'Serum creatinine', 350, 45), ('NA', 'Sodium', 300, 45), ('K', 'Potassium', 300, 45),
  ('GLU', 'Blood glucose (random)', 150, 20), ('TROP', 'hs-Troponin I', 1800, 60), ('LACT', 'Lactate', 900, 30), ('INR', 'INR', 450, 45)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS lab_orders (
  id             bigserial PRIMARY KEY,
  patient_id     int NOT NULL REFERENCES patients(id),
  admission_id   int REFERENCES admissions(id),
  test_code      text NOT NULL REFERENCES test_catalogue(code),
  priority       text NOT NULL CHECK (priority IN ('routine','urgent')),
  status         text NOT NULL CHECK (status IN ('ordered','collected','resulted','cancelled')),
  ordered_by     int NOT NULL,
  ordered_at     timestamptz NOT NULL DEFAULT now(),
  collected_at   timestamptz,
  resulted_at    timestamptz,
  result_id      bigint,
  price          int NOT NULL
);
CREATE INDEX IF NOT EXISTS lab_orders_patient_idx ON lab_orders(patient_id, ordered_at);
CREATE INDEX IF NOT EXISTS lab_orders_open_idx ON lab_orders(status) WHERE status IN ('ordered','collected');

CREATE TABLE IF NOT EXISTS clinical_notes (
  id            bigserial PRIMARY KEY,
  patient_id    int NOT NULL REFERENCES patients(id),
  admission_id  int REFERENCES admissions(id),
  kind          text NOT NULL CHECK (kind IN ('progress','discharge_summary')),
  author_id     int NOT NULL,
  author_name   text NOT NULL,
  body          jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notes_patient_idx ON clinical_notes(patient_id, created_at);

CREATE TABLE IF NOT EXISTS bill_items (
  id        bigserial PRIMARY KEY,
  bill_id   bigint NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  kind      text NOT NULL,
  label     text NOT NULL,
  qty       numeric NOT NULL,
  rate      int NOT NULL,
  amount    int NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id           bigserial PRIMARY KEY,
  bill_id      bigint NOT NULL REFERENCES bills(id),
  amount       int NOT NULL CHECK (amount > 0),
  mode         text NOT NULL CHECK (mode IN ('cash','card','upi','insurer','scheme','corporate')),
  reference    text,
  received_by  int NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now()
);

-- Front office does registration, admission and billing; doctors order tests and plan discharges; nurses record vitals.
UPDATE roles SET modules = array_append(modules, 'desk') WHERE code IN ('reception','admin') AND NOT ('desk' = ANY(modules));
UPDATE roles SET modules = array_append(modules, 'orders') WHERE code IN ('doctor') AND NOT ('orders' = ANY(modules));
UPDATE roles SET modules = array_append(modules, 'vitals') WHERE code IN ('doctor','nurse') AND NOT ('vitals' = ANY(modules));
