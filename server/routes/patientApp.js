// The patient app's API. Patients (and family members) sign in with an OTP sent to their phone, then see only
// the records of the people on their account. Every booking and step is put on the hospital's event stream,
// so staff screens, the AI monitor and management dashboards see it within a second.
import { Router } from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { one, many, q, pool } from '../db.js';
import { wrap } from '../auth.js';
import { audit } from '../audit.js';
import { emitEvent } from '../events.js';
import { chargesFor } from '../billing.js';
import { istDateStr, istParts } from '../lib/time.js';
import {
  sessionsOn, sessionOf, worksSession, roomFor, doctorInfo, sessionQueue, TOKENS_PER_SESSION, ageOf, hm, sendToPatient,
} from '../patient/core.js';

const router = Router();
const fail = (res, code, error) => res.status(code).json({ error });
const clean = (s, max = 80) => String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const money = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const RELATIONS = ['Self', 'Spouse', 'Father', 'Mother', 'Son', 'Daughter', 'Brother', 'Sister', 'Grandparent', 'Other'];

// Audit entries for patient-app actions name the phone (masked) rather than a staff user.
const actor = (req) => ({ ...req, user: { uid: null, username: `patient:${String(req.patient?.phone || req.body?.phone || '').replace(/^(\d{2})\d{5}/, '$1•••••')}`, role: 'patient' } });

// ---------- sign-in ----------
const otpTries = new Map();
router.post('/otp', wrap(async (req, res) => {
  const phone = String(req.body?.phone || '').replace(/\D/g, '').slice(-10);
  if (!/^[6-9]\d{9}$/.test(phone)) return fail(res, 400, 'Enter your 10-digit mobile number');
  const recent = (otpTries.get(phone) || []).filter((t) => Date.now() - t < 10 * 60000);
  if (recent.length >= 5) return fail(res, 429, 'Too many codes requested. Try again in 10 minutes.');
  otpTries.set(phone, [...recent, Date.now()]);
  const code = String(crypto.randomInt(100000, 1000000));
  await q(`INSERT INTO patient_otps (phone, code, expires_at, attempts) VALUES ($1,$2, now() + interval '5 minutes', 0)
           ON CONFLICT (phone) DO UPDATE SET code=EXCLUDED.code, expires_at=EXCLUDED.expires_at, attempts=0`, [phone, sha(code)]);
  await audit(actor(req), 'patient.otp_sent', 'patient_account', null, {});
  // In the demo there is no SMS gateway: the code is shown on screen, clearly labelled.
  res.json({ sent: true, ...(config.demo ? { demoCode: code } : {}) });
}));

router.post('/verify', wrap(async (req, res) => {
  const phone = String(req.body?.phone || '').replace(/\D/g, '').slice(-10);
  const code = String(req.body?.code || '').replace(/\D/g, '');
  const o = await one('SELECT * FROM patient_otps WHERE phone=$1', [phone]);
  if (!o || new Date(o.expires_at) < new Date()) return fail(res, 400, 'The code has expired. Ask for a new one.');
  if (o.attempts >= 5) return fail(res, 429, 'Too many wrong codes. Ask for a new one.');
  if (sha(code) !== o.code) {
    await q('UPDATE patient_otps SET attempts=attempts+1 WHERE phone=$1', [phone]);
    return fail(res, 400, 'That code is not right. Check the message and try again.');
  }
  await q('DELETE FROM patient_otps WHERE phone=$1', [phone]);
  let acct = await one('SELECT * FROM patient_accounts WHERE phone=$1', [phone]);
  const isNew = !acct;
  if (!acct) acct = await one(`INSERT INTO patient_accounts (phone, name) VALUES ($1,'') RETURNING *`, [phone]);
  const token = jwt.sign({ aid: acct.id, phone }, config.patientSecret, { expiresIn: '30d' });
  req.patient = { aid: acct.id, phone };
  await audit(actor(req), 'patient.login', 'patient_account', acct.id, { isNew });
  if (isNew) {
    await emitEvent({ type: 'patient.app_signup', module: 'Patient app', summary: 'A new patient signed up on the Basil app', entity: 'patient_account', entityId: acct.id });
  }
  res.json({ token, isNew });
}));

// Everything below needs a patient session.
router.use((req, res, next) => {
  try {
    req.patient = jwt.verify((req.headers.authorization || '').replace(/^Bearer /, ''), config.patientSecret);
    next();
  } catch {
    fail(res, 401, 'Please sign in again');
  }
});

const members = (aid) => many(
  `SELECT p.id, p.name, p.uhid, p.gender, p.dob, p.phone, p.payer, p.insurer, m.relation
     FROM account_members m JOIN patients p ON p.id=m.patient_id WHERE m.account_id=$1 ORDER BY (m.relation='Self') DESC, m.added_at`, [aid]);
const isMember = async (aid, patientId) => !!(await one('SELECT 1 FROM account_members WHERE account_id=$1 AND patient_id=$2', [aid, patientId]));
// "3:40–3:55 pm": a 15-minute window, written short so it fits a phone.
const span = (from) => {
  const a = hm(from); const b = hm(new Date(from.getTime() + 15 * 60000));
  const [ta, sa] = a.split(' '); const [, sb] = b.split(' ');
  return sa === sb ? `${ta}–${b}` : `${a}–${b}`;
};
const myVisit = (aid, id) => one(
  `SELECT v.*, v.visit_date::text AS vdate, p.name AS patient_name, p.uhid FROM op_visits v JOIN patients p ON p.id=v.patient_id
    WHERE v.id=$1 AND v.source='app' AND (v.account_id=$2 OR v.patient_id IN (SELECT patient_id FROM account_members WHERE account_id=$2))`, [id, aid]);

router.get('/me', wrap(async (req, res) => {
  const { aid } = req.patient;
  const acct = await one('SELECT id, phone, name, travel_minutes, language FROM patient_accounts WHERE id=$1', [aid]);
  if (!acct) return fail(res, 401, 'Please sign in again');
  const mem = await members(aid);
  const ids = mem.map((m) => m.id);
  const linkable = await many(
    `SELECT id, name, uhid, gender, dob FROM patients WHERE phone=$1 AND NOT (id = ANY($2::int[])) ORDER BY created_at DESC LIMIT 5`, [acct.phone, ids]);
  const visits = ids.length ? await many(
    `SELECT v.id, v.patient_id, v.token_no, v.status, v.visit_date::text AS visit_date, v.session, v.visit_type, v.doctor_id, s.name AS doctor, d.name AS department, p.name AS patient_name
       FROM op_visits v JOIN staff s ON s.id=v.doctor_id JOIN departments d ON d.id=v.department_id JOIN patients p ON p.id=v.patient_id
      WHERE v.source='app' AND v.patient_id = ANY($1::int[]) AND v.status IN ('booked','waiting','in_consult','done')
        AND v.visit_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date
      ORDER BY CASE v.status WHEN 'in_consult' THEN 0 WHEN 'waiting' THEN 1 WHEN 'booked' THEN 2 ELSE 3 END, v.visit_date, v.token_no LIMIT 6`, [ids]) : [];
  for (const v of visits) v.sessionLabel = sessionOf(v.visit_date, v.session)?.label || v.session;
  const admissions = ids.length ? await many(
    `SELECT a.id, a.patient_id, p.name AS patient_name, w.name AS ward, b.code AS bed, a.admitted_at, a.discharge_ordered_at
       FROM admissions a JOIN patients p ON p.id=a.patient_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
      WHERE a.status='admitted' AND a.patient_id = ANY($1::int[])`, [ids]) : [];
  const unread = (await one('SELECT count(*)::int AS n FROM patient_inbox WHERE account_id=$1 AND read_at IS NULL', [aid])).n;
  const hospital = await one('SELECT name, city FROM hospital');
  res.json({
    account: { ...acct, phoneMasked: acct.phone.replace(/^(\d{2})\d{5}/, '$1•••••') },
    members: mem.map((m) => ({ id: m.id, name: m.name, uhid: m.uhid, relation: m.relation, gender: m.gender, age: ageOf(m.dob), payer: m.payer, insurer: m.insurer,
      admission: admissions.find((a) => a.patient_id === m.id) || null })),
    linkable: linkable.map((p) => ({ id: p.id, name: p.name, uhid: p.uhid, age: ageOf(p.dob) })),
    visits, admissions, unread, hospital, demo: config.demo,
    help: { ambulance: '108', emergency: '040 4000 0108', reception: '040 4000 0100', address: `${hospital?.name || 'Hospital'}, ${hospital?.city || ''}`, note: 'Demo numbers, except 108 (national ambulance).' },
  });
}));

router.patch('/me', wrap(async (req, res) => {
  const b = req.body || {};
  const travel = b.travelMinutes == null ? null : Math.max(5, Math.min(240, Number(b.travelMinutes) || 30));
  const lang = ['English', 'Telugu', 'Hindi', 'Urdu'].includes(b.language) ? b.language : null;
  await q(`UPDATE patient_accounts SET travel_minutes=COALESCE($2, travel_minutes), language=COALESCE($3, language) WHERE id=$1`, [req.patient.aid, travel, lang]);
  res.json({ ok: true });
}));

// Add yourself or a family member: a full hospital record with a UHID, the same one reception would create.
router.post('/members', wrap(async (req, res) => {
  const b = req.body || {};
  const name = clean(b.name);
  const gender = ['M', 'F', 'O'].includes(b.gender) ? b.gender : null;
  const relation = RELATIONS.includes(b.relation) ? b.relation : 'Other';
  const city = clean(b.city, 60) || 'Hyderabad';
  const age = Number(b.age);
  if (name.length < 3) return fail(res, 400, 'Enter the full name');
  if (!gender) return fail(res, 400, 'Choose male, female or other');
  if (!Number.isFinite(age) || age < 0 || age > 110 || b.age === '') return fail(res, 400, 'Enter the age in years');
  const { aid, phone } = req.patient;
  if (relation === 'Self' && (await one(`SELECT 1 FROM account_members WHERE account_id=$1 AND relation='Self'`, [aid]))) return fail(res, 400, 'You are already on this account. Choose the family relation.');
  const p = istParts();
  const dob = `${p.y - Math.floor(age)}-07-01`;
  const client = await pool.connect();
  let id; let uhid;
  try {
    await client.query('BEGIN');
    id = (await client.query(`SELECT nextval(pg_get_serial_sequence('patients','id'))::int AS id`)).rows[0].id;
    uhid = `BSL${String(id).padStart(7, '0')}`;
    await client.query(`INSERT INTO patients (id, uhid, name, gender, dob, phone, city, payer, language, synthetic) VALUES ($1,$2,$3,$4,$5,$6,$7,'cash','English',true)`,
      [id, uhid, name, gender, dob, phone, city]);
    await client.query(`INSERT INTO account_members (account_id, patient_id, relation) VALUES ($1,$2,$3)`, [aid, id, relation]);
    if (relation === 'Self') await client.query(`UPDATE patient_accounts SET name=$2 WHERE id=$1`, [aid, name]);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  await audit(actor(req), 'patient.register', 'patient', id, { uhid, via: 'patient app', relation });
  await emitEvent({ type: 'patient.registered', module: 'Patient app', summary: `New patient registered from the app — ${uhid}`, entity: 'patient', entityId: id, patientId: id, payload: { channel: 'app' } });
  res.status(201).json({ id, uhid });
}));

router.post('/members/link', wrap(async (req, res) => {
  const pid = Number(req.body?.patientId);
  const relation = RELATIONS.includes(req.body?.relation) ? req.body.relation : 'Self';
  const p = await one('SELECT id, name, uhid FROM patients WHERE id=$1 AND phone=$2', [pid, req.patient.phone]);
  if (!p) return fail(res, 404, 'That record is not registered with your number');
  await q(`INSERT INTO account_members (account_id, patient_id, relation) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [req.patient.aid, p.id, relation]);
  if (relation === 'Self') await q(`UPDATE patient_accounts SET name=$2 WHERE id=$1 AND name=''`, [req.patient.aid, p.name]);
  await audit(actor(req), 'patient.link', 'patient', p.id, { uhid: p.uhid });
  res.json({ ok: true });
}));

// ---------- booking ----------
router.get('/specialities', wrap(async (req, res) => {
  res.json(await many(
    `SELECT d.id, d.name, d.opd_fee AS fee, b.name AS building, count(s.id)::int AS doctors,
            (SELECT max(v.visit_at) FROM op_visits v WHERE v.department_id=d.id AND v.account_id=$1) AS last_visit
       FROM departments d JOIN buildings b ON b.id=d.building_id JOIN staff s ON s.department_id=d.id AND s.role_code='doctor' AND s.active
      WHERE d.has_opd GROUP BY d.id, b.name ORDER BY d.name`, [req.patient.aid]));
}));

router.get('/doctors', wrap(async (req, res) => {
  const dept = Number(req.query.dept);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : istDateStr();
  const off = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${istDateStr()}T12:00:00Z`)) / 86400000);
  if (off < 0 || off > 7) return fail(res, 400, 'Choose a day in the next week');
  const docs = await many(
    `SELECT s.id, date_part('year', age(now(), s.joined_on))::int AS years,
            EXISTS (SELECT 1 FROM op_visits v WHERE v.doctor_id=s.id AND v.patient_id IN (SELECT patient_id FROM account_members WHERE account_id=$2)) AS seen_before
       FROM staff s WHERE s.department_id=$1 AND s.role_code='doctor' AND s.active
      ORDER BY (s.emp_code LIKE 'DEMO-%') DESC, s.name LIMIT 8`, [dept, req.patient.aid]);
  const travel = (await one('SELECT travel_minutes FROM patient_accounts WHERE id=$1', [req.patient.aid]))?.travel_minutes || 30;
  const sessions = sessionsOn(date);
  const counts = await many(
    `SELECT doctor_id, session, count(*)::int AS n FROM op_visits WHERE source='app' AND visit_date=$1 AND status <> 'cancelled' AND doctor_id = ANY($2::int[]) GROUP BY 1,2`,
    [date, docs.map((d) => d.id)]);
  const out = [];
  for (const { id, years, seen_before: seenBefore } of docs) {
    const d = await doctorInfo(id);
    if (!d) continue;
    const room = roomFor(d);
    out.push({
      id: d.id, name: d.name, designation: d.designation, department: d.department, fee: d.fee, room: room.label,
      sessions: sessions.map((s) => {
        const booked = counts.find((c) => c.doctor_id === d.id && c.session === s.key)?.n || 0;
        const works = worksSession(d.id, date, s.key);
        const open = works && s.endAt.getTime() - Date.now() > 20 * 60000 && booked < TOKENS_PER_SESSION;
        const est = new Date(Math.max(Date.now(), s.startAt.getTime()) + booked * (config.demo ? 3 : 10) * 60000);
        // Can the patient get here in time? Travel plus 10 minutes to check in, from now.
        const earliest = Date.now() + (travel + 10) * 60000;
        // Feasible when there is still session time left after the patient can arrive; the window starts no earlier than that.
        const feasible = open && s.endAt.getTime() - 20 * 60000 > earliest;
        const winFrom = new Date(Math.max(est.getTime(), earliest));
        return { key: s.key, label: s.label, demo: s.demo, start: hm(s.startAt), end: hm(s.endAt), works, open, left: TOKENS_PER_SESSION - booked, approx: hm(est),
          window: span(winFrom), feasible, tooSoon: open && !feasible };
      }),
    });
    const last = out[out.length - 1];
    last.years = years; last.seenBefore = seenBefore;
    const sug = last.sessions.find((x) => x.open && x.feasible) || last.sessions.find((x) => x.open);
    last.suggested = sug ? { key: sug.key, why: sug.feasible ? 'Earliest session you can reach in time' : 'Earliest open session' } : null;
  }
  res.json({ date, travel, doctors: out });
}));

// One booking: token, paid bill and receipt, then the event that tells everyone. Used by the app and by the
// demo story on the staff journey screen.
export async function createBooking({ aid, pid, d, date, s, mode = 'upi', visitType = 'new', channel = 'app', fee = null, reason = null, billId = null, fromId = null }) {
  d = { ...d, fee: fee ?? d.fee };
  const p = await one('SELECT id, name, payer FROM patients WHERE id=$1', [pid]);
  const client = await pool.connect();
  let visit;
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', [d.id, Number(date.replace(/-/g, '')) % 2000000000]);
    const n = (await client.query(`SELECT count(*)::int AS n, COALESCE(max(token_no),0)+1 AS t FROM op_visits WHERE source='app' AND doctor_id=$1 AND visit_date=$2 AND session=$3 AND status <> 'cancelled'`, [d.id, date, s.key])).rows[0];
    if (n.n >= TOKENS_PER_SESSION) throw Object.assign(new Error('That session just filled up. Choose another.'), { status: 409 });
    const ref = `BK${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const bill = billId ? { id: billId } : (await client.query(`INSERT INTO bills (bill_no, patient_id, category, department_id, amount, paid, payer, created_at, status, created_by)
        VALUES ($1,$2,'op',$3,$4,$4,'cash',now(),'final',NULL) RETURNING id, bill_no`, [`APP${Date.now().toString(36).toUpperCase()}${crypto.randomInt(10, 99)}`, pid, d.department_id, d.fee])).rows[0];
    if (!billId) {
      await client.query(`INSERT INTO bill_items (bill_id, kind, label, qty, rate, amount) VALUES ($1,'consultation',$2,1,$3,$3)`, [bill.id, `Consultation — ${d.department} (${d.name})${visitType === 'followup' ? ', follow-up' : ''}`, d.fee]);
      if (d.fee > 0) await client.query(`INSERT INTO payments (bill_id, amount, mode, reference, received_by) VALUES ($1,$2,$3,$4,0)`, [bill.id, d.fee, mode, `${mode.toUpperCase()}-${ref}`]);
    }
    visit = (await client.query(
      `INSERT INTO op_visits (patient_id, department_id, doctor_id, visit_at, token_no, status, fee, source, account_id, visit_date, session, visit_type, booking_ref, bill_id, booked_at, reason, rescheduled_from)
       VALUES ($1,$2,$3,$4,$5,'booked',$6,'app',$7,$8,$9,$10,$11,$12,now(),$13,$14) RETURNING id, token_no`,
      [pid, d.department_id, d.id, new Date(Math.max(s.startAt.getTime(), Date.now())), n.t, d.fee, aid, date, s.key, visitType, ref, bill.id, reason, fromId])).rows[0];
    if (fromId) await client.query(`UPDATE op_visits SET status='cancelled', rescheduled_to=$2 WHERE id=$1`, [fromId, visit.id]);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  if (fromId) return visit;
  await emitEvent({
    type: 'op.booked', module: 'Patient app', summary: `${p.name} booked token ${visit.token_no} with ${d.name} (${d.department}), ${s.label.toLowerCase()} — paid ${money(d.fee)} by ${mode.toUpperCase()}`,
    entity: 'op_visit', entityId: visit.id, patientId: pid, buildingId: d.building_id,
    payload: { channel, doctorId: d.id, date, session: s.key, token: visit.token_no, amount: d.fee, accountId: aid },
  });
  return visit;
}

// Price for this patient and doctor: a follow-up within 14 days of a visit to the same doctor is half price.
async function quote(pid, d) {
  const last = await one(`SELECT visit_at FROM op_visits WHERE patient_id=$1 AND doctor_id=$2 AND status='done' AND visit_at > now() - interval '14 days' ORDER BY visit_at DESC LIMIT 1`, [pid, d.id]);
  return { fee: last ? Math.round(d.fee / 2) : d.fee, full: d.fee, followup: !!last, lastVisit: last?.visit_at || null };
}
router.get('/quote', wrap(async (req, res) => {
  const pid = Number(req.query.patientId);
  if (!(await isMember(req.patient.aid, pid))) return fail(res, 403, 'Choose someone on your account');
  const d = await doctorInfo(Number(req.query.doctorId));
  if (!d) return fail(res, 404, 'Doctor not found');
  res.json(await quote(pid, d));
}));

router.post('/book', wrap(async (req, res) => {
  const b = req.body || {};
  const { aid } = req.patient;
  const pid = Number(b.patientId);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : null;
  const visitType = ['new', 'followup'].includes(b.visitType) ? b.visitType : 'new';
  const mode = ['upi', 'card'].includes(b.payMethod) ? b.payMethod : 'upi';
  if (!(await isMember(aid, pid))) return fail(res, 403, 'Choose someone on your account');
  if (await one(`SELECT 1 FROM admissions WHERE patient_id=$1 AND status='admitted'`, [pid])) {
    return fail(res, 409, 'This person is admitted. Ask the ward care team for another specialist instead of booking a token.');
  }
  const d = await doctorInfo(Number(b.doctorId));
  if (!d || !date) return fail(res, 400, 'Choose a doctor and a day');
  const s = sessionOf(date, b.session);
  if (!s || !worksSession(d.id, date, s.key) || s.endAt.getTime() - Date.now() < 20 * 60000) return fail(res, 400, 'That session is not open for booking. Choose another.');
  if (await one(`SELECT 1 FROM op_visits WHERE source='app' AND patient_id=$1 AND doctor_id=$2 AND visit_date=$3 AND status NOT IN ('cancelled','done','no_show')`, [pid, d.id, date])) {
    return fail(res, 409, 'This person already has a token with this doctor on that day');
  }
  let visit;
  try {
    const q2 = await quote(pid, d);
    visit = await createBooking({ aid, pid, d, date, s, mode, visitType: q2.followup ? 'followup' : visitType, fee: q2.fee, reason: clean(b.reason, 300) || null });
  } catch (e) {
    if (e.status) return fail(res, e.status, e.message);
    throw e;
  }
  await audit(actor(req), 'op.book', 'op_visit', visit.id, { via: 'patient app', token: visit.token_no, fee: d.fee });
  res.status(201).json({ id: visit.id, token: visit.token_no });
}));

// ---------- one visit, live ----------
router.get('/visits/:id', wrap(async (req, res) => {
  const { aid } = req.patient;
  const v = await myVisit(aid, Number(req.params.id));
  if (!v) return fail(res, 404, 'Visit not found');
  const d = await doctorInfo(v.doctor_id);
  const acct = await one('SELECT travel_minutes FROM patient_accounts WHERE id=$1', [aid]);
  const date = v.vdate;
  const qd = await sessionQueue(v.doctor_id, date, v.session);
  const me = qd.waiting.find((r) => r.id === v.id);
  const since = v.booked_at || v.visit_at;
  const [vitals, meds, labs, bill, feedback] = await Promise.all([
    one(`SELECT hr, sbp, dbp, spo2, temp, recorded_at FROM vitals WHERE patient_id=$1 AND recorded_at >= $2 ORDER BY recorded_at DESC LIMIT 1`, [v.patient_id, since]),
    many(`SELECT m.id, d.name, d.strength, m.dose, m.frequency, m.days, m.quantity, m.status, m.ordered_at, m.dispensed_at
            FROM medication_orders m JOIN drugs d ON d.code=m.drug_code WHERE m.patient_id=$1 AND m.admission_id IS NULL AND m.ordered_at >= $2 ORDER BY m.ordered_at`, [v.patient_id, since]),
    many(`SELECT o.id, c.name, o.status, o.ordered_at, o.resulted_at, r.value, r.unit, r.ref_low, r.ref_high, r.flag
            FROM lab_orders o JOIN test_catalogue c ON c.code=o.test_code LEFT JOIN lab_results r ON r.id=o.result_id
           WHERE o.patient_id=$1 AND o.admission_id IS NULL AND o.ordered_at >= $2 ORDER BY o.ordered_at`, [v.patient_id, since]),
    v.bill_id ? one(`SELECT b.bill_no, b.amount, b.paid, b.status, (SELECT mode FROM payments WHERE bill_id=b.id ORDER BY id LIMIT 1) AS mode FROM bills b WHERE b.id=$1`, [v.bill_id]) : null,
    one('SELECT rating, comment FROM visit_feedback WHERE op_visit_id=$1', [v.id]),
  ]);
  await audit(actor(req), 'patient.view', 'op_visit', v.id, { via: 'patient app' });
  const room = roomFor(d);
  const travel = acct?.travel_minutes || 30;
  res.json({
    visit: {
      id: v.id, token: v.token_no, status: v.status, patient: v.patient_name, uhid: v.uhid, date, sessionLabel: qd.session?.label || v.session, visitType: v.visit_type,
      doctor: d.name, designation: d.designation, department: d.department, room, ref: v.booking_ref,
      onTheWay: !!v.on_the_way_at, checkedInAt: v.checked_in_at, calledAt: v.called_at, doneAt: v.done_at, reason: v.reason, fee: v.fee,
      bookedAt: v.booked_at, onTheWayAt: v.on_the_way_at, rescheduledTo: v.rescheduled_to, rescheduledFrom: v.rescheduled_from,
    },
    live: ['booked', 'waiting', 'in_consult'].includes(v.status) ? {
      inConsult: v.status === 'in_consult', ahead: me?.ahead ?? 0, estAt: me?.estAt || null, estTime: me ? hm(me.estAt) : null,
      leaveBy: me ? hm(new Date(new Date(me.estAt).getTime() - (travel + 10) * 60000)) : null,
      leaveNow: !!me && me.estMinutes <= travel + 10 && v.status === 'booked', travelMinutes: travel,
      // The estimate is a window, not a promise; if the patient cannot reach it from home, say so and offer choices.
      window: me ? span(new Date(me.estAt)) : null,
      arriveBy: me ? hm(new Date(new Date(me.estAt).getTime() - 10 * 60000)) : null,
      cannotMakeIt: !!me && v.status === 'booked' && !v.on_the_way_at && !v.late_at && me.estMinutes < travel + 10 - 5 && v.vdate === istDateStr(),
      sessionStarted: !!qd.session && Date.now() >= qd.session.startAt.getTime(),
      updatedAt: new Date().toISOString(),
      serving: qd.current ? qd.current.token_no : null, done: qd.done, total: qd.total,
      lateMinutes: v.late_minutes || null,
    } : null,
    vitals, meds, labs: labs.map((l) => ({ ...l, value: l.value == null ? null : Number(l.value), ref_low: l.ref_low == null ? null : Number(l.ref_low), ref_high: l.ref_high == null ? null : Number(l.ref_high) })),
    bill, feedback,
  });
}));

const step = (type) => wrap(async (req, res) => {
  const { aid } = req.patient;
  const v = await myVisit(aid, Number(req.params.id));
  if (!v) return fail(res, 404, 'Visit not found');
  const d = await doctorInfo(v.doctor_id);
  if (type === 'on_the_way') {
    if (v.status !== 'booked') return fail(res, 400, 'You are already checked in');
    await q('UPDATE op_visits SET on_the_way_at=now() WHERE id=$1', [v.id]);
    await emitEvent({ type: 'op.on_the_way', module: 'Patient app', summary: `${v.patient_name} (token ${v.token_no}, ${d.name}) is on the way`, entity: 'op_visit', entityId: v.id, patientId: v.patient_id, buildingId: d.building_id, payload: { channel: 'app' } });
  } else if (type === 'arrived') {
    if (v.status !== 'booked') return fail(res, 400, 'You are already checked in');
    const date = istDateStr();
    if (v.vdate !== date) return fail(res, 400, 'Check-in opens on the day of your visit');
    await q(`UPDATE op_visits SET status='waiting', checked_in_at=now(), visit_at=now() WHERE id=$1`, [v.id]);
    await emitEvent({ type: 'op.checkin', module: 'Patient app', summary: `${v.patient_name} checked in by scanning the entrance QR — token ${v.token_no}, ${d.name}`, entity: 'op_visit', entityId: v.id, patientId: v.patient_id, buildingId: d.building_id, payload: { channel: 'app', token: v.token_no, doctorId: d.id } });
  } else if (type === 'cancel') {
    if (v.status !== 'booked') return fail(res, 400, 'Only a booking that has not started can be cancelled');
    await q(`UPDATE op_visits SET status='cancelled' WHERE id=$1`, [v.id]);
    if (v.bill_id) await q(`UPDATE bills SET status='refunded', paid=0 WHERE id=$1`, [v.bill_id]);
    await emitEvent({ type: 'op.cancelled', module: 'Patient app', summary: `${v.patient_name} cancelled token ${v.token_no} with ${d.name}; ${money(v.fee)} refunded`, entity: 'op_visit', entityId: v.id, patientId: v.patient_id, buildingId: d.building_id, payload: { channel: 'app', amount: v.fee } });
  } else if (type === 'feedback') {
    const rating = Math.round(Number(req.body?.rating));
    if (!(rating >= 1 && rating <= 5)) return fail(res, 400, 'Choose 1 to 5 stars');
    if (v.status !== 'done') return fail(res, 400, 'Feedback opens after the consultation');
    const comment = clean(req.body?.comment, 500) || null;
    await q(`INSERT INTO visit_feedback (op_visit_id, account_id, rating, comment) VALUES ($1,$2,$3,$4) ON CONFLICT (op_visit_id) DO NOTHING`, [v.id, aid, rating, comment]);
    await emitEvent({ type: 'feedback.received', module: 'Patient app', summary: `${rating}-star feedback for ${d.department} (${d.name})${comment ? `: “${comment.slice(0, 80)}”` : ''}`, entity: 'op_visit', entityId: v.id, patientId: v.patient_id, payload: { channel: 'app', rating, doctorId: d.id } });
  }
  await audit(actor(req), `op.${type}`, 'op_visit', v.id, { via: 'patient app' });
  res.json({ ok: true });
});
router.post('/visits/:id/on-the-way', step('on_the_way'));
router.post('/visits/:id/arrived', step('arrived'));
router.post('/visits/:id/cancel', step('cancel'));
router.post('/visits/:id/feedback', step('feedback'));

// Running late: the desk is told, the token is kept for a grace period (policy shown to the patient).
router.post('/visits/:id/late', wrap(async (req, res) => {
  const v = await myVisit(req.patient.aid, Number(req.params.id));
  if (!v) return fail(res, 404, 'Visit not found');
  if (v.status !== 'booked') return fail(res, 400, 'You are already checked in');
  const minutes = [10, 20, 30, 45].includes(Number(req.body?.minutes)) ? Number(req.body.minutes) : 20;
  await q(`UPDATE op_visits SET late_minutes=$2, late_at=now(), on_the_way_at=COALESCE(on_the_way_at, now()) WHERE id=$1`, [v.id, minutes]);
  const d = await doctorInfo(v.doctor_id);
  await emitEvent({ type: 'op.running_late', module: 'Patient app', summary: `${v.patient_name} (token ${v.token_no}, ${d.name}) is running about ${minutes} minutes late`, entity: 'op_visit', entityId: v.id, patientId: v.patient_id, buildingId: d.building_id, payload: { minutes } });
  await audit(actor(req), 'op.running_late', 'op_visit', v.id, { via: 'patient app', minutes });
  res.json({ ok: true });
}));

// Other sessions this doctor has open in the next three days, for rescheduling.
router.get('/visits/:id/options', wrap(async (req, res) => {
  const v = await myVisit(req.patient.aid, Number(req.params.id));
  if (!v) return fail(res, 404, 'Visit not found');
  const out = [];
  for (let k = 0; k < 4 && out.length < 6; k++) {
    const date = istDateStr(new Date(Date.now() + k * 86400000));
    const counts = await many(`SELECT session, count(*)::int AS n FROM op_visits WHERE source='app' AND doctor_id=$1 AND visit_date=$2 AND status <> 'cancelled' GROUP BY 1`, [v.doctor_id, date]);
    for (const s of sessionsOn(date)) {
      if (date === v.vdate && s.key === v.session) continue;
      if (s.demo || !worksSession(v.doctor_id, date, s.key) || s.endAt.getTime() - Date.now() < 60 * 60000) continue;
      const booked = counts.find((c) => c.session === s.key)?.n || 0;
      if (booked >= TOKENS_PER_SESSION) continue;
      out.push({ date, session: s.key, label: s.label, from: hm(new Date(Math.max(Date.now(), s.startAt.getTime()) + booked * 10 * 60000)), left: TOKENS_PER_SESSION - booked });
    }
  }
  res.json(out.slice(0, 6));
}));

// Move a booking to another session: the new token is made first, the old one released after, and the payment carries over.
router.post('/visits/:id/reschedule', wrap(async (req, res) => {
  const v = await myVisit(req.patient.aid, Number(req.params.id));
  if (!v) return fail(res, 404, 'Visit not found');
  if (v.status !== 'booked') return fail(res, 400, 'Only a booking that has not started can be moved');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.body?.date || '') ? req.body.date : null;
  const s = date && sessionOf(date, req.body?.session);
  if (!s || s.demo || !worksSession(v.doctor_id, date, s.key)) return fail(res, 400, 'Choose one of the sessions shown');
  const d = await doctorInfo(v.doctor_id);
  let nv;
  try {
    nv = await createBooking({ aid: v.account_id || req.patient.aid, pid: v.patient_id, d, date, s, visitType: v.visit_type, fee: v.fee, reason: v.reason, billId: v.bill_id, fromId: v.id });
  } catch (e) {
    if (e.status) return fail(res, e.status, e.message);
    throw e;
  }
  await audit(actor(req), 'op.reschedule', 'op_visit', v.id, { via: 'patient app', to: nv.id });
  await emitEvent({ type: 'op.rescheduled', module: 'Patient app', summary: `${v.patient_name} moved token ${v.token_no} with ${d.name} to ${s.label.toLowerCase()} on ${date}, token ${nv.token_no}`,
    entity: 'op_visit', entityId: v.id, patientId: v.patient_id, buildingId: d.building_id, payload: { newId: nv.id, date, session: s.key } });
  res.json({ id: nv.id, token: nv.token_no });
}));

// The receipt for a visit: items, payment and booking details, for printing or saving as PDF.
router.get('/visits/:id/receipt', wrap(async (req, res) => {
  const v = await myVisit(req.patient.aid, Number(req.params.id));
  if (!v || !v.bill_id) return fail(res, 404, 'Receipt not found');
  const d = await doctorInfo(v.doctor_id);
  const [bill, items, pay, hosp] = await Promise.all([
    one(`SELECT bill_no, amount, paid, status, created_at FROM bills WHERE id=$1`, [v.bill_id]),
    many(`SELECT label, qty, rate, amount FROM bill_items WHERE bill_id=$1`, [v.bill_id]),
    many(`SELECT amount, mode, reference, received_at FROM payments WHERE bill_id=$1 ORDER BY id`, [v.bill_id]),
    one('SELECT name, city FROM hospital'),
  ]);
  await audit(actor(req), 'bill.view', 'op_visit', v.id, { via: 'patient app' });
  res.json({ hospital: hosp, bill, items, payments: pay, visit: { token: v.token_no, ref: v.booking_ref, date: v.vdate, session: sessionOf(v.vdate, v.session)?.label || v.session, patient: v.patient_name, uhid: v.uhid, doctor: d.name, department: d.department, room: roomFor(d).label } });
}));

// A family asks for another specialist for someone already admitted: it goes to the treating doctor, not a token queue.
router.post('/consult-requests', wrap(async (req, res) => {
  const pid = Number(req.body?.patientId);
  if (!(await isMember(req.patient.aid, pid))) return fail(res, 403, 'Choose someone on your account');
  const a = await one(`SELECT id FROM admissions WHERE patient_id=$1 AND status='admitted'`, [pid]);
  if (!a) return fail(res, 400, 'This person is not admitted');
  const dep = await one(`SELECT id, name FROM departments WHERE id=$1`, [Number(req.body?.departmentId)]);
  if (!dep) return fail(res, 400, 'Choose a speciality');
  if (await one(`SELECT 1 FROM consult_requests WHERE admission_id=$1 AND department_id=$2 AND status='requested'`, [a.id, dep.id])) return fail(res, 409, 'This request is already with the care team');
  const r = await one(`INSERT INTO consult_requests (account_id, patient_id, admission_id, department_id, note) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [req.patient.aid, pid, a.id, dep.id, clean(req.body?.note, 400) || null]);
  const p = await one('SELECT name FROM patients WHERE id=$1', [pid]);
  await audit(actor(req), 'ip.consult_request', 'admission', a.id, { via: 'patient app', department: dep.name });
  await emitEvent({ type: 'ip.consult_requested', module: 'Patient app', summary: `Family of ${p.name} asked for a ${dep.name} opinion`, entity: 'consult_request', entityId: r.id, patientId: pid, payload: { admissionId: a.id, departmentId: dep.id } });
  res.status(201).json({ id: r.id });
}));

// "Not sure which department?" A plain keyword guide, not a diagnosis. Danger signs go to emergency first.
const RED_FLAGS = [
  [/chest (pain|tightness|pressure)|heart attack/i, 'Chest pain'], [/(can'?t|cannot|difficult|hard to) breath|breathless|gasping/i, 'Difficulty breathing'],
  [/face (droop|drooping)|slurred speech|weakness (on|of) one side|stroke|sudden (numb|weak)/i, 'Signs of a stroke'], [/unconscious|fainted and|not waking|seizure|fits/i, 'Loss of consciousness or a seizure'],
  [/heavy bleeding|bleeding a lot|vomiting blood|blood in vomit/i, 'Heavy bleeding'], [/suicid|kill myself|end my life/i, 'Thoughts of self-harm'],
  [/severe (burn|injury)|accident|fracture with/i, 'A serious injury'],
];
const GUIDE = [
  [/fever|cough|cold|body ache|weakness|tired|diabetes|sugar|bp|blood pressure|thyroid/i, ['General Medicine', 'Endocrinology']],
  [/palpitation|heart|chest discomfort on walking|swelling (of|in) (the )?legs/i, ['Cardiology']], [/headache|migraine|giddiness|dizz|numb|tingl|memory/i, ['Neurology']],
  [/knee|back pain|joint|shoulder|bone|sprain|neck pain/i, ['Orthopaedics', 'Rheumatology']], [/stomach|acidity|gas|vomit|loose motion|diarr|constipat|liver|jaundice/i, ['Gastroenterology']],
  [/skin|rash|itch|acne|hair fall/i, ['Dermatology']], [/ear|nose|throat|sinus|tonsil|hearing/i, ['ENT']], [/eye|vision|blurred|red eye/i, ['Ophthalmology']],
  [/pregnan|period|menstru|pcos|white discharge/i, ['Obstetrics & Gynaecology', 'Fertility & IVF']], [/child|baby|my son|my daughter|infant/i, ['Paediatrics']],
  [/kidney|urine|burning while passing|stone/i, ['Urology', 'Nephrology']], [/breath|asthma|wheez|cough for weeks|snoring/i, ['Pulmonology']],
  [/tooth|teeth|gum|dental/i, ['Dental Sciences']], [/anxiety|sleep|depress|stress|mood/i, ['Psychiatry']], [/lump|cancer|tumou?r/i, ['Medical Oncology', 'Surgical Oncology']],
];
router.post('/guide', wrap(async (req, res) => {
  const text = clean(req.body?.text, 400);
  if (text.length < 3) return fail(res, 400, 'Tell us a little about the problem');
  const flag = RED_FLAGS.find(([re]) => re.test(text));
  if (flag) return res.json({ emergency: true, reason: flag[1] });
  const names = [...new Set(GUIDE.filter(([re]) => re.test(text)).flatMap(([, n]) => n))].slice(0, 3);
  const deps = names.length ? await many(`SELECT id, name FROM departments WHERE name = ANY($1) AND has_opd`, [names]) : [];
  const ordered = names.map((n) => deps.find((d) => d.name === n)).filter(Boolean);
  if (!ordered.length) ordered.push(await one(`SELECT id, name FROM departments WHERE name='General Medicine'`));
  res.json({ emergency: false, suggestions: ordered.map((d, i) => ({ ...d, why: i === 0 && !names.length ? 'A general physician can examine you first and refer you if needed.' : `Often the right place for what you described.` })) });
}));

// ---------- records of one family member ----------
router.get('/records/:patientId', wrap(async (req, res) => {
  const pid = Number(req.params.patientId);
  if (!(await isMember(req.patient.aid, pid))) return fail(res, 404, 'Not found');
  const [visits, results, meds, bills, scans] = await Promise.all([
    many(`SELECT v.id, v.visit_at, v.status, v.source, s.name AS doctor, d.name AS department FROM op_visits v JOIN staff s ON s.id=v.doctor_id JOIN departments d ON d.id=v.department_id
           WHERE v.patient_id=$1 AND v.status IN ('done','waiting','in_consult','booked') ORDER BY v.visit_at DESC LIMIT 20`, [pid]),
    many(`SELECT id, test_name, value, unit, ref_low, ref_high, flag, resulted_at FROM lab_results WHERE patient_id=$1 ORDER BY resulted_at DESC LIMIT 40`, [pid]),
    many(`SELECT m.id, d.name, d.strength, m.dose, m.frequency, m.days, m.status, m.ordered_at FROM medication_orders m JOIN drugs d ON d.code=m.drug_code WHERE m.patient_id=$1 ORDER BY m.ordered_at DESC LIMIT 30`, [pid]),
    many(`SELECT b.id, b.bill_no, b.category, b.amount, b.paid, b.status, b.created_at, d.name AS department FROM bills b LEFT JOIN departments d ON d.id=b.department_id WHERE b.patient_id=$1 ORDER BY b.created_at DESC LIMIT 20`, [pid]),
    many(`SELECT o.id, c.name, o.status, o.ordered_at, o.reported_at, o.impression, o.findings, o.critical, o.room FROM imaging_orders o JOIN imaging_catalogue c ON c.code=o.code
           WHERE o.patient_id=$1 AND o.status <> 'cancelled' ORDER BY o.ordered_at DESC LIMIT 20`, [pid]),
  ]);
  const { criticalWordIn } = await import('../modules/radiology.js');
  await audit(actor(req), 'patient.view', 'patient', pid, { via: 'patient app' });
  // A critical scan report reaches the family through the doctor, not as text on a phone.
  const scanRows = scans.map((o) => {
    const held = o.status === 'reported' && (o.critical || criticalWordIn(`${o.impression} ${o.findings}`));
    return { id: o.id, name: o.name, status: o.status, at: o.reported_at || o.ordered_at, room: o.room, impression: o.status === 'reported' && !held ? o.impression : null, withDoctor: !!held };
  });
  res.json({ visits, results: results.map((r) => ({ ...r, value: Number(r.value), ref_low: Number(r.ref_low), ref_high: Number(r.ref_high) })), meds, bills, scans: scanRows });
}));

// ---------- a family member in hospital ----------
router.get('/admissions/:id', wrap(async (req, res) => {
  const a = await one(
    `SELECT a.*, p.name, p.uhid, p.payer, p.insurer, w.name AS ward, b.code AS bed, s.name AS doctor, d.name AS department, bl.amount AS bill_amount, bl.paid AS bill_paid, bl.bill_no
       FROM admissions a JOIN patients p ON p.id=a.patient_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
       JOIN staff s ON s.id=a.doctor_id JOIN departments d ON d.id=a.department_id LEFT JOIN bills bl ON bl.id=a.final_bill_id
      WHERE a.id=$1 AND a.patient_id IN (SELECT patient_id FROM account_members WHERE account_id=$2)`, [Number(req.params.id), req.patient.aid]);
  if (!a) return fail(res, 404, 'Not found');
  const vit = await one(`SELECT news2, recorded_at FROM vitals WHERE patient_id=$1 ORDER BY recorded_at DESC LIMIT 1`, [a.patient_id]);
  const charges = a.status === 'admitted' && !a.final_bill_id ? await chargesFor(a.id) : null;
  const condition = !vit ? null : vit.news2 >= 7 ? 'Under close watch by the critical care team' : vit.news2 >= 5 ? 'Being monitored more often' : 'Stable';
  await audit(actor(req), 'patient.view', 'admission', a.id, { via: 'patient app' });
  const [requests, updates] = await Promise.all([
    many(`SELECT c.id, d.name AS department, c.note, c.status, c.created_at, c.decided_by, c.decision_note FROM consult_requests c JOIN departments d ON d.id=c.department_id WHERE c.admission_id=$1 ORDER BY c.created_at DESC`, [a.id]),
    many(`SELECT title, body, created_at FROM patient_inbox WHERE account_id=$1 AND patient_id=$2 ORDER BY created_at DESC LIMIT 6`, [req.patient.aid, a.patient_id]),
  ]);
  const stage = a.status === 'discharged' ? 4 : a.bill_no && a.bill_paid >= a.bill_amount ? 3 : a.bill_no ? 2 : a.discharge_ordered_at ? 1 : 0;
  res.json({
    id: a.id, name: a.name, uhid: a.uhid, ward: a.ward, bed: a.bed, doctor: a.doctor, department: a.department, admittedAt: a.admitted_at, status: a.status,
    condition, checkedAt: vit?.recorded_at || null, payer: a.payer, insurer: a.insurer,
    estimate: charges ? { total: charges.total, days: charges.days } : null,
    bill: a.bill_no ? { no: a.bill_no, amount: a.bill_amount, paid: a.bill_paid } : null,
    stage, stages: ['In care', 'Discharge planned', 'Final bill ready', 'Bill settled', 'Discharged'],
    patientId: a.patient_id, requests, updates,
    visiting: 'Visiting hours 4–7 pm. One attendant pass per patient; intensive care allows one visitor at a time.',
  });
}));

// ---------- messages (WhatsApp / SMS, simulated) ----------
router.get('/inbox', wrap(async (req, res) => {
  const params = [req.patient.aid];
  const conds = ['i.account_id=$1'];
  if (req.query.patient) { params.push(Number(req.query.patient)); conds.push(`i.patient_id=$${params.length}`); }
  const CATS = { visits: ['booked', 'booking', 'turn', 'done', 'visit', 'leave', 'checkin', 'vitals'], reports: ['lab', 'report'], medicines: ['rx', 'pharmacy'], bills: ['bill', 'payment'], stay: ['admission'] };
  if (CATS[req.query.cat]) { params.push(CATS[req.query.cat]); conds.push(`i.kind = ANY($${params.length})`); }
  if (req.query.unread === '1') conds.push('i.read_at IS NULL');
  res.json(await many(`SELECT i.id, i.kind, i.title, i.body, i.link, i.channel, i.created_at, i.read_at, i.patient_id, p.name AS patient
                         FROM patient_inbox i LEFT JOIN patients p ON p.id=i.patient_id WHERE ${conds.join(' AND ')} ORDER BY i.created_at DESC LIMIT 60`, params));
}));
router.post('/inbox/read', wrap(async (req, res) => {
  await q(`UPDATE patient_inbox SET read_at=now() WHERE account_id=$1 AND read_at IS NULL`, [req.patient.aid]);
  res.json({ ok: true });
}));

export default router;
export { sendToPatient };
