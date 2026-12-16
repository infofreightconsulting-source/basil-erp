-- Four modules: radiology, stores and purchasing, people (HR), and accounts.
-- Catalogues (scans, store items, vendors, chart of accounts) are fixed demo data; day-to-day records are
-- generated on start-up and by the live simulator, and every change goes through the event stream.

-- ---------- Radiology ----------
CREATE TABLE IF NOT EXISTS imaging_catalogue (
  code        text PRIMARY KEY,
  name        text NOT NULL,
  modality    text NOT NULL CHECK (modality IN ('X-ray','CT','MRI','Ultrasound','Mammography')),
  price       int  NOT NULL,
  tat_min     int  NOT NULL,          -- target time from order to signed report, routine
  urgent_tat_min int NOT NULL
);
INSERT INTO imaging_catalogue (code, name, modality, price, tat_min, urgent_tat_min) VALUES
 ('XR-CHEST','X-ray chest (PA view)','X-ray',450,240,60),
 ('XR-ABD','X-ray abdomen (erect)','X-ray',500,240,60),
 ('XR-KNEE','X-ray knee (AP and lateral)','X-ray',600,360,120),
 ('XR-SPINE','X-ray lumbar spine','X-ray',700,360,120),
 ('CT-BRAIN','CT brain (plain)','CT',2800,240,45),
 ('CT-CHEST','CT chest (HRCT)','CT',4500,360,90),
 ('CT-ABD','CT abdomen and pelvis (contrast)','CT',7500,480,120),
 ('CTPA','CT pulmonary angiogram','CT',8500,240,60),
 ('MRI-BRAIN','MRI brain','MRI',8500,720,180),
 ('MRI-SPINE','MRI lumbar spine','MRI',8000,720,240),
 ('MRI-KNEE','MRI knee','MRI',7500,1440,480),
 ('USG-ABD','Ultrasound abdomen','Ultrasound',1400,240,60),
 ('USG-PELV','Ultrasound pelvis','Ultrasound',1200,240,60),
 ('USG-DOPP','Venous Doppler, lower limb','Ultrasound',2500,360,90),
 ('MAMMO','Mammography (both breasts)','Mammography',2500,1440,720)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS imaging_orders (
  id            bigserial PRIMARY KEY,
  patient_id    int NOT NULL REFERENCES patients(id),
  admission_id  int REFERENCES admissions(id),
  code          text NOT NULL REFERENCES imaging_catalogue(code),
  priority      text NOT NULL CHECK (priority IN ('routine','urgent')),
  clinical_note text,
  status        text NOT NULL CHECK (status IN ('ordered','done','reported','cancelled')),
  ordered_by    int,                   -- users.id (0 = live simulator)
  ordering_doctor_id int,              -- staff.id, for routing a critical finding
  ordered_at    timestamptz NOT NULL DEFAULT now(),
  room          text,
  performed_at  timestamptz,
  performed_by  text,
  reported_at   timestamptz,
  reported_by   text,
  findings      text,
  impression    text,
  critical      boolean NOT NULL DEFAULT false,
  price         int NOT NULL,
  bill_id       bigint
);
CREATE INDEX IF NOT EXISTS imaging_status_idx ON imaging_orders(status, ordered_at);
CREATE INDEX IF NOT EXISTS imaging_patient_idx ON imaging_orders(patient_id, ordered_at);

-- ---------- Stores and purchasing (everything that is not a medicine) ----------
CREATE TABLE IF NOT EXISTS store_items (
  code          text PRIMARY KEY,
  name          text NOT NULL,
  category      text NOT NULL,
  unit          text NOT NULL,
  price         int  NOT NULL,          -- last purchase price, ₹ per unit
  stock         int  NOT NULL,
  reorder_level int  NOT NULL,
  daily_use     int  NOT NULL,          -- typical issues per day (seed for the generator)
  initial_stock int
);
INSERT INTO store_items (code, name, category, unit, price, stock, reorder_level, daily_use) VALUES
 ('GLV-EXAM','Examination gloves, nitrile (box of 100)','Consumables','box',420,70,120,28),
 ('GLV-SURG','Surgical gloves, sterile, size 7 (pair)','Surgical','pair',38,1800,900,140),
 ('SYR-5','Syringe 5 mL with needle','Consumables','piece',6,9200,4000,850),
 ('SYR-10','Syringe 10 mL with needle','Consumables','piece',8,6100,2500,520),
 ('IVC-20','IV cannula 20G','Consumables','piece',42,2300,1000,190),
 ('IVSET','IV infusion set','Consumables','piece',28,2600,1200,230),
 ('MASK-3P','Surgical mask, 3-ply (box of 50)','Consumables','box',160,140,60,12),
 ('N95','N95 respirator','Consumables','piece',65,900,500,60),
 ('GAUZE','Gauze swabs, sterile (pack of 10)','Surgical','pack',24,3400,1500,260),
 ('CATH-F16','Foley catheter 16 Fr','Surgical','piece',95,420,200,22),
 ('ET-75','Endotracheal tube 7.5','Surgical','piece',140,160,80,6),
 ('SUT-VIC','Absorbable suture, 2-0','Surgical','piece',310,380,180,18),
 ('ECG-EL','ECG electrodes (pack of 50)','Consumables','pack',210,40,60,9),
 ('UPAD','Underpads, disposable','Consumables','piece',18,4200,2000,310),
 ('LIN-BED','Bed sheet, white','Linen','piece',260,1900,900,40),
 ('LIN-GOWN','Patient gown','Linen','piece',220,1400,700,35),
 ('HK-DISIN','Surface disinfectant, 5 L','Housekeeping','can',1450,90,40,5),
 ('HK-HAND','Hand rub, 500 mL','Housekeeping','bottle',190,620,300,44),
 ('HK-BAG-Y','Biomedical waste bag, yellow','Housekeeping','piece',7,5200,2500,380),
 ('LAB-VAC','Vacutainer tube, EDTA','Lab consumables','piece',9,7400,3000,600),
 ('LAB-STRIP','Glucose test strips (pack of 50)','Lab consumables','pack',540,48,70,11),
 ('PAP-A4','Printer paper, A4 (ream)','Stationery','ream',290,240,100,14),
 ('PAP-LBL','Barcode labels (roll of 1000)','Stationery','roll',380,60,30,4)
ON CONFLICT (code) DO NOTHING;
UPDATE store_items SET initial_stock = stock WHERE initial_stock IS NULL;

CREATE TABLE IF NOT EXISTS vendors (
  id            serial PRIMARY KEY,
  name          text UNIQUE NOT NULL,
  category      text NOT NULL,
  city          text NOT NULL,
  lead_days     int NOT NULL,
  payment_days  int NOT NULL
);
INSERT INTO vendors (name, category, city, lead_days, payment_days) VALUES
 ('Deccan Surgicals Pvt Ltd','Consumables','Hyderabad',2,30),
 ('Sri Sai Medical Agencies','Surgical','Secunderabad',3,45),
 ('Golconda Healthcare Supplies','Consumables','Hyderabad',2,30),
 ('Charminar Linen Works','Linen','Hyderabad',5,30),
 ('Hitech Hygiene Solutions','Housekeeping','Hyderabad',3,30),
 ('Bharat Diagnostics Supplies','Lab consumables','Bengaluru',6,45),
 ('Kakatiya Stationers','Stationery','Hyderabad',2,15)
ON CONFLICT (name) DO NOTHING;
ALTER TABLE store_items ADD COLUMN IF NOT EXISTS vendor_id int REFERENCES vendors(id);
UPDATE store_items s SET vendor_id = v.id FROM vendors v WHERE s.vendor_id IS NULL AND v.category = s.category
   AND v.name = (SELECT name FROM vendors WHERE category = s.category ORDER BY id LIMIT 1);

CREATE TABLE IF NOT EXISTS store_movements (
  id         bigserial PRIMARY KEY,
  item_code  text NOT NULL REFERENCES store_items(code),
  change     int NOT NULL,
  balance    int NOT NULL,
  reason     text NOT NULL,
  reference  text,
  by_user    int,
  at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS store_mov_idx ON store_movements(item_code, at);

CREATE TABLE IF NOT EXISTS indents (
  id          bigserial PRIMARY KEY,
  ward_id     int REFERENCES wards(id),
  department_id int REFERENCES departments(id),
  requested_by text NOT NULL,
  status      text NOT NULL CHECK (status IN ('requested','issued','rejected')),
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  issued_at   timestamptz,
  issued_by   text
);
CREATE TABLE IF NOT EXISTS indent_lines (
  indent_id   bigint NOT NULL REFERENCES indents(id) ON DELETE CASCADE,
  item_code   text NOT NULL REFERENCES store_items(code),
  qty         int NOT NULL,
  issued_qty  int,
  PRIMARY KEY (indent_id, item_code)
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id          bigserial PRIMARY KEY,
  po_no       text UNIQUE NOT NULL,
  vendor_id   int NOT NULL REFERENCES vendors(id),
  status      text NOT NULL CHECK (status IN ('sent','received','cancelled')),
  total       int NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  text NOT NULL,
  expected_on date
);
CREATE TABLE IF NOT EXISTS po_lines (
  po_id       bigint NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  item_code   text NOT NULL REFERENCES store_items(code),
  qty         int NOT NULL,
  rate        int NOT NULL,
  PRIMARY KEY (po_id, item_code)
);
CREATE TABLE IF NOT EXISTS grns (
  id              bigserial PRIMARY KEY,
  grn_no          text UNIQUE NOT NULL,
  po_id           bigint NOT NULL REFERENCES purchase_orders(id),
  vendor_id       int NOT NULL REFERENCES vendors(id),
  vendor_invoice  text NOT NULL,
  amount          int NOT NULL,
  received_at     timestamptz NOT NULL DEFAULT now(),
  received_by     text NOT NULL,
  due_on          date NOT NULL,
  paid            int NOT NULL DEFAULT 0
);

-- ---------- People (HR) ----------
CREATE TABLE IF NOT EXISTS hr_profiles (
  staff_id      int PRIMARY KEY REFERENCES staff(id) ON DELETE CASCADE,
  ward_id       int REFERENCES wards(id),
  shift         text NOT NULL CHECK (shift IN ('morning','evening','night','general')),
  monthly_pay   int NOT NULL,
  cl_left       int NOT NULL,
  sl_left       int NOT NULL,
  el_left       int NOT NULL
);
CREATE TABLE IF NOT EXISTS attendance (
  staff_id   int NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  day        date NOT NULL,
  shift      text NOT NULL,
  status     text NOT NULL CHECK (status IN ('present','late','absent','leave','off')),
  in_at      timestamptz,
  PRIMARY KEY (staff_id, day)
);
CREATE INDEX IF NOT EXISTS attendance_day_idx ON attendance(day, status);
CREATE TABLE IF NOT EXISTS leave_requests (
  id          bigserial PRIMARY KEY,
  staff_id    int NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('casual','sick','earned')),
  from_day    date NOT NULL,
  to_day      date NOT NULL,
  days        int NOT NULL,
  reason      text NOT NULL,
  status      text NOT NULL CHECK (status IN ('pending','approved','rejected')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  decided_by  text,
  decided_at  timestamptz,
  decision_note text
);

-- ---------- Accounts ----------
CREATE TABLE IF NOT EXISTS accounts (
  code   text PRIMARY KEY,
  name   text NOT NULL,
  type   text NOT NULL CHECK (type IN ('asset','liability','income','expense','equity')),
  sort   int NOT NULL
);
INSERT INTO accounts (code, name, type, sort) VALUES
 ('1000','Bank — current account','asset',10),
 ('1010','Cash and UPI collections','asset',11),
 ('1100','Receivable — patients','asset',20),
 ('1110','Receivable — insurers and TPAs','asset',21),
 ('1200','Stores inventory','asset',30),
 ('1210','Pharmacy inventory','asset',31),
 ('2000','Payable — vendors','liability',50),
 ('2100','Salaries payable','liability',51),
 ('3000','Capital and reserves','equity',60),
 ('4000','Income — outpatient','income',70),
 ('4010','Income — inpatient','income',71),
 ('4020','Income — laboratory','income',72),
 ('4030','Income — radiology','income',73),
 ('4040','Income — pharmacy','income',74),
 ('4050','Income — emergency and procedures','income',75),
 ('5000','Salaries and wages','expense',80),
 ('5010','Stores consumed','expense',81),
 ('5020','Utilities','expense',82),
 ('5030','Repairs and maintenance','expense',83)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS journals (
  id         bigserial PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  kind       text NOT NULL,          -- bill, payment, grn, vendor_payment, issue, salary, expense, opening, daily
  reference  text,
  narration  text NOT NULL,
  source_id  text,                    -- e.g. bill:123 — each source is posted once
  posted_by  text NOT NULL DEFAULT 'auto'
);
CREATE UNIQUE INDEX IF NOT EXISTS journals_source_uq ON journals(source_id) WHERE source_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS journals_at_idx ON journals(at);
CREATE TABLE IF NOT EXISTS journal_lines (
  journal_id   bigint NOT NULL REFERENCES journals(id) ON DELETE CASCADE,
  account_code text NOT NULL REFERENCES accounts(code),
  debit        bigint NOT NULL DEFAULT 0,
  credit       bigint NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS jl_account_idx ON journal_lines(account_code);
CREATE TABLE IF NOT EXISTS vendor_payments (
  id          bigserial PRIMARY KEY,
  vendor_id   int NOT NULL REFERENCES vendors(id),
  grn_id      bigint REFERENCES grns(id),
  amount      int NOT NULL,
  mode        text NOT NULL CHECK (mode IN ('neft','rtgs','cheque')),
  reference   text NOT NULL,
  paid_at     timestamptz NOT NULL DEFAULT now(),
  paid_by     text NOT NULL
);

-- ---------- Roles ----------
INSERT INTO roles (code, name, modules) VALUES
 ('radiologist','Radiologist','{home,alerts,radiology,patients}'),
 ('stores','Stores and Purchase','{home,alerts,stores}'),
 ('hr','Human Resources','{home,alerts,hr}'),
 ('accounts','Accounts','{home,alerts,accounts}')
ON CONFLICT (code) DO NOTHING;
UPDATE roles SET modules = modules || ARRAY['radiology','stores','hr','accounts'] WHERE code='admin' AND NOT ('radiology' = ANY(modules));
UPDATE roles SET modules = modules || ARRAY['accounts'] WHERE code='cfo' AND NOT ('accounts' = ANY(modules));
UPDATE roles SET modules = modules || ARRAY['stores','hr'] WHERE code='coo' AND NOT ('stores' = ANY(modules));
