// Clinical actions on a patient: test orders and discharge planning (treating doctor), vitals
// (nurses and doctors) and progress notes. Each is checked, audited and put on the event stream,
// where the AI monitor reads it like any other event.
import { Router } from 'express';
import { one, many } from '../db.js';
import { requireModule, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { emitEvent } from '../events.js';
import { news2, news2RedFlag } from '../lib/clinical.js';
import { checkPrescription } from '../ai/medcheck.js';

const router = Router();
const fail = (res, code, error) => { res.status(code).json({ error }); return null; };
const clean = (s, max = 2000) => String(s ?? '').trim().slice(0, max);

async function modulesOf(role) {
  return (await one('SELECT modules FROM roles WHERE code=$1', [role]))?.modules || [];
}

// The patient's current stay, with who is treating them.
export async function current(patientId) {
  return one(
    `SELECT a.id, a.doctor_id, a.status, a.discharge_ordered_at, a.final_bill_id, a.source, p.id AS patient_id, p.name, b.code AS bed, w.building_id
       FROM patients p LEFT JOIN admissions a ON a.patient_id=p.id AND a.status='admitted'
       LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id WHERE p.id=$1`, [patientId],
  );
}
// A doctor may order for patients admitted under them, or seen in their clinic today.
export async function treats(user, c) {
  if (c.id && c.doctor_id === user.staffId) return true;
  return !!(await one(
    `SELECT 1 FROM op_visits WHERE patient_id=$1 AND doctor_id=$2 AND visit_at > date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`,
    [c.patient_id, user.staffId]));
}

// What this person may do on this patient's record. The client uses it to decide which buttons exist;
// every action below checks again.
export async function permissionsFor(user, patientId) {
  const mods = await modulesOf(user.role);
  const c = await current(patientId);
  if (!c) return {};
  const isTreating = mods.includes('orders') && (await treats(user, c));
  return {
    order: isTreating,
    prescribe: isTreating,
    vitals: mods.includes('vitals') && !!c.id,
    note: (mods.includes('orders') || mods.includes('vitals')) && (!!c.id || isTreating),
    planDischarge: mods.includes('orders') && !!c.id && c.doctor_id === user.staffId && !c.discharge_ordered_at,
    billing: mods.includes('desk'),
    admit: mods.includes('desk') && !c.id,
  };
}

router.get('/catalogue', requireModule('orders'), wrap(async (req, res) => {
  res.json(await many(`SELECT code, name, price, tat_min FROM test_catalogue ORDER BY name`));
}));

router.post('/patients/:id/orders', requireModule('orders'), wrap(async (req, res) => {
  const c = await current(Number(req.params.id));
  if (!c) return fail(res, 404, 'Patient not found');
  if (!(await treats(req.user, c))) return fail(res, 403, 'Only the treating doctor can order tests for this patient');
  const codes = [...new Set((Array.isArray(req.body?.tests) ? req.body.tests : []).map(String))].slice(0, 10);
  const priority = req.body?.priority === 'urgent' ? 'urgent' : 'routine';
  const tests = await many(`SELECT code, name, price FROM test_catalogue WHERE code = ANY($1)`, [codes]);
  if (!tests.length) return fail(res, 400, 'Choose at least one test');
  const rows = [];
  for (const t of tests) {
    rows.push(await one(
      `INSERT INTO lab_orders (patient_id, admission_id, test_code, priority, status, ordered_by, price) VALUES ($1,$2,$3,$4,'ordered',$5,$6) RETURNING id`,
      [c.patient_id, c.id || null, t.code, priority, req.user.uid, t.price]));
  }
  await audit(req, 'lab.order', 'patient', c.patient_id, { tests: tests.map((t) => t.code), priority, outcome: 'saved' });
  await emitEvent({ type: 'lab.ordered', module: 'Laboratory', summary: `${priority === 'urgent' ? 'Urgent' : 'Routine'} tests ordered for ${c.name}: ${tests.map((t) => t.name).join(', ')}`,
    entity: 'patient', entityId: c.patient_id, patientId: c.patient_id, buildingId: c.building_id, payload: { orderIds: rows.map((r) => r.id), priority } });
  res.status(201).json({ ordered: rows.length });
}));

const RANGES = { hr: [20, 250], sbp: [40, 260], dbp: [20, 160], spo2: [50, 100], rr: [4, 60], temp: [32, 43] };
router.post('/patients/:id/vitals', requireModule('vitals'), wrap(async (req, res) => {
  const c = await current(Number(req.params.id));
  if (!c?.id) return fail(res, 409, 'Vitals can be recorded only for admitted patients');
  const v = {};
  for (const [k, [lo, hi]] of Object.entries(RANGES)) {
    const n = Number(req.body?.[k]);
    if (!Number.isFinite(n) || n < lo || n > hi) return fail(res, 400, `Check the ${k === 'spo2' ? 'oxygen saturation' : k === 'rr' ? 'breathing rate' : k === 'hr' ? 'pulse' : k === 'temp' ? 'temperature' : 'blood pressure'} value`);
    v[k] = k === 'temp' ? Math.round(n * 10) / 10 : Math.round(n);
  }
  const consciousness = ['A', 'C', 'V', 'P', 'U'].includes(req.body?.consciousness) ? req.body.consciousness : 'A';
  const score = news2({ ...v, consciousness });
  const row = await one(
    `INSERT INTO vitals (patient_id, admission_id, hr, sbp, dbp, spo2, rr, temp, consciousness, news2, recorded_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now()) RETURNING id`,
    [c.patient_id, c.id, v.hr, v.sbp, v.dbp, v.spo2, v.rr, v.temp, consciousness, score]);
  await audit(req, 'vitals.record', 'patient', c.patient_id, { news2: score, outcome: 'saved' });
  await emitEvent({
    type: 'vitals.recorded', module: 'Nursing', summary: `Vitals for ${c.name} (${c.bed}): HR ${v.hr}, BP ${v.sbp}/${v.dbp}, SpO₂ ${v.spo2}% — NEWS2 ${score}`,
    entity: 'vitals', entityId: row.id, patientId: c.patient_id, buildingId: c.building_id,
    payload: { news2: score, redFlag: news2RedFlag({ ...v, consciousness }), ...v, recordedBy: req.user.name },
  });
  res.status(201).json({ news2: score });
}));

router.post('/patients/:id/notes', wrap(async (req, res) => {
  const perms = await permissionsFor(req.user, Number(req.params.id));
  if (!perms.note) return fail(res, 403, 'Your role cannot add notes to this record');
  const text = clean(req.body?.text);
  if (text.length < 3) return fail(res, 400, 'Write the note first');
  const c = await current(Number(req.params.id));
  const n = await one(`INSERT INTO clinical_notes (patient_id, admission_id, kind, author_id, author_name, body) VALUES ($1,$2,'progress',$3,$4,$5) RETURNING id`,
    [c.patient_id, c.id || null, req.user.uid, req.user.name, { text }]);
  await audit(req, 'note.add', 'patient', c.patient_id, { noteId: n.id, outcome: 'saved' });
  await emitEvent({ type: 'note.added', module: 'Clinical', summary: `Progress note added for ${c.name}`, entity: 'note', entityId: n.id, patientId: c.patient_id });
  res.status(201).json({ id: n.id });
}));

router.post('/admissions/:id/discharge-plan', requireModule('orders'), wrap(async (req, res) => {
  const a = await one(`SELECT a.*, p.name FROM admissions a JOIN patients p ON p.id=a.patient_id WHERE a.id=$1`, [Number(req.params.id)]);
  if (!a || a.status !== 'admitted') return fail(res, 404, 'No current admission found');
  if (a.doctor_id !== req.user.staffId) return fail(res, 403, 'Only the treating doctor can plan this discharge');
  if (a.discharge_ordered_at) return fail(res, 409, 'The discharge is already planned');
  const body = {
    diagnosis: clean(req.body?.diagnosis, 200), icd10: clean(req.body?.icd10, 10).toUpperCase(), treatment: clean(req.body?.treatment, 1500),
    medicines: clean(req.body?.medicines, 1000), advice: clean(req.body?.advice, 1000), followUp: clean(req.body?.followUp, 200),
  };
  if (body.diagnosis.length < 3 || body.treatment.length < 3) return fail(res, 400, 'Enter the final diagnosis and the treatment given');
  if (body.icd10 && !/^[A-Z]\d{2}(\.\d{1,2})?$/.test(body.icd10)) return fail(res, 400, 'An ICD-10 code looks like I21.4 or N17');
  await one(`INSERT INTO clinical_notes (patient_id, admission_id, kind, author_id, author_name, body) VALUES ($1,$2,'discharge_summary',$3,$4,$5) RETURNING id`,
    [a.patient_id, a.id, req.user.uid, req.user.name, body]);
  await one(`UPDATE admissions SET discharge_ordered_at=now(), discharge_ordered_by=$2, source='desk' WHERE id=$1 RETURNING id`, [a.id, req.user.uid]);
  await audit(req, 'ip.discharge_plan', 'admission', a.id, { icd10: body.icd10 || null, outcome: 'saved' });
  await emitEvent({ type: 'ip.discharge_planned', module: 'Inpatient', summary: `Discharge planned for ${a.name} by ${req.user.name}`, entity: 'admission', entityId: a.id, patientId: a.patient_id,
    payload: { admissionId: a.id, icd10: body.icd10 || null } });
  res.status(201).json({ ok: true });
}));

// ---------- medicines ----------
const FREQ = { OD: 1, BD: 2, TDS: 3, QID: 4, HS: 1, SOS: 2, STAT: 1 };

router.get('/formulary', requireModule('orders'), wrap(async (req, res) => {
  res.json(await many(`SELECT code, name, strength, form, route, unit, price, stock FROM drugs ORDER BY name`));
}));

async function readPrescription(req, res) {
  const c = await current(Number(req.params.id));
  if (!c) return fail(res, 404, 'Patient not found');
  if (!(await treats(req.user, c))) return fail(res, 403, 'Only the treating doctor can prescribe for this patient');
  const drug = await one(`SELECT * FROM drugs WHERE code=$1`, [String(req.body?.drug || '')]);
  if (!drug) return fail(res, 400, 'Choose a medicine from the formulary');
  const frequency = FREQ[req.body?.frequency] ? req.body.frequency : null;
  if (!frequency) return fail(res, 400, 'Choose how often');
  const days = frequency === 'STAT' ? 1 : Math.round(Number(req.body?.days));
  if (!Number.isFinite(days) || days < 1 || days > 90) return fail(res, 400, 'Enter the number of days (1 to 90)');
  const quantity = Math.round(Number(req.body?.quantity)) || Math.ceil(FREQ[frequency] * days);
  if (quantity < 1 || quantity > 500) return fail(res, 400, 'Check the quantity');
  return { c, drug, frequency, days, quantity, dose: clean(req.body?.dose, 60) || `1 ${drug.unit}`, route: clean(req.body?.route, 30) || drug.route, instructions: clean(req.body?.instructions, 300) || null };
}

// The check on its own, so the doctor sees warnings before saving.
router.post('/patients/:id/medicines/check', requireModule('orders'), wrap(async (req, res) => {
  const r = await readPrescription(req, res);
  if (!r) return;
  res.json({ warnings: await checkPrescription(r.c.patient_id, r.drug), quantity: r.quantity, price: r.drug.price });
}));

router.post('/patients/:id/medicines', requireModule('orders'), wrap(async (req, res) => {
  const r = await readPrescription(req, res);
  if (!r) return;
  const warnings = await checkPrescription(r.c.patient_id, r.drug);
  const reason = clean(req.body?.overrideReason, 300);
  if (warnings.length && reason.length < 5) return res.status(409).json({ error: 'Basil found a risk with this prescription. Change it, or give a reason to go ahead.', warnings });
  const m = await one(
    `INSERT INTO medication_orders (patient_id, admission_id, drug_code, dose, route, frequency, days, quantity, instructions, status, warnings, override_reason, ordered_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending',$10,$11,$12) RETURNING id`,
    [r.c.patient_id, r.c.id || null, r.drug.code, r.dose, r.route, r.frequency, r.days, r.quantity, r.instructions, JSON.stringify(warnings), warnings.length ? reason : null, req.user.uid]);
  await audit(req, 'med.prescribe', 'patient', r.c.patient_id, { drug: r.drug.code, quantity: r.quantity, warnings: warnings.map((w) => w.code), override: warnings.length ? reason : null, outcome: 'saved' });
  await emitEvent({ type: 'med.prescribed', module: 'Pharmacy', summary: `${r.drug.name} ${r.drug.strength} prescribed for ${r.c.name}${warnings.length ? ' (warning overridden)' : ''}`,
    entity: 'medication_order', entityId: m.id, patientId: r.c.patient_id, buildingId: r.c.building_id,
    payload: { orderId: m.id, drug: r.drug.code, overridden: warnings.length > 0, topWarning: warnings[0]?.message || null, level: warnings[0]?.level || null } });
  res.status(201).json({ id: m.id, warnings });
}));

router.post('/medicines/:id/stop', requireModule('orders'), wrap(async (req, res) => {
  const m = await one(`SELECT m.*, d.name, p.name AS patient FROM medication_orders m JOIN drugs d ON d.code=m.drug_code JOIN patients p ON p.id=m.patient_id WHERE m.id=$1`, [Number(req.params.id)]);
  if (!m) return fail(res, 404, 'Prescription not found');
  const c = await current(m.patient_id);
  if (!(await treats(req.user, c))) return fail(res, 403, 'Only the treating doctor can stop this medicine');
  if (m.status === 'stopped') return fail(res, 409, 'Already stopped');
  await one(`UPDATE medication_orders SET status='stopped', stopped_by=$2, stopped_at=now() WHERE id=$1 RETURNING id`, [m.id, req.user.uid]);
  await audit(req, 'med.stop', 'medication_order', m.id, { drug: m.drug_code, wasDispensed: m.status === 'dispensed', outcome: 'saved' });
  await emitEvent({ type: 'med.stopped', module: 'Pharmacy', summary: `${m.name} stopped for ${m.patient}`, entity: 'medication_order', entityId: m.id, patientId: m.patient_id });
  res.json({ ok: true });
}));

export default router;
