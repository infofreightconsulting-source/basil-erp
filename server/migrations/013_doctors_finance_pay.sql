-- Leadership views: doctors (CEO, COO, MD) and finance (CFO), with hospital running costs, equipment and pay review.

-- Running costs that do not come from another module (utilities, food, contracts), by month and category.
CREATE TABLE IF NOT EXISTS hospital_costs (
  month     date NOT NULL,            -- first day of the month
  category  text NOT NULL,
  amount    bigint NOT NULL,
  detail    text,
  PRIMARY KEY (month, category)
);

-- Major equipment: what it cost, how it depreciates and what its maintenance contract costs.
CREATE TABLE IF NOT EXISTS equipment_assets (
  code          text PRIMARY KEY,
  name          text NOT NULL,
  department    text NOT NULL,
  modality      text,                 -- links scanners to radiology work (CT, MRI, X-ray, Ultrasound, Mammography)
  units         int NOT NULL DEFAULT 1,
  purchased_on  date NOT NULL,
  cost          bigint NOT NULL,      -- per unit, ₹
  life_years    int NOT NULL,
  amc_per_year  bigint NOT NULL       -- per unit, ₹
);
INSERT INTO equipment_assets (code, name, department, modality, units, purchased_on, cost, life_years, amc_per_year) VALUES
 ('MRI-15T','MRI scanner, 1.5 Tesla','Radiology','MRI',1,'2021-08-01',95000000,10,6500000),
 ('CT-128','CT scanner, 128-slice','Radiology','CT',1,'2022-03-01',62000000,10,4200000),
 ('XR-DR','Digital X-ray system','Radiology','X-ray',2,'2020-11-01',4800000,8,350000),
 ('USG-HE','Ultrasound machine, high-end','Radiology','Ultrasound',3,'2023-01-15',3200000,7,180000),
 ('MAMMO','Digital mammography unit','Radiology','Mammography',1,'2022-07-01',18000000,10,1100000),
 ('CATH','Cardiac catheterisation lab','Cardiology',NULL,1,'2021-05-01',85000000,10,5200000),
 ('ECHO','Echocardiography machine','Cardiology',NULL,2,'2023-06-01',4500000,7,260000),
 ('VENT','ICU ventilator','Critical care',NULL,48,'2022-01-01',1450000,8,95000),
 ('MON','Multi-parameter patient monitor','Critical care',NULL,160,'2021-09-01',320000,7,18000),
 ('DIAL','Dialysis machine','Nephrology',NULL,18,'2022-10-01',1100000,8,70000),
 ('OT-TBL','Operating table and lights','Operation theatres',NULL,12,'2020-06-01',2600000,12,90000),
 ('ANAES','Anaesthesia workstation','Operation theatres',NULL,12,'2021-02-01',2400000,10,140000),
 ('LAB-AUTO','Clinical chemistry analyser','Laboratory',NULL,2,'2022-04-01',9500000,8,800000),
 ('LAB-HEM','Haematology analyser','Laboratory',NULL,3,'2022-04-01',2800000,8,240000),
 ('DG-1500','Diesel generator, 1500 kVA','Facilities',NULL,2,'2019-12-01',16000000,15,450000),
 ('O2-PSA','Oxygen generation plant (PSA)','Facilities',NULL,1,'2021-06-01',12000000,15,600000)
ON CONFLICT (code) DO NOTHING;

-- Pay review: increments and bonuses approved for each employee, with the performance score behind them.
CREATE TABLE IF NOT EXISTS salary_changes (
  id            bigserial PRIMARY KEY,
  staff_id      int NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('increment','bonus')),
  old_pay       int NOT NULL,
  new_pay       int NOT NULL,
  amount        int NOT NULL,           -- monthly increase for an increment; the payout for a bonus
  percent       numeric(5,2),
  score         int,
  band          text,
  experience    int,
  reason        text NOT NULL,
  approved_by   text NOT NULL,
  approved_at   timestamptz NOT NULL DEFAULT now(),
  cycle         text NOT NULL
);
CREATE INDEX IF NOT EXISTS salary_changes_staff_idx ON salary_changes(staff_id, approved_at);

UPDATE roles SET modules = modules || ARRAY['doctors'] WHERE code IN ('ceo','coo','md','admin') AND NOT ('doctors' = ANY(modules));
UPDATE roles SET modules = modules || ARRAY['finance'] WHERE code IN ('cfo','ceo','admin') AND NOT ('finance' = ANY(modules));
UPDATE roles SET modules = modules || ARRAY['pay'] WHERE code IN ('cfo','hr','admin') AND NOT ('pay' = ANY(modules));
