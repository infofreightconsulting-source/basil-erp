// Reference data for the synthetic demo hospital. Every person here is fictional.

export const BUILDINGS = [
  { code: 'A', name: 'Main Tower', floors: 12 },
  { code: 'B', name: 'Speciality Block', floors: 9 },
  { code: 'C', name: 'Women & Child Centre', floors: 7 },
];

// code, name, kind, building, has_opd, opd_fee, daily_opd
export const DEPARTMENTS = [
  ['GMED', 'General Medicine', 'clinical', 'A', true, 700, 190],
  ['CARD', 'Cardiology', 'clinical', 'A', true, 900, 150],
  ['CTVS', 'Cardiothoracic Surgery', 'clinical', 'A', true, 1000, 25],
  ['NEUR', 'Neurology', 'clinical', 'A', true, 900, 95],
  ['NSUR', 'Neurosurgery', 'clinical', 'A', true, 1000, 30],
  ['GAST', 'Gastroenterology', 'clinical', 'A', true, 900, 175],
  ['HPB', 'Liver & HPB Surgery', 'clinical', 'A', true, 1000, 40],
  ['NEPH', 'Nephrology', 'clinical', 'A', true, 900, 75],
  ['UROL', 'Urology', 'clinical', 'A', true, 900, 85],
  ['PULM', 'Pulmonology', 'clinical', 'A', true, 800, 90],
  ['ENDO', 'Endocrinology', 'clinical', 'A', true, 900, 100],
  ['GSUR', 'General & Laparoscopic Surgery', 'clinical', 'A', true, 700, 115],
  ['CCM', 'Critical Care Medicine', 'clinical', 'A', false, 0, 0],
  ['EMER', 'Emergency Medicine', 'clinical', 'A', false, 0, 0],
  ['ANES', 'Anaesthesiology', 'clinical', 'A', false, 0, 0],
  ['ORTH', 'Orthopaedics', 'clinical', 'B', true, 800, 175],
  ['ONCO', 'Medical Oncology', 'clinical', 'B', true, 1000, 80],
  ['SONC', 'Surgical Oncology', 'clinical', 'B', true, 1000, 30],
  ['RONC', 'Radiation Oncology', 'clinical', 'B', true, 1000, 30],
  ['ENT', 'ENT', 'clinical', 'B', true, 700, 90],
  ['OPHT', 'Ophthalmology', 'clinical', 'B', true, 600, 95],
  ['DERM', 'Dermatology', 'clinical', 'B', true, 700, 100],
  ['PSYC', 'Psychiatry', 'clinical', 'B', true, 900, 45],
  ['RHEU', 'Rheumatology', 'clinical', 'B', true, 900, 40],
  ['PLAS', 'Plastic Surgery', 'clinical', 'B', true, 1000, 20],
  ['VASC', 'Vascular Surgery', 'clinical', 'B', true, 1000, 20],
  ['DENT', 'Dental Sciences', 'clinical', 'B', true, 500, 55],
  ['PMR', 'Physiotherapy & Rehabilitation', 'clinical', 'B', true, 400, 65],
  ['OBGY', 'Obstetrics & Gynaecology', 'clinical', 'C', true, 800, 155],
  ['PAED', 'Paediatrics', 'clinical', 'C', true, 700, 145],
  ['NEON', 'Neonatology', 'clinical', 'C', true, 800, 20],
  ['PSUR', 'Paediatric Surgery', 'clinical', 'C', true, 900, 20],
  ['FERT', 'Fertility & IVF', 'clinical', 'C', true, 1200, 30],
  ['LAB', 'Laboratory Medicine', 'diagnostic', 'A', false, 0, 0],
  ['RAD', 'Radiology & Imaging', 'diagnostic', 'A', false, 0, 0],
  ['NUCM', 'Nuclear Medicine', 'diagnostic', 'B', false, 0, 0],
  ['BB', 'Blood Bank', 'diagnostic', 'A', false, 0, 0],
  ['PHAR', 'Pharmacy', 'support', 'A', false, 0, 0],
  ['NURS', 'Nursing Services', 'support', 'A', false, 0, 0],
  ['HK', 'Housekeeping', 'support', 'A', false, 0, 0],
  ['LAUN', 'Laundry & Linen', 'support', 'A', false, 0, 0],
  ['DIET', 'Dietary & Nutrition', 'support', 'A', false, 0, 0],
  ['CSSD', 'CSSD', 'support', 'A', false, 0, 0],
  ['BIOM', 'Biomedical Engineering', 'support', 'A', false, 0, 0],
  ['SEC', 'Security', 'support', 'A', false, 0, 0],
  ['AMB', 'Ambulance Services', 'support', 'A', false, 0, 0],
  ['FO', 'Front Office & Patient Relations', 'admin', 'A', false, 0, 0],
  ['BILL', 'Billing & Insurance Desk', 'admin', 'A', false, 0, 0],
  ['FIN', 'Finance & Accounts', 'admin', 'A', false, 0, 0],
  ['HR', 'Human Resources', 'admin', 'A', false, 0, 0],
  ['IT', 'Information Technology', 'admin', 'A', false, 0, 0],
];

// code, name, kind, building, floor, department code (null = mixed), bed count, rate per day (₹)
export const WARDS = [
  ['ER', 'Emergency Bay', 'er', 'A', 0, 'EMER', 30, 8000],
  ['MICU', 'Medical ICU', 'icu', 'A', 3, 'CCM', 30, 42000],
  ['CCU', 'Cardiac Care Unit', 'icu', 'A', 3, 'CARD', 20, 45000],
  ['NICU-A', 'Neuro ICU', 'icu', 'A', 4, 'NEUR', 16, 45000],
  ['SICU', 'Surgical ICU', 'icu', 'A', 4, 'GSUR', 20, 40000],
  ['LICU', 'Liver ICU', 'icu', 'A', 5, 'HPB', 12, 48000],
  ['HDU', 'High Dependency Unit', 'hdu', 'A', 5, 'GMED', 20, 22000],
  ['GM-1', 'General Medicine Ward 1', 'general', 'A', 6, 'GMED', 32, 9000],
  ['GM-2', 'General Medicine Ward 2', 'general', 'A', 6, 'GMED', 32, 9000],
  ['CARD-W', 'Cardiology Ward', 'general', 'A', 7, 'CARD', 36, 11000],
  ['GAST-W', 'Gastro & Liver Ward', 'general', 'A', 8, 'GAST', 36, 11000],
  ['NEUR-W', 'Neurosciences Ward', 'general', 'A', 9, 'NEUR', 24, 11000],
  ['DIAL', 'Dialysis Unit', 'daycare', 'A', 2, 'NEPH', 20, 4500],
  ['SURG-W', 'Surgical Ward', 'general', 'A', 10, 'GSUR', 24, 10000],
  ['PVT-A', 'Private Suites — Tower A', 'private', 'A', 11, null, 28, 18000],
  ['ORTH-W', 'Orthopaedics Ward', 'general', 'B', 4, 'ORTH', 40, 10000],
  ['ONCO-W', 'Oncology Ward', 'general', 'B', 5, 'ONCO', 30, 12000],
  ['CHEMO', 'Chemotherapy Day Care', 'daycare', 'B', 3, 'ONCO', 20, 6000],
  ['PVT-B', 'Private Suites — Speciality', 'private', 'B', 8, null, 24, 18000],
  ['MAT', 'Maternity & Labour Ward', 'general', 'C', 2, 'OBGY', 40, 9000],
  ['PAED-W', 'Paediatric Ward', 'general', 'C', 3, 'PAED', 30, 9000],
  ['NICU', 'Neonatal ICU', 'nicu', 'C', 4, 'NEON', 24, 30000],
  ['PICU', 'Paediatric ICU', 'picu', 'C', 4, 'PAED', 12, 32000],
];

export const OT_ROOMS = [
  ...Array.from({ length: 12 }, (_, i) => [`OT A-${i + 1}`, 'A']),
  ...Array.from({ length: 5 }, (_, i) => [`OT B-${i + 1}`, 'B']),
  ...Array.from({ length: 4 }, (_, i) => [`OT C-${i + 1}`, 'C']),
];

// Modules a role can open. A module appears in the app only once it is fully built.
export const ROLES = [
  ['admin', 'System Administrator', ['home', 'command', 'briefing', 'alerts', 'patients', 'desk', 'pharmacy', 'access', 'audit', 'users', 'journey', 'radiology', 'stores', 'hr', 'accounts', 'doctors', 'finance', 'pay']],
  ['ceo', 'Chief Executive Officer', ['home', 'command', 'briefing', 'alerts', 'patients', 'access', 'journey', 'doctors', 'finance']],
  ['cfo', 'Chief Financial Officer', ['home', 'command', 'briefing', 'alerts', 'journey', 'accounts', 'finance', 'pay']],
  ['coo', 'Chief Operating Officer', ['home', 'command', 'briefing', 'alerts', 'patients', 'access', 'journey', 'stores', 'hr', 'doctors']],
  ['md', 'Medical Director', ['home', 'command', 'briefing', 'alerts', 'patients', 'journey', 'doctors']],
  ['cio', 'Chief Information Officer', ['home', 'command', 'alerts', 'access', 'audit', 'users', 'journey']],
  ['doctor', 'Doctor', ['home', 'alerts', 'patients', 'orders', 'vitals', 'clinic', 'journey']],
  ['nurse', 'Nurse', ['home', 'alerts', 'patients', 'vitals', 'journey']],
  ['reception', 'Front Office', ['home', 'desk', 'patients', 'journey']],
  ['security', 'Security', ['home', 'alerts', 'access', 'journey']],
  ['housekeeping', 'Housekeeping', ['alerts']],
  ['technician', 'Technician', []],
  ['pharmacist', 'Pharmacist', ['home', 'pharmacy', 'patients', 'journey']],
  ['support', 'Support Staff', []],
  ['admin_staff', 'Administrative Staff', []],
  ['radiologist', 'Radiologist', ['home', 'alerts', 'radiology', 'patients']],
  ['stores', 'Stores and Purchase', ['home', 'alerts', 'stores']],
  ['hr', 'Human Resources', ['home', 'alerts', 'hr', 'pay']],
  ['accounts', 'Accounts', ['home', 'alerts', 'accounts']],
];

export const DEMO_PASSWORD = 'Basil@2026';

// username, display name, title, role, gender, department code (for the linked staff record)
export const DEMO_USERS = [
  ['ceo', 'Karthik Varma', 'Chief Executive Officer', 'ceo', 'M', 'FIN'],
  ['cfo', 'Sunita Agarwal', 'Chief Financial Officer', 'cfo', 'F', 'FIN'],
  ['coo', 'Rahul Nair', 'Chief Operating Officer', 'coo', 'M', 'FO'],
  ['md', 'Dr. Lakshmi Prasad', 'Medical Director', 'md', 'F', 'GMED'],
  ['cio', 'Sameer Qureshi', 'Chief Information Officer', 'cio', 'M', 'IT'],
  ['doctor', 'Dr. Ananya Rao', 'Consultant Cardiologist', 'doctor', 'F', 'CARD'],
  ['nurse', 'Sr. Mary Thomas', 'ICU Nurse In-charge', 'nurse', 'F', 'NURS'],
  ['reception', 'Divya Kumari', 'Front Office Executive', 'reception', 'F', 'FO'],
  ['security', 'Venkatesh Babu', 'Security Supervisor', 'security', 'M', 'SEC'],
  ['admin', 'PGSN Admin', 'System Administrator', 'admin', 'M', 'IT'],
  ['pharmacy', 'Nazia Shaikh', 'Chief Pharmacist', 'pharmacist', 'F', 'PHAR'],
  ['radiology', 'Dr. Imran Siddiqui', 'Consultant Radiologist', 'radiologist', 'M', 'RAD'],
  ['stores', 'Ramesh Goud', 'Stores and Purchase Manager', 'stores', 'M', 'FIN'],
  ['hr', 'Kavitha Reddy', 'HR Manager', 'hr', 'F', 'HR'],
  ['accounts', 'Prasad Murthy', 'Accounts Manager', 'accounts', 'M', 'FIN'],
];

// Names are paired within communities so combinations look natural to Hyderabad staff. [weight, languages, male, female, surnames]
export const NAME_GROUPS = [
  [62, [['Telugu', 84], ['English', 10], ['Hindi', 6]],
    ['Srinivas', 'Ramesh', 'Suresh', 'Venkat', 'Prasad', 'Krishna', 'Ravi', 'Mahesh', 'Naresh', 'Rajesh', 'Satish', 'Kiran', 'Anil', 'Sunil', 'Vamsi', 'Sai', 'Harsha', 'Chaitanya', 'Rohit', 'Arjun', 'Nikhil', 'Pavan', 'Raghu', 'Madhu', 'Gopal', 'Shiva', 'Naveen', 'Praveen', 'Vijay', 'Ajay', 'Anand', 'Sandeep', 'Bharath', 'Sridhar', 'Murali', 'Balaji', 'Kishore', 'Hemanth', 'Rakesh', 'Srikanth'],
    ['Lakshmi', 'Sravani', 'Swathi', 'Padma', 'Anitha', 'Sunitha', 'Kavya', 'Divya', 'Sneha', 'Priya', 'Bhavani', 'Madhavi', 'Sirisha', 'Haritha', 'Keerthi', 'Deepika', 'Spandana', 'Lavanya', 'Revathi', 'Sowmya', 'Meghana', 'Harika', 'Jyothi', 'Vijaya', 'Radha', 'Saritha', 'Manasa', 'Tejaswini', 'Varalakshmi', 'Kalyani', 'Usha', 'Geetha', 'Sailaja', 'Pallavi', 'Mounika', 'Bhargavi', 'Rekha'],
    ['Reddy', 'Rao', 'Naidu', 'Chowdary', 'Goud', 'Yadav', 'Varma', 'Raju', 'Murthy', 'Sastry', 'Babu', 'Mudiraj', 'Bandi', 'Gaddam', 'Kotha', 'Pothula', 'Cheruku', 'Vemula', 'Akula', 'Konda', 'Ponnam', 'Kandula', 'Nallamothu', 'Talari', 'Peddi']],
  [14, [['Urdu', 55], ['Telugu', 25], ['Hindi', 12], ['English', 8]],
    ['Mohammed', 'Syed', 'Abdul', 'Imtiaz', 'Farhan', 'Irfan', 'Salman', 'Aamir', 'Mujtaba', 'Rizwan', 'Zaheer', 'Khaja', 'Mustafa', 'Asif'],
    ['Ayesha', 'Fatima', 'Sana', 'Nazia', 'Zainab', 'Rukhsar', 'Heena', 'Shabana', 'Afreen', 'Mehwish', 'Nikhat', 'Tabassum'],
    ['Khan', 'Ahmed', 'Hussain', 'Qureshi', 'Siddiqui', 'Shaikh', 'Ali', 'Baig', 'Pasha', 'Farooqui', 'Ansari']],
  [6, [['Telugu', 55], ['English', 35], ['Malayalam', 10]],
    ['Joseph', 'David', 'John', 'Samuel', 'Daniel', 'Prabhakar', 'Stephen', 'Paul'],
    ['Mary', 'Grace', 'Ruth', 'Esther', 'Priscilla', 'Rachel', 'Sharon', 'Jessica'],
    ['Thomas', 'Joseph', 'Fernandes', 'D\'Souza', 'Mathew', 'Samuel', 'Pinto', 'Jacob']],
  [10, [['Hindi', 70], ['English', 22], ['Marathi', 8]],
    ['Rahul', 'Amit', 'Vikas', 'Deepak', 'Manoj', 'Tarun', 'Varun', 'Ankit', 'Sumit', 'Gaurav', 'Saurabh', 'Abhishek'],
    ['Neha', 'Pooja', 'Anjali', 'Shruti', 'Ritu', 'Aishwarya', 'Kavita', 'Sonal', 'Megha', 'Swati'],
    ['Sharma', 'Agarwal', 'Jain', 'Gupta', 'Patel', 'Verma', 'Singh', 'Mishra', 'Joshi', 'Malhotra']],
  [8, [['Tamil', 30], ['Malayalam', 25], ['Kannada', 25], ['English', 20]],
    ['Arun', 'Karthik', 'Ganesh', 'Subramanian', 'Vinod', 'Rajeev', 'Suraj', 'Prakash', 'Manjunath', 'Ashok'],
    ['Lakshmi', 'Meera', 'Anjana', 'Divya', 'Priya', 'Revathi', 'Shalini', 'Vidya', 'Nandini', 'Archana'],
    ['Nair', 'Menon', 'Iyer', 'Pillai', 'Shetty', 'Iyengar', 'Hegde', 'Kurup', 'Subramaniam', 'Rao']],
];

export const CITIES = [
  ['Hyderabad — Gachibowli', 14], ['Hyderabad — Kukatpally', 12], ['Hyderabad — Madhapur', 9], ['Hyderabad — Kondapur', 8],
  ['Hyderabad — Ameerpet', 6], ['Hyderabad — Secunderabad', 9], ['Hyderabad — LB Nagar', 7], ['Hyderabad — Dilsukhnagar', 6],
  ['Hyderabad — Mehdipatnam', 6], ['Hyderabad — Miyapur', 7], ['Hyderabad — Banjara Hills', 4], ['Hyderabad — Uppal', 5],
  ['Warangal', 4], ['Karimnagar', 3], ['Nizamabad', 3], ['Khammam', 3], ['Nalgonda', 3], ['Mahbubnagar', 2],
  ['Vijayawada', 3], ['Guntur', 2], ['Visakhapatnam', 2], ['Kakinada', 1], ['Kurnool', 2], ['Nellore', 1],
  ['Bidar', 1], ['Raichur', 1], ['Nagpur', 1], ['Dhaka', 1], ['Muscat', 1],
];

export const INSURERS = ['Star Health', 'HDFC ERGO', 'ICICI Lombard', 'Niva Bupa', 'Care Health', 'Bajaj Allianz', 'Aditya Birla Health'];
export const SCHEMES = ['Aarogyasri', 'PMJAY', 'CGHS', 'EHS (Telangana)'];
export const CORPORATES = ['Infosys', 'TCS', 'Wipro', 'Dr. Reddy\'s', 'Aurobindo Pharma', 'Cyient', 'NMDC', 'BHEL'];

export const DIAGNOSES = {
  GMED: ['Dengue fever with thrombocytopenia', 'Community-acquired pneumonia', 'Sepsis — urinary source', 'Uncontrolled type 2 diabetes', 'Acute gastroenteritis with dehydration', 'Typhoid fever', 'Hypertensive urgency'],
  CARD: ['Acute coronary syndrome — NSTEMI', 'STEMI — post primary PCI', 'Heart failure — decompensated', 'Atrial fibrillation with fast ventricular rate', 'Unstable angina', 'Complete heart block — pacemaker'],
  CTVS: ['CABG — post-operative', 'Mitral valve replacement — post-op', 'Aortic valve replacement — post-op'],
  NEUR: ['Acute ischaemic stroke', 'Status epilepticus', 'Guillain-Barré syndrome', 'Intracerebral haemorrhage'],
  NSUR: ['Traumatic brain injury', 'Lumbar disc prolapse — post-op', 'Brain tumour — post craniotomy'],
  GAST: ['Upper GI bleed', 'Acute pancreatitis', 'Decompensated chronic liver disease', 'Acute cholangitis', 'Ulcerative colitis flare'],
  HPB: ['Liver transplant — post-op', 'Whipple procedure — post-op', 'Liver abscess'],
  NEPH: ['Acute kidney injury', 'CKD stage 5 — on dialysis', 'Nephrotic syndrome'],
  UROL: ['Renal calculus — post PCNL', 'BPH — post TURP', 'Urosepsis'],
  PULM: ['COPD exacerbation', 'Acute severe asthma', 'Pulmonary embolism', 'Interstitial lung disease exacerbation'],
  ENDO: ['Diabetic ketoacidosis', 'Hypoglycaemia', 'Thyroid storm'],
  GSUR: ['Acute appendicitis — post-op', 'Laparoscopic cholecystectomy', 'Hernia repair', 'Intestinal obstruction'],
  ORTH: ['Fracture neck of femur — post-op', 'Total knee replacement', 'Total hip replacement', 'Spine fixation — post-op', 'Polytrauma'],
  ONCO: ['Breast cancer — chemotherapy', 'Lymphoma — chemotherapy', 'Febrile neutropenia', 'Lung cancer — supportive care'],
  SONC: ['Oral cancer — composite resection', 'Colorectal cancer — post-op'],
  OBGY: ['Normal vaginal delivery', 'Lower segment caesarean section', 'Pre-eclampsia', 'Total laparoscopic hysterectomy'],
  PAED: ['Bronchiolitis', 'Dengue fever', 'Acute gastroenteritis', 'Febrile seizure', 'Pneumonia'],
  NEON: ['Preterm 32 weeks — respiratory distress', 'Neonatal jaundice', 'Neonatal sepsis', 'Low birth weight'],
  CCM: ['Septic shock', 'ARDS on ventilator', 'Multi-organ dysfunction'],
  EMER: ['Road traffic accident — observation', 'Chest pain — evaluation', 'Poisoning — observation'],
};

export const ER_COMPLAINTS = ['Chest pain', 'Breathlessness', 'Road traffic accident', 'Fever with altered sensorium', 'Abdominal pain', 'Fall from height', 'Seizure', 'Vomiting blood', 'Snake bite', 'Poisoning', 'Weakness of one side', 'High fever', 'Burns', 'Labour pains', 'Child with high fever'];

export const PROCEDURES = {
  CARD: ['Coronary angiography', 'PTCA with stent', 'Permanent pacemaker implantation'],
  CTVS: ['CABG', 'Mitral valve replacement'],
  NSUR: ['Craniotomy', 'Lumbar discectomy'],
  GAST: ['ERCP', 'Upper GI endoscopy with banding'],
  HPB: ['Liver transplant', 'Whipple procedure'],
  UROL: ['PCNL', 'TURP', 'Ureteroscopy'],
  GSUR: ['Laparoscopic cholecystectomy', 'Laparoscopic appendicectomy', 'Hernia mesh repair'],
  ORTH: ['Total knee replacement', 'Total hip replacement', 'ORIF femur', 'Arthroscopic ACL reconstruction'],
  SONC: ['Modified radical mastectomy', 'Anterior resection'],
  ENT: ['Functional endoscopic sinus surgery', 'Tonsillectomy'],
  OPHT: ['Phacoemulsification with IOL'],
  OBGY: ['LSCS', 'Total laparoscopic hysterectomy'],
  PSUR: ['Pyeloplasty', 'Hernia repair (paediatric)'],
  PLAS: ['Skin grafting'],
  VASC: ['AV fistula creation', 'Varicose vein ablation'],
};

export const ACCESS_ZONES = [
  ['A-MICU', 'Medical ICU', 'A', 'critical', ['doctor', 'nurse']],
  ['A-CCU', 'Cardiac Care Unit', 'A', 'critical', ['doctor', 'nurse']],
  ['A-OT', 'Operation Theatre Complex — Tower A', 'A', 'critical', ['doctor', 'nurse', 'technician']],
  ['A-PHST', 'Pharmacy Main Store', 'A', 'restricted', ['pharmacist']],
  ['A-NARC', 'Narcotics Vault', 'A', 'critical', ['pharmacist']],
  ['A-SRV', 'Server Room', 'A', 'critical', ['admin_staff']],
  ['A-BB', 'Blood Bank', 'A', 'restricted', ['technician', 'doctor']],
  ['A-LAB', 'Central Laboratory', 'A', 'restricted', ['technician', 'doctor']],
  ['A-ER', 'Emergency Department', 'A', 'general', ['doctor', 'nurse', 'security', 'support']],
  ['A-MRD', 'Medical Records Room', 'A', 'restricted', ['admin_staff']],
  ['B-OT', 'Operation Theatre Complex — Speciality', 'B', 'critical', ['doctor', 'nurse', 'technician']],
  ['B-CHEMO', 'Chemotherapy Preparation', 'B', 'restricted', ['pharmacist', 'nurse']],
  ['C-NICU', 'Neonatal ICU', 'C', 'critical', ['doctor', 'nurse']],
  ['C-LAB', 'Labour Room', 'C', 'restricted', ['doctor', 'nurse']],
  ['C-OT', 'Operation Theatre Complex — Women & Child', 'C', 'critical', ['doctor', 'nurse', 'technician']],
];
