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
import { startStory } from '../patient/story.js';
import { config } from '../config.js';
import { LAB_TESTS } from '../lib/clinical.js';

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
      waiting: qd.waiting.map((r) => ({ id: r.id, token: r.token_no, name: r.name, uhid: r.uhid, patientId: r.patient_id, status: r.status, onTheWay: !!r.on_the_way_at, checkedInAt: r.checked_in_at, estTime: hm(r.estAt), lateMinutes: r.late_minutes, reason: r.reason })),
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
    `SELECT v.id, v.token_no, v.status, v.session, v.on_the_way_at, v.checked_in_at, v.called_at, v.booked_at, v.patient_id, v.late_minutes,
            p.name, p.uhid, s.name AS doctor, d.name AS department
       FROM op_visits v JOIN patients p ON p.id=v.patient_id JOIN staff s ON s.id=v.doctor_id JOIN departments d ON d.id=v.department_id
      WHERE v.source='app' AND v.visit_date=(now() AT TIME ZONE 'Asia/Kolkata')::date AND v.status <> 'cancelled'
      ORDER BY CASE v.status WHEN 'booked' THEN 0 WHEN 'waiting' THEN 1 WHEN 'in_consult' THEN 2 ELSE 3 END, v.on_the_way_at DESC NULLS LAST, v.booked_at DESC LIMIT 200`);
  const c = (st) => rows.filter((r) => r.status === st).length;
  res.json({
    counts: { booked: c('booked'), onTheWay: rows.filter((r) => r.status === 'booked' && r.on_the_way_at).length, waiting: c('waiting'), inConsult: c('in_consult'), done: c('done') },
    rows: rows.map((r) => ({ ...r, stage: r.status === 'booked' ? (r.late_minutes ? 'Running late' : r.on_the_way_at ? 'On the way' : 'Booked') : r.status === 'waiting' ? 'Arrived' : r.status === 'in_consult' ? 'With the doctor' : 'Done' })),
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
    : t === 'op.vitals' || t.startsWith('vitals.') ? 'Nursing'
    : t.startsWith('alert.') ? 'AI monitor'
    : t.startsWith('rad.') ? 'Radiology'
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

// ---------- the full story: one patient from booking to monitoring, as an 8-step timeline ----------
journey.post('/story', wrap(async (req, res) => {
  try {
    const r = await startStory(req.user.username);
    await audit(req, 'demo.story_start', 'op_visit', r.visitId, { outcome: 'saved' });
    res.status(201).json(r);
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    throw e;
  }
}));

journey.get('/story', wrap(async (req, res) => {
  const st = await one(`SELECT * FROM demo_stories ORDER BY id DESC LIMIT 1`);
  if (!st) return res.json({ demo: config.demo, story: null });
  const evs = await many(`SELECT id, type, summary, payload, entity_id, created_at FROM events WHERE patient_id=$1 AND created_at >= $2 ORDER BY id`, [st.patient_id, st.started_at]);
  const v = await one(`SELECT v.token_no, v.fee, p.name, s.name AS doctor FROM op_visits v JOIN patients p ON p.id=v.patient_id JOIN staff s ON s.id=v.doctor_id WHERE v.id=$1`, [st.visit_id]);
  const first = (pred) => evs.find(pred) || null;
  const at = (e) => (e ? e.created_at : null);
  const hmS = (d) => new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
  const secs = (a, b) => (a && b ? Math.max(0, Math.round((new Date(b) - new Date(a)) / 1000)) : null);

  const booked = first((e) => e.type === 'op.booked' && e.entity_id === st.visit_id);
  const leave = first((e) => e.type === 'op.leave_alert');
  const checkin = first((e) => e.type === 'op.checkin' && e.entity_id === st.visit_id);
  const vit = first((e) => e.type === 'op.vitals');
  const called = first((e) => e.type === 'op.called');
  const done = first((e) => e.type === 'op.completed');
  const ordered = first((e) => e.type === 'lab.ordered');
  const results = evs.filter((e) => e.type === 'lab.result');
  const opResults = results.filter((e) => !st.admission_id || new Date(e.created_at) < new Date(evs.find((x) => x.type === 'ip.admit')?.created_at || 8.64e15));
  const alert = st.alert_id ? await one(`SELECT id, title, created_at, ack_at, ack_by FROM alerts WHERE id=$1`, [st.alert_id]) : null;
  const notified = alert ? await one(`SELECT min(n.created_at) AS at, string_agg(DISTINCT u.username, ', ') AS who FROM notifications n JOIN users u ON u.id=n.user_id JOIN events e ON e.id=n.source_event_id WHERE e.entity='alert' AND e.entity_id=$1`, [alert.id]) : null;
  const recall = first((e) => e.type === 'op.recall');
  const admit = first((e) => e.type === 'ip.admit');
  const rx = evs.filter((e) => e.type === 'med.prescribed' && admit && e.created_at >= admit.created_at);
  const disp = evs.filter((e) => e.type === 'med.dispensed' && admit && e.created_at >= admit.created_at);
  const ward = evs.filter((e) => e.type === 'vitals.recorded');
  const trend = await one(`SELECT title, created_at, ack_at, ack_by FROM alerts WHERE patient_id=$1 AND rule LIKE 'lab.trend.%' AND created_at >= $2 ORDER BY id LIMIT 1`, [st.patient_id, st.started_at]);
  const trops = results.filter((e) => e.payload?.code === 'TROP').map((e) => e.payload.value);
  const fmtR = (e) => `${LAB_TESTS[e.payload.code]?.name || e.payload.code} ${e.payload.value}${e.payload.flag !== 'normal' ? ` (${e.payload.flag})` : ''}`;
  const lastWard = ward[ward.length - 1]?.payload;

  const stages = [
    { key: 'book', at: at(booked), facts: booked ? [`Token ${v.token_no} with ${v.doctor}, paid ₹${Number(v.fee).toLocaleString('en-IN')}`, leave ? `“Time to leave” sent at ${hmS(leave.created_at)}` : null] : [] },
    { key: 'visit', at: at(checkin), facts: checkin ? ['Checked in by QR at the entrance', vit ? `Nurse’s checks in the record ${secs(checkin.created_at, vit.created_at)} s later` : null] : [] },
    { key: 'consult', at: at(called), facts: called ? [`Called to the room on the phone`, ordered ? 'Urgent tests went to the lab as the doctor ordered them' : null, done ? 'Consultation closed' : null] : [] },
    { key: 'lab', at: at(opResults[0]), facts: opResults.slice(0, 3).map(fmtR) },
    { key: 'action', at: alert ? alert.created_at : null, facts: alert ? [
      `AI flagged it ${secs(opResults.find((e) => e.payload?.code === 'TROP')?.created_at, alert.created_at) ?? 0} s after the result`,
      notified?.at ? `On the doctor’s phone in ${Math.max(0, Math.round((new Date(notified.at) - new Date(alert.created_at))))} ms` : null,
      alert.ack_at ? `${alert.ack_by} took it ${secs(alert.created_at, alert.ack_at)} s later` : 'Waiting for the doctor',
      recall ? 'Patient called back before leaving' : null] : [] },
    { key: 'admit', at: at(admit), facts: admit ? [admit.summary.replace(/^.*? admitted to /, ''), `${secs(recall?.created_at || alert?.ack_at, admit.created_at) ?? 0} s from decision to bed`] : [] },
    { key: 'treat', at: at(rx[0]), facts: rx.length ? [`${rx.length} medicines, each checked by the AI before saving`, disp.length ? `Sent up from pharmacy ${secs(rx[0].created_at, disp[0].created_at)} s later` : null] : [] },
    { key: 'monitor', at: at(ward[0]), facts: ward.length ? [
      lastWard ? `Latest: pulse ${lastWard.hr}, BP ${lastWard.sbp}/${lastWard.dbp}, NEWS2 ${lastWard.news2}` : null,
      trops.length > 1 ? `Troponin ${trops.join(' → ')} ng/L` : null,
      trend ? `AI: ${trend.title.split(' — ')[0]}${trend.ack_at ? ` → ${trend.ack_by}` : ''}` : null] : [] },
  ].map((x) => ({ ...x, facts: x.facts.filter(Boolean) }));
  res.json({ demo: config.demo, story: { id: st.id, patient: v.name, startedAt: st.started_at, endedAt: st.ended_at, stages } });
}));
