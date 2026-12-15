// Staff side of the patient app: the doctor's clinic queue, the front desk's appointment list, the waiting-hall
// display (token numbers only) and the live journey view. All of it reads the same tables the app writes.
import { Router } from 'express';
import { one, many, q } from '../db.js';
import { requireModule, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { emitEvent } from '../events.js';
import { istDateStr } from '../lib/time.js';
import { sessionQueue, sessionsOn, doctorInfo, roomFor, hm } from '../patient/core.js';
import { callVisit, completeVisit } from '../patient/flow.js';

const fail = (res, code, error) => res.status(code).json({ error });

// ---------- doctor: my clinic today ----------
export const clinic = Router();
clinic.use(requireModule('clinic'));

clinic.get('/today', wrap(async (req, res) => {
  const docId = req.user.staffId;
  const d = await doctorInfo(docId);
  if (!d) return res.json({ doctor: null, sessions: [] });
  const today = istDateStr();
  const out = [];
  for (const s of sessionsOn(today)) {
    const qd = await sessionQueue(docId, today, s.key);
    if (!qd.total && !(Date.now() >= s.startAt.getTime() && Date.now() < s.endAt.getTime())) continue;
    out.push({
      key: s.key, label: s.label, start: hm(s.startAt), end: hm(s.endAt), demo: s.demo,
      current: qd.current && { id: qd.current.id, token: qd.current.token_no, name: qd.current.name, uhid: qd.current.uhid, patientId: qd.current.patient_id, calledAt: qd.current.called_at },
      waiting: qd.waiting.map((r) => ({ id: r.id, token: r.token_no, name: r.name, uhid: r.uhid, patientId: r.patient_id, status: r.status, onTheWay: !!r.on_the_way_at, checkedInAt: r.checked_in_at, estTime: hm(r.estAt) })),
      done: qd.done, total: qd.total,
    });
  }
  const walkins = (await one(`SELECT count(*)::int AS n FROM op_visits WHERE doctor_id=$1 AND source <> 'app' AND status='waiting' AND visit_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`, [docId])).n;
  res.json({ doctor: { name: d.name, department: d.department, room: roomFor(d).label }, sessions: out, walkins });
}));

clinic.post('/visits/:id/call', wrap(async (req, res) => {
  const v = await one(`SELECT id, doctor_id, visit_date::text AS vdate, session FROM op_visits WHERE id=$1 AND source='app'`, [Number(req.params.id)]);
  if (!v || v.doctor_id !== req.user.staffId) return fail(res, 404, 'Not in your clinic');
  const qd = await sessionQueue(v.doctor_id, v.vdate, v.session);
  if (qd.current) return fail(res, 409, `Token ${qd.current.token_no} is still with you. Finish that consultation first.`);
  const done = await callVisit(v.id, 'doctor');
  if (!done) return fail(res, 409, 'This patient has not checked in yet');
  await audit(req, 'op.call', 'op_visit', v.id, {});
  res.json({ ok: true });
}));

clinic.post('/visits/:id/complete', wrap(async (req, res) => {
  const v = await one(`SELECT id, doctor_id FROM op_visits WHERE id=$1 AND source='app'`, [Number(req.params.id)]);
  if (!v || v.doctor_id !== req.user.staffId) return fail(res, 404, 'Not in your clinic');
  if (!(await completeVisit(v.id, 'doctor'))) return fail(res, 409, 'This consultation is not open');
  await audit(req, 'op.complete', 'op_visit', v.id, {});
  res.json({ ok: true });
}));

// ---------- front desk: today's app appointments ----------
export const appointments = Router();
appointments.use(requireModule('desk'));

appointments.get('/', wrap(async (req, res) => {
  const rows = await many(
    `SELECT v.id, v.token_no, v.status, v.session, v.on_the_way_at, v.checked_in_at, v.called_at, v.booked_at, v.patient_id,
            p.name, p.uhid, s.name AS doctor, d.name AS department
       FROM op_visits v JOIN patients p ON p.id=v.patient_id JOIN staff s ON s.id=v.doctor_id JOIN departments d ON d.id=v.department_id
      WHERE v.source='app' AND v.visit_date=(now() AT TIME ZONE 'Asia/Kolkata')::date AND v.status <> 'cancelled'
      ORDER BY CASE v.status WHEN 'booked' THEN 0 WHEN 'waiting' THEN 1 WHEN 'in_consult' THEN 2 ELSE 3 END, v.on_the_way_at DESC NULLS LAST, v.booked_at DESC LIMIT 200`);
  const c = (st) => rows.filter((r) => r.status === st).length;
  res.json({
    counts: { booked: c('booked'), onTheWay: rows.filter((r) => r.status === 'booked' && r.on_the_way_at).length, waiting: c('waiting'), inConsult: c('in_consult'), done: c('done') },
    rows: rows.map((r) => ({ ...r, stage: r.status === 'booked' ? (r.on_the_way_at ? 'On the way' : 'Booked') : r.status === 'waiting' ? 'Arrived' : r.status === 'in_consult' ? 'With the doctor' : 'Done' })),
  });
}));

appointments.post('/:id/checkin', wrap(async (req, res) => {
  const v = await one(`UPDATE op_visits SET status='waiting', checked_in_at=now(), visit_at=now() WHERE id=$1 AND source='app' AND status='booked' AND visit_date=(now() AT TIME ZONE 'Asia/Kolkata')::date
                       RETURNING id, patient_id, doctor_id, token_no`, [Number(req.params.id)]);
  if (!v) return fail(res, 409, 'This booking cannot be checked in now');
  const d = await doctorInfo(v.doctor_id);
  const p = await one('SELECT name FROM patients WHERE id=$1', [v.patient_id]);
  await audit(req, 'op.checkin', 'op_visit', v.id, { via: 'front desk' });
  await emitEvent({ type: 'op.checkin', module: 'Front office', summary: `${p.name} checked in at the front desk — token ${v.token_no}, ${d.name}`, entity: 'op_visit', entityId: v.id, patientId: v.patient_id, buildingId: d.building_id, payload: { channel: 'desk', token: v.token_no, doctorId: d.id } });
  res.json({ ok: true });
}));

// ---------- waiting-hall display (public, token numbers only) ----------
export const display = Router();
display.get('/', wrap(async (req, res) => {
  const block = String(req.query.block || '').toUpperCase().slice(0, 2);
  const today = istDateStr();
  const docs = await many(`SELECT DISTINCT v.doctor_id, v.session FROM op_visits v JOIN departments d ON d.id=v.department_id JOIN buildings b ON b.id=d.building_id
                            WHERE v.source='app' AND v.visit_date=$1 AND v.status <> 'cancelled' ${block ? 'AND b.code=$2' : ''}`, block ? [today, block] : [today]);
  const boards = [];
  for (const { doctor_id: id, session } of docs) {
    const s = sessionsOn(today).find((x) => x.key === session);
    if (!s || Date.now() > s.endAt.getTime()) continue;
    const qd = await sessionQueue(id, today, session);
    const d = await doctorInfo(id);
    boards.push({ doctorId: id, doctor: d.name, department: d.department, room: roomFor(d).label, serving: qd.current?.token_no || null,
      next: qd.waiting.filter((r) => r.status === 'waiting').slice(0, 4).map((r) => r.token_no), waiting: qd.waiting.filter((r) => r.status === 'waiting').length });
  }
  // A doctor with nobody waiting and nobody in the room adds nothing to the hall screen.
  for (let i = boards.length - 1; i >= 0; i--) if (!boards[i].serving && !boards[i].next.length) boards.splice(i, 1);
  boards.sort((a, b) => a.department.localeCompare(b.department));
  const hosp = await one('SELECT name FROM hospital');
  res.json({ hospital: hosp?.name, block: block || null, boards, at: new Date().toISOString() });
}));

// ---------- the journey, live: what the patient did, and where it went in the hospital ----------
export const journey = Router();
journey.use(requireModule('journey'));

const LANE = (t) => (t.startsWith('op.booked') || t.startsWith('op.cancel') || t === 'op.on_the_way' || t === 'op.leave_alert' || t === 'patient.app_signup' || t === 'feedback.received' ? 'Patient'
  : t === 'op.checkin' || t === 'patient.registered' ? 'Front desk'
    : t === 'op.vitals' ? 'Nursing'
      : t.startsWith('op.') ? 'Doctor'
        : t.startsWith('med.') || t.startsWith('stock.') ? 'Pharmacy'
          : t.startsWith('lab.') ? 'Laboratory'
            : t.startsWith('bill.') ? 'Billing'
              : t.startsWith('ip.') ? 'Wards' : 'Hospital');

journey.get('/feed', wrap(async (req, res) => {
  const evs = await many(
    `SELECT e.id, e.type, e.module, e.summary, e.patient_id, e.created_at, e.payload
       FROM events e
      WHERE e.created_at > now() - interval '3 hours'
        AND (e.patient_id IN (SELECT patient_id FROM account_members) OR e.type IN ('patient.app_signup'))
      ORDER BY e.id DESC LIMIT 60`);
  const ids = evs.map((e) => e.id);
  const staff = ids.length ? await many(
    `SELECT n.source_event_id AS id, r.name AS role, count(*)::int AS n, min(n.created_at) AS first_at
       FROM notifications n JOIN users u ON u.id=n.user_id JOIN roles r ON r.code=u.role_code
      WHERE n.source_event_id = ANY($1::bigint[]) GROUP BY 1,2`, [ids]) : [];
  const phones = ids.length ? await many(`SELECT source_event_id AS id, count(*)::int AS n, min(created_at) AS first_at FROM patient_inbox WHERE source_event_id = ANY($1::bigint[]) GROUP BY 1`, [ids]) : [];
  const pids = [...new Set(evs.map((e) => e.patient_id).filter(Boolean))];
  const alerts = pids.length ? await many(`SELECT patient_id, title, created_at FROM alerts WHERE patient_id = ANY($1::int[]) AND created_at > now() - interval '3 hours'`, [pids]) : [];
  res.json(evs.map((e) => {
    const st = staff.filter((s) => s.id === e.id);
    const ph = phones.find((p) => p.id === e.id);
    const times = [...st.map((s) => new Date(s.first_at).getTime()), ph ? new Date(ph.first_at).getTime() : null].filter(Boolean);
    return {
      id: e.id, type: e.type, lane: LANE(e.type), module: e.module, summary: e.summary, at: e.created_at,
      reached: [...(ph ? [{ who: 'Patient’s phone', n: ph.n }] : []), ...st.map((s) => ({ who: s.role, n: s.n }))],
      ai: alerts.filter((a) => a.patient_id === e.patient_id && new Date(a.created_at) - new Date(e.created_at) >= 0 && new Date(a.created_at) - new Date(e.created_at) < 15000).map((a) => a.title),
      ms: times.length ? Math.max(0, Math.min(...times) - new Date(e.created_at).getTime()) : null,
    };
  }));
}));
