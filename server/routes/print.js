// Data for printed documents: the discharge summary (anyone who can open patient records) and the
// itemised bill with receipts (front desk). Every print is audited, like a record view.
import { Router } from 'express';
import { one, many } from '../db.js';
import { wrap } from '../auth.js';
import { audit } from '../audit.js';
import { maskPhone } from './patients.js';

const router = Router();
const mods = async (role) => (await one('SELECT modules FROM roles WHERE code=$1', [role]))?.modules || [];

async function admission(id) {
  return one(
    `SELECT a.*, p.name, p.uhid, p.gender, date_part('year', age(p.dob))::int AS age, p.phone, p.city, p.insurer, p.abha,
            d.name AS department, s.name AS doctor, s.designation, w.name AS ward, b.code AS bed
       FROM admissions a JOIN patients p ON p.id=a.patient_id JOIN departments d ON d.id=a.department_id JOIN staff s ON s.id=a.doctor_id
       LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id WHERE a.id=$1`, [id]);
}

router.get('/discharge/:id', wrap(async (req, res) => {
  if (!(await mods(req.user.role)).some((m) => m === 'patients' || m === 'desk')) return res.status(403).json({ error: 'Your role cannot print patient documents' });
  const a = await admission(Number(req.params.id));
  if (!a) return res.status(404).json({ error: 'Admission not found' });
  const [summary, labs, meds, hospital] = await Promise.all([
    one(`SELECT body, author_name, created_at FROM clinical_notes WHERE admission_id=$1 AND kind='discharge_summary' ORDER BY id DESC LIMIT 1`, [a.id]),
    many(`SELECT DISTINCT ON (test_code) test_name, value, unit, flag, resulted_at FROM lab_results WHERE admission_id=$1 ORDER BY test_code, resulted_at DESC`, [a.id]),
    many(`SELECT d.name, d.strength, m.dose, m.route, m.frequency, m.days, m.instructions, m.status FROM medication_orders m JOIN drugs d ON d.code=m.drug_code
           WHERE m.admission_id=$1 AND m.status <> 'stopped' ORDER BY m.ordered_at`, [a.id]),
    one(`SELECT name, city, tagline FROM hospital`),
  ]);
  if (!summary) return res.status(409).json({ error: 'The treating doctor has not written the discharge summary yet' });
  await audit(req, 'print.discharge_summary', 'admission', a.id, { ipNo: a.ip_no, outcome: 'printed' });
  res.json({ hospital, admission: { ...a, phone: maskPhone(a.phone) }, summary, labs, meds });
}));

router.get('/bill/:id', wrap(async (req, res) => {
  if (!(await mods(req.user.role)).includes('desk')) return res.status(403).json({ error: 'Only the front desk can print bills' });
  const b = await one(`SELECT * FROM bills WHERE id=$1`, [Number(req.params.id)]);
  if (!b) return res.status(404).json({ error: 'Bill not found' });
  const [a, items, payments, hospital] = await Promise.all([
    b.admission_id ? admission(b.admission_id) : one(`SELECT p.name, p.uhid, p.gender, date_part('year', age(p.dob))::int AS age, p.phone, p.city, p.insurer FROM patients p WHERE p.id=$1`, [b.patient_id]),
    many(`SELECT label, qty::float, rate, amount FROM bill_items WHERE bill_id=$1 ORDER BY id`, [b.id]),
    many(`SELECT p.amount, p.mode, p.reference, p.received_at, u.display_name AS received_by FROM payments p LEFT JOIN users u ON u.id=p.received_by WHERE bill_id=$1 ORDER BY p.id`, [b.id]),
    one(`SELECT name, city, tagline FROM hospital`),
  ]);
  await audit(req, 'print.bill', 'bill', b.id, { billNo: b.bill_no, outcome: 'printed' });
  res.json({ hospital, bill: b, admission: { ...a, phone: maskPhone(a.phone) }, items, payments });
}));

export default router;
