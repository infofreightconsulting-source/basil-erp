// Front desk: registration, outpatient booking, admission, final bill, payment and discharge.
// Every write is checked here (role and record state), audited, and put on the event stream.
import { Router } from 'express';
import { one, many, pool } from '../db.js';
import { requireModule, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { emitEvent } from '../events.js';
import { chargesFor } from '../billing.js';
import { istParts } from '../lib/time.js';
import { maskPhone } from './patients.js';

const router = Router();
router.use(requireModule('desk'));

const PAYERS = ['cash', 'insurance', 'scheme', 'corporate'];
const MODES = ['cash', 'card', 'upi', 'insurer', 'scheme', 'corporate'];
const fail = (res, code, error) => { res.status(code).json({ error }); return null; };
const money = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const clean = (s, max = 120) => String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const ageOf = (dob) => { const d = new Date(dob); const n = new Date(); let a = n.getFullYear() - d.getFullYear(); if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--; return a; };

// ---------- lookups for the forms ----------
router.get('/options', wrap(async (req, res) => {
  const [departments, doctors, wards] = await Promise.all([
    many(`SELECT id, name, has_opd, opd_fee FROM departments WHERE kind='clinical' ORDER BY name`),
    many(`SELECT s.id, s.name, s.designation, s.department_id FROM staff s WHERE s.role_code='doctor' AND s.active ORDER BY s.name`),
    many(`SELECT w.id, w.name, w.kind, w.department_id, w.bed_rate, count(b.id) FILTER (WHERE b.status='vacant')::int AS free
            FROM wards w JOIN beds b ON b.ward_id=w.id WHERE w.kind NOT IN ('er','daycare') GROUP BY w.id ORDER BY w.name`),
  ]);
  res.json({ departments, doctors, wards, payers: PAYERS });
}));

router.get('/wards/:id/beds', wrap(async (req, res) => {
  res.json(await many(`SELECT id, code FROM beds WHERE ward_id=$1 AND status='vacant' ORDER BY code`, [Number(req.params.id)]));
}));

// Records that may be the same person: same phone number, or same name and date of birth.
async function possibleDuplicates({ name, phone, dob }) {
  if (!name && !phone) return [];
  return many(
    `SELECT id, uhid, name, gender, dob::text, phone, city FROM patients
      WHERE ($1 <> '' AND phone=$1) OR (lower(name)=lower($2) AND $3::date IS NOT NULL AND dob=$3::date)
      ORDER BY id DESC LIMIT 5`, [phone || '', name || '', dob || null],
  ).then((rows) => rows.map((r) => ({ ...r, phone: maskPhone(r.phone), age: ageOf(r.dob), samePhone: r.phone === phone })));
}

router.post('/duplicates', wrap(async (req, res) => {
  res.json(await possibleDuplicates({ name: clean(req.body?.name), phone: clean(req.body?.phone, 15), dob: req.body?.dob || null }));
}));

// ---------- registration (and optional outpatient booking) ----------
router.post('/patients', wrap(async (req, res) => {
  const b = req.body || {};
  const name = clean(b.name, 80);
  const phone = clean(b.phone, 15).replace(/\D/g, '');
  const gender = ['M', 'F', 'O'].includes(b.gender) ? b.gender : null;
  const city = clean(b.city, 60);
  const payer = PAYERS.includes(b.payer) ? b.payer : 'cash';
  const insurer = payer === 'cash' ? null : clean(b.insurer, 80) || null;
  const abha = b.abha ? String(b.abha).replace(/\D/g, '') : null;
  let dob = b.dob || null;
  if (!dob && Number.isFinite(Number(b.age)) && b.age !== '') {
    const p = istParts();
    dob = `${p.y - Number(b.age)}-07-01`; // age only: the middle of the birth year
  }
  if (name.length < 3) return fail(res, 400, 'Enter the patient’s full name');
  if (!gender) return fail(res, 400, 'Choose a gender');
  if (!dob || Number.isNaN(new Date(dob).getTime()) || new Date(dob) > new Date()) return fail(res, 400, 'Enter a valid date of birth or age');
  if (!/^[6-9]\d{9}$/.test(phone)) return fail(res, 400, 'Enter a 10-digit Indian mobile number');
  if (!city) return fail(res, 400, 'Enter the city');
  if (abha && abha.length !== 14) return fail(res, 400, 'An ABHA number has 14 digits');
  if (payer !== 'cash' && !insurer) return fail(res, 400, 'Enter the insurer, scheme or company paying');

  const dups = await possibleDuplicates({ name, phone, dob });
  if (dups.length && b.confirmNew !== true) {
    return res.status(409).json({ error: 'Possible existing record', duplicates: dups });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = (await client.query(`SELECT nextval(pg_get_serial_sequence('patients','id'))::int AS id`)).rows[0].id;
    const uhid = `BSL${String(id).padStart(7, '0')}`;
    await client.query(
      `INSERT INTO patients (id, uhid, abha, name, gender, dob, phone, city, payer, insurer, language, registered_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [id, uhid, abha ? abha.replace(/(\d{2})(\d{4})(\d{4})(\d{4})/, '$1-$2-$3-$4') : null, name, gender, dob, phone, city, payer, insurer, clean(b.language, 20) || 'Telugu', req.user.uid],
    );
    let visit = null;
    if (b.visit?.departmentId && b.visit?.doctorId) {
      const d = (await client.query(`SELECT id, name, opd_fee, building_id FROM departments WHERE id=$1 AND has_opd`, [Number(b.visit.departmentId)])).rows[0];
      const doc = (await client.query(`SELECT id, name FROM staff WHERE id=$1 AND role_code='doctor' AND department_id=$2`, [Number(b.visit.doctorId), d?.id])).rows[0];
      if (!d || !doc) throw Object.assign(new Error('Choose a department that runs a clinic, and one of its doctors'), { status: 400 });
      const mode = MODES.includes(b.visit.mode) ? b.visit.mode : 'cash';
      const tok = (await client.query(
        `SELECT COALESCE(max(token_no),0)+1 AS t FROM op_visits WHERE department_id=$1 AND visit_at > date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`, [d.id])).rows[0].t;
      const v = (await client.query(`INSERT INTO op_visits (patient_id, department_id, doctor_id, visit_at, token_no, status, fee, source) VALUES ($1,$2,$3,now(),$4,'waiting',$5,'desk') RETURNING id`,
        [id, d.id, doc.id, tok, d.opd_fee])).rows[0];
      const bill = (await client.query(`INSERT INTO bills (bill_no, patient_id, category, department_id, amount, paid, payer, created_at, status, created_by)
          VALUES ($1,$2,'op',$3,$4,$4,$5,now(),'final',$6) RETURNING id, bill_no`, [`OPB${Date.now().toString(36).toUpperCase()}`, id, d.id, d.opd_fee, payer, req.user.uid])).rows[0];
      await client.query(`INSERT INTO bill_items (bill_id, kind, label, qty, rate, amount) VALUES ($1,'consultation',$2,1,$3,$3)`, [bill.id, `Consultation — ${d.name}`, d.opd_fee]);
      await client.query(`INSERT INTO payments (bill_id, amount, mode, received_by) VALUES ($1,$2,$3,$4)`, [bill.id, d.opd_fee, mode, req.user.uid]);
      visit = { id: v.id, token: tok, department: d.name, doctor: doc.name, fee: d.opd_fee, billNo: bill.bill_no, billId: bill.id, buildingId: d.building_id };
    }
    await client.query('COMMIT');
    await audit(req, 'patient.register', 'patient', id, { uhid, duplicatesShown: dups.length, outcome: 'saved' });
    await emitEvent({ type: 'patient.registered', module: 'Front office', summary: `New patient registered — ${uhid}`, entity: 'patient', entityId: id, patientId: id,
      payload: { duplicatesShown: dups.length } });
    if (visit) {
      await audit(req, 'op.book', 'op_visit', visit.id, { token: visit.token, fee: visit.fee, outcome: 'saved' });
      await emitEvent({ type: 'op.checkin', module: 'OP', summary: `${name} checked in — ${visit.department}, token ${visit.token}`, entity: 'op_visit', entityId: visit.id, patientId: id, buildingId: visit.buildingId });
    }
    res.status(201).json({ id, uhid, name, visit });
  } catch (e) {
    await client.query('ROLLBACK');
    if (e.status) return fail(res, e.status, e.message);
    throw e;
  } finally {
    client.release();
  }
}));

// ---------- admission ----------
router.post('/admissions', wrap(async (req, res) => {
  const b = req.body || {};
  const diagnosis = clean(b.diagnosis, 120);
  if (diagnosis.length < 3) return fail(res, 400, 'Enter the provisional diagnosis');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const p = (await client.query(`SELECT id, name, payer, insurer FROM patients WHERE id=$1`, [Number(b.patientId)])).rows[0];
    if (!p) throw Object.assign(new Error('Patient not found'), { status: 404 });
    if ((await client.query(`SELECT 1 FROM admissions WHERE patient_id=$1 AND status='admitted'`, [p.id])).rows.length) {
      throw Object.assign(new Error(`${p.name} is already admitted`), { status: 409 });
    }
    const dept = (await client.query(`SELECT id, name FROM departments WHERE id=$1 AND kind='clinical'`, [Number(b.departmentId)])).rows[0];
    const doc = (await client.query(`SELECT id, name FROM staff WHERE id=$1 AND role_code='doctor'`, [Number(b.doctorId)])).rows[0];
    if (!dept || !doc) throw Object.assign(new Error('Choose a department and the treating doctor'), { status: 400 });
    const bed = (await client.query(
      `SELECT b.id, b.code, w.name AS ward, w.kind, w.building_id FROM beds b JOIN wards w ON w.id=b.ward_id WHERE b.id=$1 AND b.status='vacant' FOR UPDATE OF b`, [Number(b.bedId)])).rows[0];
    if (!bed) throw Object.assign(new Error('That bed has just been taken. Choose another.'), { status: 409 });
    const age = (await client.query(`SELECT date_part('year', age(dob))::int AS a FROM patients WHERE id=$1`, [p.id])).rows[0].a;
    if (bed.kind === 'nicu' && age > 0) throw Object.assign(new Error('The neonatal ICU is for newborns. Choose another ward.'), { status: 400 });
    if (bed.kind === 'picu' && age > 14) throw Object.assign(new Error('The paediatric ICU is for children up to 14. Choose another ward.'), { status: 400 });
    const payer = PAYERS.includes(b.payer) ? b.payer : p.payer;
    const id = (await client.query(`SELECT nextval(pg_get_serial_sequence('admissions','id'))::int AS id`)).rows[0].id;
    const ipNo = `IP${String(istParts().y).slice(2)}${String(id).padStart(6, '0')}`;
    await client.query(
      `INSERT INTO admissions (id, ip_no, patient_id, department_id, doctor_id, bed_id, admitted_at, status, payer, diagnosis, expected_los, source)
       VALUES ($1,$2,$3,$4,$5,$6,now(),'admitted',$7,$8,$9,'desk')`,
      [id, ipNo, p.id, dept.id, doc.id, bed.id, payer, diagnosis, Math.min(30, Math.max(1, Number(b.expectedDays) || 3))],
    );
    if (payer !== p.payer || (b.insurer && b.insurer !== p.insurer)) {
      await client.query(`UPDATE patients SET payer=$2, insurer=$3 WHERE id=$1`, [p.id, payer, payer === 'cash' ? null : clean(b.insurer, 80) || p.insurer]);
    }
    await client.query(`UPDATE beds SET status='occupied', status_since=now() WHERE id=$1`, [bed.id]);
    await client.query('COMMIT');
    await audit(req, 'ip.admit', 'admission', id, { ipNo, bed: bed.code, doctor: doc.name, outcome: 'saved' });
    await emitEvent({ type: 'ip.admit', module: 'Inpatient', summary: `${p.name} admitted to ${bed.ward}, bed ${bed.code}`, entity: 'admission', entityId: id, patientId: p.id, buildingId: bed.building_id });
    res.status(201).json({ id, ipNo, bed: bed.code, ward: bed.ward, doctor: doc.name });
  } catch (e) {
    await client.query('ROLLBACK');
    if (e.status) return fail(res, e.status, e.message);
    throw e;
  } finally {
    client.release();
  }
}));

// ---------- billing and discharge ----------
async function admissionRow(id) {
  return one(
    `SELECT a.*, p.name, p.uhid, p.insurer, w.name AS ward, w.building_id, b.code AS bed, d.name AS department, s.name AS doctor,
            bl.id AS bill_id, bl.bill_no, bl.amount AS bill_amount, bl.paid AS bill_paid
       FROM admissions a JOIN patients p ON p.id=a.patient_id JOIN departments d ON d.id=a.department_id JOIN staff s ON s.id=a.doctor_id
       LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id LEFT JOIN bills bl ON bl.id=a.final_bill_id
      WHERE a.id=$1`, [id],
  );
}
const stage = (a) => (a.status === 'discharged' ? 'discharged' : a.bill_id ? (Number(a.bill_paid) >= Number(a.bill_amount) || a.payer !== 'cash' ? 'ready' : 'payment') : a.discharge_ordered_at ? 'bill' : 'admitted');

router.get('/inpatients', wrap(async (req, res) => {
  const rows = await many(
    `SELECT a.id, a.ip_no, a.admitted_at, a.discharge_ordered_at, a.payer, a.status, a.source, p.id AS patient_id, p.name, p.uhid, p.insurer,
            w.name AS ward, b.code AS bed, s.name AS doctor, bl.id AS bill_id, bl.amount AS bill_amount, bl.paid AS bill_paid, bl.bill_no
       FROM admissions a JOIN patients p ON p.id=a.patient_id JOIN staff s ON s.id=a.doctor_id
       LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id LEFT JOIN bills bl ON bl.id=a.final_bill_id
      WHERE (a.status='admitted' AND (a.source='desk' OR a.discharge_ordered_at IS NOT NULL))
         OR (a.source='desk' AND a.discharged_at > now() - interval '24 hours')
      ORDER BY (a.discharge_ordered_at IS NULL), a.discharge_ordered_at, a.admitted_at DESC LIMIT 100`,
  );
  res.json(rows.map((a) => ({ ...a, stage: stage(a) })));
}));

router.get('/admissions/:id/charges', wrap(async (req, res) => {
  const a = await admissionRow(Number(req.params.id));
  if (!a) return fail(res, 404, 'Admission not found');
  const items = a.bill_id ? await many(`SELECT kind, label, qty::float, rate, amount FROM bill_items WHERE bill_id=$1 ORDER BY id`, [a.bill_id]) : null;
  const payments = a.bill_id ? await many(`SELECT amount, mode, reference, received_at FROM payments WHERE bill_id=$1 ORDER BY id`, [a.bill_id]) : [];
  const preview = items ? null : await chargesFor(a.id);
  const pending = await many(`SELECT o.id, c.name, o.status FROM lab_orders o JOIN test_catalogue c ON c.code=o.test_code WHERE o.admission_id=$1 AND o.status IN ('ordered','collected')`, [a.id]);
  const summary = await one(`SELECT body, author_name, created_at FROM clinical_notes WHERE admission_id=$1 AND kind='discharge_summary' ORDER BY id DESC LIMIT 1`, [a.id]);
  res.json({
    admission: { id: a.id, ip_no: a.ip_no, name: a.name, uhid: a.uhid, patient_id: a.patient_id, ward: a.ward, bed: a.bed, doctor: a.doctor, department: a.department,
      payer: a.payer, insurer: a.insurer, admitted_at: a.admitted_at, discharge_ordered_at: a.discharge_ordered_at, discharged_at: a.discharged_at, stage: stage(a) },
    bill: a.bill_id ? { id: a.bill_id, bill_no: a.bill_no, amount: Number(a.bill_amount), paid: Number(a.bill_paid), items, payments } : null,
    preview, pending, summary,
  });
}));

router.post('/admissions/:id/bill', wrap(async (req, res) => {
  const a = await admissionRow(Number(req.params.id));
  if (!a) return fail(res, 404, 'Admission not found');
  if (a.status !== 'admitted') return fail(res, 409, 'This patient has already been discharged');
  if (!a.discharge_ordered_at) return fail(res, 409, 'The treating doctor has not planned the discharge yet');
  if (a.bill_id) return fail(res, 409, `Bill ${a.bill_no} has already been raised`);
  const c = await chargesFor(a.id);
  const client = await pool.connect();
  let bill;
  try {
    await client.query('BEGIN');
    bill = (await client.query(
      `INSERT INTO bills (bill_no, patient_id, admission_id, category, department_id, amount, paid, payer, created_at, status, created_by)
       VALUES ($1,$2,$3,'ip',$4,$5,0,$6,now(),'final',$7) RETURNING id, bill_no`,
      [`IPB${Date.now().toString(36).toUpperCase()}`, a.patient_id, a.id, a.department_id, c.total, a.payer, req.user.uid])).rows[0];
    for (const i of c.items) {
      await client.query(`INSERT INTO bill_items (bill_id, kind, label, qty, rate, amount) VALUES ($1,$2,$3,$4,$5,$6)`, [bill.id, i.kind, i.label, i.qty, i.rate, i.amount]);
    }
    await client.query(`UPDATE admissions SET final_bill_id=$2 WHERE id=$1`, [a.id, bill.id]);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  await audit(req, 'bill.finalise', 'bill', bill.id, { billNo: bill.bill_no, amount: c.total, admission: a.ip_no, outcome: 'saved' });
  await emitEvent({ type: 'bill.finalised', module: 'Billing', summary: `Final bill ${bill.bill_no} raised for ${a.name} — ${money(c.total)}`, entity: 'bill', entityId: bill.id, patientId: a.patient_id, buildingId: a.building_id,
    payload: { billId: bill.id, admissionId: a.id, amount: c.total, payer: a.payer, insurer: a.insurer } });
  res.status(201).json({ id: bill.id, bill_no: bill.bill_no, amount: c.total });
}));

router.post('/bills/:id/payments', wrap(async (req, res) => {
  const amount = Math.round(Number(req.body?.amount));
  const mode = MODES.includes(req.body?.mode) ? req.body.mode : null;
  if (!Number.isFinite(amount) || amount <= 0) return fail(res, 400, 'Enter the amount received');
  if (!mode) return fail(res, 400, 'Choose how it was paid');
  if (['card', 'upi'].includes(mode) && !clean(req.body?.reference)) return fail(res, 400, 'Enter the card slip or UPI reference number');
  const client = await pool.connect();
  let b;
  try {
    await client.query('BEGIN');
    b = (await client.query(`SELECT b.*, p.name FROM bills b JOIN patients p ON p.id=b.patient_id WHERE b.id=$1 FOR UPDATE OF b`, [Number(req.params.id)])).rows[0];
    if (!b) throw Object.assign(new Error('Bill not found'), { status: 404 });
    if (amount > b.amount - b.paid) throw Object.assign(new Error(`That is more than the ${money(b.amount - b.paid)} still due`), { status: 400 });
    await client.query(`INSERT INTO payments (bill_id, amount, mode, reference, received_by) VALUES ($1,$2,$3,$4,$5)`, [b.id, amount, mode, clean(req.body?.reference, 40) || null, req.user.uid]);
    await client.query(`UPDATE bills SET paid=paid+$2 WHERE id=$1`, [b.id, amount]);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    if (e.status) return fail(res, e.status, e.message);
    throw e;
  } finally {
    client.release();
  }
  await audit(req, 'bill.payment', 'bill', b.id, { amount, mode, outcome: 'saved' });
  await emitEvent({ type: 'bill.payment', module: 'Billing', summary: `Payment of ${money(amount)} received for bill ${b.bill_no} (${mode.toUpperCase()})`, entity: 'bill', entityId: b.id, patientId: b.patient_id,
    payload: { billId: b.id, amount, mode } });
  res.status(201).json({ paid: b.paid + amount, due: b.amount - b.paid - amount });
}));

router.post('/admissions/:id/discharge', wrap(async (req, res) => {
  const a = await admissionRow(Number(req.params.id));
  if (!a) return fail(res, 404, 'Admission not found');
  if (a.status !== 'admitted') return fail(res, 409, 'This patient has already been discharged');
  if (!a.bill_id) return fail(res, 409, 'Raise the final bill first');
  const due = Number(a.bill_amount) - Number(a.bill_paid);
  if (due > 0 && a.payer === 'cash') return fail(res, 409, `${money(due)} is still due. Record the payment first.`);
  await one(`UPDATE admissions SET status='discharged', discharged_at=now() WHERE id=$1 RETURNING id`, [a.id]);
  await one(`UPDATE beds SET status='cleaning', status_since=now() WHERE id=$1 RETURNING id`, [a.bed_id]);
  await audit(req, 'ip.discharge', 'admission', a.id, { ipNo: a.ip_no, bill: a.bill_no, due, outcome: 'saved' });
  await emitEvent({ type: 'ip.discharge', module: 'Inpatient', summary: `${a.name} discharged from ${a.ward} — bill ${money(a.bill_amount)}`, entity: 'admission', entityId: a.id, patientId: a.patient_id, buildingId: a.building_id,
    payload: { amount: Number(a.bill_amount), payer: a.payer, insurer: a.insurer, desk: true, awaitingPayer: due > 0 ? due : 0 } });
  res.json({ ok: true, awaitingPayer: due > 0 ? due : 0 });
}));

export default router;
