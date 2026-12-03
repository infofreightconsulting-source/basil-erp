-- Medicines: a formulary with stock, prescriptions by the treating doctor, dispensing by pharmacy,
-- and every stock change recorded. Dispensed medicines are billed on the patient's final bill.
CREATE TABLE IF NOT EXISTS drugs (
  code           text PRIMARY KEY,
  name           text NOT NULL,
  strength       text NOT NULL,
  form           text NOT NULL,
  route          text NOT NULL,
  unit           text NOT NULL,
  price          int  NOT NULL,
  stock          int  NOT NULL,
  reorder_level  int  NOT NULL,
  flags          text[] NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS medication_orders (
  id               bigserial PRIMARY KEY,
  patient_id       int NOT NULL REFERENCES patients(id),
  admission_id     int REFERENCES admissions(id),
  drug_code        text NOT NULL REFERENCES drugs(code),
  dose             text NOT NULL,
  route            text NOT NULL,
  frequency        text NOT NULL,
  days             int NOT NULL,
  quantity         int NOT NULL,
  instructions     text,
  status           text NOT NULL CHECK (status IN ('pending','dispensed','stopped')),
  warnings         jsonb NOT NULL DEFAULT '[]',
  override_reason  text,
  ordered_by       int NOT NULL,
  ordered_at       timestamptz NOT NULL DEFAULT now(),
  dispensed_by     int,
  dispensed_at     timestamptz,
  dispensed_qty    int,
  unit_price       int,
  stopped_by       int,
  stopped_at       timestamptz
);
CREATE INDEX IF NOT EXISTS medorders_patient_idx ON medication_orders(patient_id, ordered_at);
CREATE INDEX IF NOT EXISTS medorders_pending_idx ON medication_orders(status) WHERE status='pending';

CREATE TABLE IF NOT EXISTS stock_movements (
  id         bigserial PRIMARY KEY,
  drug_code  text NOT NULL REFERENCES drugs(code),
  change     int NOT NULL,
  balance    int NOT NULL,
  reason     text NOT NULL,
  reference  text,
  by_user    int,
  at         timestamptz NOT NULL DEFAULT now()
);

INSERT INTO drugs (code, name, strength, form, route, unit, price, stock, reorder_level, flags) VALUES
 ('ASP75','Aspirin','75 mg','Tablet','Oral','tablet',2,4200,800,'{antiplatelet}'),
 ('CLOP75','Clopidogrel','75 mg','Tablet','Oral','tablet',9,2600,600,'{antiplatelet}'),
 ('ATOR40','Atorvastatin','40 mg','Tablet','Oral','tablet',12,3100,600,'{}'),
 ('MET25','Metoprolol','25 mg','Tablet','Oral','tablet',6,2400,500,'{}'),
 ('RAM5','Ramipril','5 mg','Capsule','Oral','capsule',8,1800,400,'{raises_k,kidney_caution}'),
 ('TEL40','Telmisartan','40 mg','Tablet','Oral','tablet',10,2200,500,'{raises_k,kidney_caution}'),
 ('SPIR25','Spironolactone','25 mg','Tablet','Oral','tablet',7,1500,300,'{raises_k}'),
 ('FUR40','Furosemide','40 mg','Tablet','Oral','tablet',4,2600,500,'{lowers_k}'),
 ('FURIV','Furosemide injection','20 mg/2 mL','Injection','IV','ampoule',18,900,200,'{lowers_k}'),
 ('KCL','Potassium chloride','600 mg','Tablet','Oral','tablet',5,1400,300,'{raises_k}'),
 ('ENOX40','Enoxaparin','40 mg','Injection','SC','syringe',420,131,120,'{anticoagulant}'),
 ('HEP5K','Heparin','5,000 IU/mL','Injection','IV','vial',160,260,100,'{anticoagulant}'),
 ('WARF5','Warfarin','5 mg','Tablet','Oral','tablet',4,900,200,'{anticoagulant}'),
 ('PCM650','Paracetamol','650 mg','Tablet','Oral','tablet',2,9800,1500,'{}'),
 ('PCMIV','Paracetamol infusion','1 g/100 mL','Infusion','IV','bottle',190,600,150,'{}'),
 ('DICLO50','Diclofenac','50 mg','Tablet','Oral','tablet',3,3200,500,'{nephrotoxic,bleeding_risk}'),
 ('IBU400','Ibuprofen','400 mg','Tablet','Oral','tablet',3,3600,500,'{nephrotoxic,bleeding_risk}'),
 ('TRAM50','Tramadol','50 mg','Capsule','Oral','capsule',6,1200,300,'{}'),
 ('PANIV','Pantoprazole injection','40 mg','Injection','IV','vial',65,1400,300,'{}'),
 ('PAN40','Pantoprazole','40 mg','Tablet','Oral','tablet',6,5200,800,'{}'),
 ('ONDIV','Ondansetron injection','4 mg/2 mL','Injection','IV','ampoule',22,1600,300,'{}'),
 ('CTX1G','Ceftriaxone','1 g','Injection','IV','vial',85,1100,250,'{}'),
 ('PIPTZ','Piperacillin-tazobactam','4.5 g','Injection','IV','vial',540,240,100,'{}'),
 ('MERO1G','Meropenem','1 g','Injection','IV','vial',1450,140,60,'{}'),
 ('VANC1G','Vancomycin','1 g','Injection','IV','vial',620,64,60,'{nephrotoxic}'),
 ('GENT80','Gentamicin','80 mg/2 mL','Injection','IV','ampoule',14,700,150,'{nephrotoxic}'),
 ('AMOX500','Amoxicillin-clavulanate','625 mg','Tablet','Oral','tablet',22,2100,400,'{}'),
 ('AZI500','Azithromycin','500 mg','Tablet','Oral','tablet',24,1300,250,'{}'),
 ('INSR','Insulin regular','100 IU/mL','Injection','SC','vial',180,210,80,'{lowers_glucose}'),
 ('INSG','Insulin glargine','100 IU/mL','Pen','SC','pen',780,95,40,'{lowers_glucose}'),
 ('GLIM2','Glimepiride','2 mg','Tablet','Oral','tablet',5,2400,400,'{lowers_glucose,kidney_caution}'),
 ('MFN500','Metformin','500 mg','Tablet','Oral','tablet',3,6400,1000,'{kidney_caution}'),
 ('NS500','Sodium chloride 0.9%','500 mL','Infusion','IV','bottle',38,1800,400,'{}'),
 ('RL500','Ringer lactate','500 mL','Infusion','IV','bottle',42,1500,400,'{}'),
 ('D5','Dextrose 5%','500 mL','Infusion','IV','bottle',36,1100,300,'{}'),
 ('SALB','Salbutamol nebulisation','2.5 mg/2.5 mL','Respule','Inhaled','respule',14,1600,300,'{}'),
 ('HYD100','Hydrocortisone','100 mg','Injection','IV','vial',48,500,120,'{}'),
 ('LEV500','Levetiracetam','500 mg','Tablet','Oral','tablet',14,1700,300,'{}'),
 ('NTG','Nitroglycerin','0.5 mg','Tablet','Sublingual','tablet',4,640,200,'{}'),
 ('CALG','Calcium gluconate 10%','10 mL','Injection','IV','ampoule',28,260,120,'{lowers_k}'),
 ('SODBI','Sodium polystyrene sulfonate','15 g','Sachet','Oral','sachet',95,140,80,'{lowers_k}')
ON CONFLICT (code) DO NOTHING;


-- Stock goes back to these levels when the demo is reset.
ALTER TABLE drugs ADD COLUMN IF NOT EXISTS initial_stock int;
UPDATE drugs SET initial_stock = stock WHERE initial_stock IS NULL;

-- Pharmacy: the pharmacist works the dispensing queue and the stock.
UPDATE roles SET modules = ARRAY['home','pharmacy','patients'] WHERE code='pharmacist';
UPDATE roles SET modules = array_append(modules, 'pharmacy') WHERE code='admin' AND NOT ('pharmacy' = ANY(modules));
