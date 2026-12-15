// Demo logins added after a hospital was first generated (for example the pharmacist) are created on
// start-up, so an existing demo database gains them without a reset. Demo environment only.
import bcrypt from 'bcryptjs';
import { one, q } from '../db.js';
import { DEMO_USERS, DEMO_PASSWORD, ROLES } from './data.js';

export async function ensureDemoUsers() {
  for (const [code, name, modules] of ROLES) {
    await q(`INSERT INTO roles (code, name, modules) VALUES ($1,$2,$3) ON CONFLICT (code) DO NOTHING`, [code, name, modules]);
  }
  for (const [username, name, title, role, gender, dcode] of DEMO_USERS) {
    if (await one('SELECT 1 FROM users WHERE username=$1', [username])) continue;
    const dept = await one('SELECT id FROM departments WHERE code=$1', [dcode]);
    const staff = await one(
      `INSERT INTO staff (emp_code, name, gender, role_code, designation, department_id, active, joined_on)
       VALUES ($1,$2,$3,$4,$5,$6,true,(now() AT TIME ZONE 'Asia/Kolkata')::date) RETURNING id`,
      [`DEMO-${username.toUpperCase()}`, name, gender, role, title, dept?.id || null]);
    await q(`INSERT INTO users (staff_id, username, password_hash, role_code, display_name, title) VALUES ($1,$2,$3,$4,$5,$6)`,
      [staff.id, username, bcrypt.hashSync(DEMO_PASSWORD, 10), role, name, title]);
    console.log(`[basil] demo login added: ${username}`);
  }
}

// A demo patient account for the patient app: Srinivas (the account holder) with an earlier visit and reports,
// and his mother, who is in hospital now, so the family view has a live stay to follow. Synthetic people only.
export const DEMO_PATIENT_PHONE = '9000000001';
export async function ensureDemoPatient() {
  if (await one('SELECT 1 FROM patient_accounts WHERE phone=$1', [DEMO_PATIENT_PHONE])) return;
  const acct = await one(`INSERT INTO patient_accounts (phone, name, travel_minutes) VALUES ($1,'Srinivas Reddy',25) RETURNING id`, [DEMO_PATIENT_PHONE]);
  const id = (await one(`SELECT nextval(pg_get_serial_sequence('patients','id'))::int AS id`)).id;
  const uhid = `BSL${String(id).padStart(7, '0')}`;
  await q(`INSERT INTO patients (id, uhid, name, gender, dob, phone, city, payer, insurer, language, synthetic)
           VALUES ($1,$2,'Srinivas Reddy','M',(now() - interval '42 years')::date,$3,'Hyderabad','insurance','Star Health','Telugu',true)`, [id, uhid, DEMO_PATIENT_PHONE]);
  await q(`INSERT INTO account_members (account_id, patient_id, relation) VALUES ($1,$2,'Self')`, [acct.id, id]);
  // An earlier clinic visit with routine results.
  const doc = await one(`SELECT s.id, s.department_id, d.opd_fee FROM staff s JOIN departments d ON d.id=s.department_id WHERE d.code='GMED' AND s.role_code='doctor' ORDER BY s.id LIMIT 1`);
  if (doc) {
    await q(`INSERT INTO op_visits (patient_id, department_id, doctor_id, visit_at, token_no, status, fee, source) VALUES ($1,$2,$3, now() - interval '20 days', 12, 'done', $4, 'desk')`,
      [id, doc.department_id, doc.id, doc.opd_fee]);
    for (const [code, name, value, unit, lo, hi] of [['HB', 'Haemoglobin', 13.8, 'g/dL', 12, 16], ['GLU', 'Blood glucose (random)', 118, 'mg/dL', 70, 140], ['CREAT', 'Serum creatinine', 0.9, 'mg/dL', 0.6, 1.2]]) {
      await q(`INSERT INTO lab_results (patient_id, test_code, test_name, value, unit, ref_low, ref_high, flag, resulted_at) VALUES ($1,$2,$3,$4,$5,$6,$7,'normal', now() - interval '20 days')`,
        [id, code, name, value, unit, lo, hi]);
    }
  }
  // His mother is admitted now (an existing synthetic in-patient, linked to this demo account).
  const mother = await one(`SELECT a.patient_id FROM admissions a JOIN patients p ON p.id=a.patient_id JOIN beds b ON b.id=a.bed_id JOIN wards w ON w.id=b.ward_id
                             WHERE a.status='admitted' AND p.gender='F' AND p.dob BETWEEN (now() - interval '80 years') AND (now() - interval '60 years') AND w.kind IN ('general','private')
                             ORDER BY (p.name LIKE '% Reddy') DESC, a.admitted_at DESC LIMIT 1`);
  if (mother) await q(`INSERT INTO account_members (account_id, patient_id, relation) VALUES ($1,$2,'Mother') ON CONFLICT DO NOTHING`, [acct.id, mother.patient_id]);
  console.log('[basil] demo patient account ready (9000000001)');
}
