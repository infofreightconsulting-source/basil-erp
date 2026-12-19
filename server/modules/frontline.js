// Screens for the people who keep the hospital moving but had none: housekeeping (beds), the lab technician
// (samples and results), the theatre coordinator (the day's list) and gate guards (incidents sent by the security
// supervisor). Every action is a normal event, so the AI monitor, patient messages and dashboards react as they do
// to anything else. In the demo the simulator still does what nobody has done after its delay; people come first.
import { Router } from 'express';
import { one, many, q } from '../db.js';
import { requireModule, requireAnyModule, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { emitEvent } from '../events.js';
import { LAB_TESTS, LAB_DP, labFlag, round } from '../lib/clinical.js';

const fail = (res, code, error) => res.status(code).json({ error });
const mins = (t) => (t ? Math.round((Date.now() - new Date(t).getTime()) / 60000) : null);

// ---------- Housekeeping ----------
export const housekeeping = Router();
housekeeping.use(requireModule('housekeeping'));

housekeeping.get('/beds', wrap(async (req, res) => {
  const rows = await many(`SELECT b.id, b.code, b.status, b.status_since, b.cleaning_started_at, w.name AS ward, w.kind, bl.name AS building, s.name AS cleaner
      FROM beds b JOIN wards w ON w.id=b.ward_id JOIN buildings bl ON bl.id=w.building_id LEFT JOIN staff s ON s.id=b.cleaning_by
     WHERE b.status='cleaning' ORDER BY (w.kind IN ('icu','hdu','picu','nicu','er')) DESC, b.status_since`);
  const done = await many(`SELECT e.created_at, e.summary, e.payload->>'minutes' AS minutes, e.payload->>'by' AS by FROM events e
     WHERE e.type='bed.ready' AND e.created_at >= now() - interval '12 hours' ORDER BY e.id DESC LIMIT 12`);
  const stats = await one(`SELECT count(*)::int AS n, round(avg((payload->>'minutes')::numeric))::int AS avg FROM events
     WHERE type='bed.ready' AND payload ? 'minutes' AND created_at >= ((now() AT TIME ZONE 'Asia/Kolkata')::date::timestamp AT TIME ZONE 'Asia/Kolkata')`);
  const waiting = await one(`SELECT count(*)::int AS n FROM admissions WHERE status='admitted' AND bed_id IS NULL`);
  res.json({
    beds: rows.map((b) => ({ ...b, waitingMin: mins(b.status_since), inProgress: !!b.cleaning_started_at, cleaningMin: mins(b.cleaning_started_at), critical: ['icu', 'hdu', 'picu', 'nicu', 'er'].includes(b.kind) })),
    done, today: stats, patientsWithoutBed: waiting.n, target: 45,
  });
}));

housekeeping.post('/beds/:id/start', wrap(async (req, res) => {
  const b = await one(`UPDATE beds SET cleaning_started_at=now(), cleaning_by=$2 WHERE id=$1 AND status='cleaning' AND cleaning_started_at IS NULL RETURNING id, code, ward_id`, [Number(req.params.id), req.user.staffId]);
  if (!b) return fail(res, 409, 'This bed is not waiting to be cleaned, or cleaning has already started');
  const w = await one('SELECT name, building_id FROM wards WHERE id=$1', [b.ward_id]);
  await audit(req, 'bed.cleaning_started', 'bed', b.id, { outcome: 'saved' });
  await emitEvent({ type: 'bed.cleaning', module: 'Housekeeping', summary: `${req.user.name} started cleaning bed ${b.code} — ${w.name}`, entity: 'bed', entityId: b.id, buildingId: w.building_id });
  res.json({ ok: true });
}));

housekeeping.post('/beds/:id/ready', wrap(async (req, res) => {
  const b = await one(`UPDATE beds x SET status='vacant', status_since=now(), cleaning_started_at=NULL, cleaning_by=NULL FROM (SELECT id, status_since FROM beds WHERE id=$1 AND status='cleaning') o
     WHERE x.id=o.id RETURNING x.id, x.code, x.ward_id, round(extract(epoch FROM now() - o.status_since)/60)::int AS minutes`, [Number(req.params.id)]);
  if (!b) return fail(res, 409, 'This bed is not waiting to be cleaned');
  const w = await one('SELECT name, building_id FROM wards WHERE id=$1', [b.ward_id]);
  await audit(req, 'bed.ready', 'bed', b.id, { minutes: b.minutes, outcome: 'saved' });
  await q(`UPDATE alerts SET status='resolved', closed_at=now(), outcome_note='Bed cleaned and marked ready', closed_by='Housekeeping' WHERE dedupe_key=$1 AND status='open'`, [`ops.bed:${b.id}`]).catch(() => {});
  await emitEvent({ type: 'bed.ready', module: 'Housekeeping', summary: `Bed ${b.code} cleaned and ready — ${w.name}`, entity: 'bed', entityId: b.id, buildingId: w.building_id, payload: { minutes: b.minutes, by: req.user.name } });
  res.json({ ok: true, minutes: b.minutes });
}));

// ---------- Laboratory (technician) ----------
export const lab = Router();
lab.use(requireModule('lab'));

const LAB_ROW = `SELECT o.id, o.test_code, o.priority, o.status, o.ordered_at, o.collected_at, p.id AS patient_id, p.name, p.uhid, p.gender,
    date_part('year', age(p.dob))::int AS age, w.name AS ward, b.code AS bed, s.name AS doctor
  FROM lab_orders o JOIN patients p ON p.id=o.patient_id LEFT JOIN admissions a ON a.id=o.admission_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
  LEFT JOIN users u ON u.id=o.ordered_by LEFT JOIN staff s ON s.id=u.staff_id`;

lab.get('/worklist', wrap(async (req, res) => {
  const stage = req.query.stage === 'result' ? 'collected' : 'ordered';
  const rows = await many(`${LAB_ROW} WHERE o.status=$1 ORDER BY (o.priority='urgent') DESC, COALESCE(o.collected_at, o.ordered_at) LIMIT 60`, [stage]);
  const counts = await one(`SELECT count(*) FILTER (WHERE status='ordered')::int AS to_collect, count(*) FILTER (WHERE status='collected')::int AS to_result,
      count(*) FILTER (WHERE status IN ('ordered','collected') AND priority='urgent')::int AS urgent,
      count(*) FILTER (WHERE status='resulted' AND resulted_at >= ((now() AT TIME ZONE 'Asia/Kolkata')::date::timestamp AT TIME ZONE 'Asia/Kolkata'))::int AS resulted_today FROM lab_orders`);
  const recent = await many(`SELECT l.test_name, l.value, l.unit, l.flag, l.resulted_at, p.id AS patient_id, p.name FROM lab_results l JOIN patients p ON p.id=l.patient_id
      WHERE l.resulted_at >= now() - interval '6 hours' ORDER BY l.resulted_at DESC LIMIT 12`);
  res.json({
    stage: req.query.stage === 'result' ? 'result' : 'collect', counts, recent,
    rows: rows.map((r) => { const t = LAB_TESTS[r.test_code] || {}; return { ...r, test: t.name || r.test_code, unit: t.unit, low: t.low, high: t.high, waitingMin: mins(r.collected_at || r.ordered_at) }; }),
  });
}));

lab.post('/orders/:id/collect', wrap(async (req, res) => {
  const o = await one(`UPDATE lab_orders SET status='collected', collected_at=now(), collected_by=$2 WHERE id=$1 AND status='ordered' RETURNING id, patient_id, test_code`, [Number(req.params.id), req.user.uid]);
  if (!o) return fail(res, 409, 'This sample has already been collected');
  const p = await one('SELECT name FROM patients WHERE id=$1', [o.patient_id]);
  await audit(req, 'lab.collect', 'lab_order', o.id, { outcome: 'saved' });
  await emitEvent({ type: 'lab.collected', module: 'Laboratory', summary: `Sample collected from ${p.name}: ${LAB_TESTS[o.test_code]?.name || o.test_code}`, entity: 'patient', entityId: o.patient_id, patientId: o.patient_id });
  res.json({ ok: true });
}));

// The technician enters the value; Basil flags it against the reference range and the AI monitor takes it from there.
lab.post('/orders/:id/result', wrap(async (req, res) => {
  const v = Number(req.body?.value);
  const o = await one(`SELECT o.*, p.name FROM lab_orders o JOIN patients p ON p.id=o.patient_id WHERE o.id=$1`, [Number(req.params.id)]);
  if (!o) return fail(res, 404, 'Order not found');
  if (o.status !== 'collected') return fail(res, 409, o.status === 'ordered' ? 'Collect the sample first' : 'This test already has a result');
  const t = LAB_TESTS[o.test_code];
  if (!Number.isFinite(v) || v < 0 || v > (t.critHigh || t.high) * 20) return fail(res, 400, `Enter a number in ${t.unit}`);
  const value = round(v, LAB_DP[o.test_code]);
  const flag = labFlag(o.test_code, value);
  const r = await one(`INSERT INTO lab_results (patient_id, admission_id, test_code, test_name, value, unit, ref_low, ref_high, flag, resulted_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now()) RETURNING id`, [o.patient_id, o.admission_id, o.test_code, t.name, value, t.unit, t.low, t.high, flag]);
  const upd = await one(`UPDATE lab_orders SET status='resulted', resulted_at=now(), result_id=$2, resulted_by=$3 WHERE id=$1 AND status='collected' RETURNING id`, [o.id, r.id, req.user.uid]);
  if (!upd) return fail(res, 409, 'This test already has a result');
  await audit(req, 'lab.result', 'lab_order', o.id, { flag, outcome: 'saved' });
  await emitEvent({ type: 'lab.result', module: 'Laboratory', summary: `${t.name} resulted for ${o.name}: ${value} ${t.unit}${flag !== 'normal' ? ` (${flag})` : ''}`,
    entity: 'lab_result', entityId: r.id, patientId: o.patient_id, payload: { labId: r.id, code: o.test_code, value, flag, orderId: o.id, by: req.user.name } });
  res.json({ ok: true, flag, value });
}));

// ---------- Operation theatre (coordinator) ----------
export const theatre = Router();
theatre.use(requireModule('theatre'));
const DAY = `((now() AT TIME ZONE 'Asia/Kolkata')::date::timestamp AT TIME ZONE 'Asia/Kolkata')`;

theatre.get('/list', wrap(async (req, res) => {
  const rows = await many(`SELECT c.id, c.procedure, c.status, c.scheduled_at, c.started_at, c.ended_at, r.id AS room_id, r.name AS room, p.id AS patient_id, p.name AS patient, s.name AS surgeon
      FROM ot_cases c JOIN ot_rooms r ON r.id=c.ot_room_id JOIN patients p ON p.id=c.patient_id JOIN staff s ON s.id=c.surgeon_id
     WHERE c.scheduled_at >= ${DAY} AND c.scheduled_at < ${DAY} + interval '1 day' ORDER BY r.name, c.scheduled_at`);
  const rooms = [];
  for (const c of rows) {
    let room = rooms.find((x) => x.id === c.room_id);
    if (!room) rooms.push(room = { id: c.room_id, name: c.room, cases: [] });
    room.cases.push({ ...c, lateMin: ['scheduled', 'delayed'].includes(c.status) ? Math.max(0, mins(c.scheduled_at)) : null, runningMin: c.status === 'in_progress' ? mins(c.started_at) : null });
  }
  const count = (s) => rows.filter((c) => s.includes(c.status)).length;
  res.json({ rooms, counts: { total: rows.length, done: count(['done']), running: count(['in_progress']), waiting: count(['scheduled', 'delayed']), late: rows.filter((c) => ['scheduled', 'delayed'].includes(c.status) && mins(c.scheduled_at) > 30).length } });
}));

async function otStep(req, res, from, to, type, verb) {
  const c = await one(`UPDATE ot_cases SET status=$2, ${to === 'in_progress' ? 'started_at' : 'ended_at'}=now() WHERE id=$1 AND status = ANY($3) RETURNING id, procedure, ot_room_id, patient_id`, [Number(req.params.id), to, from]);
  if (!c) return fail(res, 409, to === 'in_progress' ? 'This case is not waiting to start' : 'This case is not running');
  const room = await one('SELECT name, building_id FROM ot_rooms WHERE id=$1', [c.ot_room_id]);
  await audit(req, `ot.${verb}`, 'ot_case', c.id, { outcome: 'saved' });
  if (to === 'in_progress') await q(`UPDATE alerts SET status='resolved', closed_at=now(), outcome_note='Case started', closed_by='Theatre' WHERE dedupe_key=$1 AND status='open'`, [`ops.ot:${c.id}`]).catch(() => {});
  await emitEvent({ type, module: 'Operation theatre', summary: `${room.name}: ${c.procedure} ${verb === 'start' ? 'started' : 'completed'}`, entity: 'ot_case', entityId: c.id, patientId: c.patient_id, buildingId: room.building_id, payload: { by: req.user.name } });
  res.json({ ok: true });
}
theatre.post('/cases/:id/start', wrap((req, res) => otStep(req, res, ['scheduled', 'delayed'], 'in_progress', 'ot.started', 'start')));
theatre.post('/cases/:id/finish', wrap((req, res) => otStep(req, res, ['in_progress'], 'done', 'ot.completed', 'finish')));

// ---------- Security: supervisor sends a guard; the guard goes and reports ----------
export const guard = Router();
guard.use(requireAnyModule(['guard', 'access']));
const isSupervisor = (u) => ['security', 'admin', 'coo', 'ceo', 'cio'].includes(u.role);

guard.get('/tasks', wrap(async (req, res) => {
  const mine = req.user.role === 'guard';
  const rows = await many(`SELECT t.*, s.name AS guard FROM guard_tasks t LEFT JOIN staff s ON s.id=t.guard_staff_id
     WHERE (t.status <> 'resolved' OR t.resolved_at > now() - interval '12 hours') ${mine ? 'AND (t.guard_staff_id=$1 OR t.guard_staff_id IS NULL)' : ''}
     ORDER BY t.status='resolved', t.created_at DESC LIMIT 40`, mine ? [req.user.staffId] : []);
  const guards = isSupervisor(req.user) ? await many(`SELECT s.id, s.name, (SELECT count(*) FROM guard_tasks t WHERE t.guard_staff_id=s.id AND t.status <> 'resolved')::int AS open
     FROM staff s LEFT JOIN users u ON u.staff_id=s.id WHERE s.active AND (s.role_code='guard' OR (s.role_code='security' AND (u.role_code IS NULL OR u.role_code <> 'security')))
     ORDER BY (s.role_code='guard') DESC, open, s.name LIMIT 30`) : [];
  const alerts = isSupervisor(req.user) ? await many(`SELECT a.id, a.title, a.severity, a.created_at, a.explanation FROM alerts a
     WHERE a.category='security' AND a.rule <> 'sec.login_repeat' AND a.status='open' AND NOT EXISTS (SELECT 1 FROM guard_tasks t WHERE t.alert_id=a.id AND t.status <> 'resolved')
     ORDER BY a.created_at DESC LIMIT 10`) : [];
  res.json({ tasks: rows.map((t) => ({ ...t, ageMin: mins(t.created_at) })), guards, alerts, supervisor: isSupervisor(req.user) });
}));

guard.post('/tasks', wrap(async (req, res) => {
  if (!isSupervisor(req.user)) return fail(res, 403, 'Only the security supervisor can send a guard');
  const alertId = req.body?.alertId ? Number(req.body.alertId) : null;
  const a = alertId ? await one(`SELECT id, title FROM alerts WHERE id=$1 AND category='security'`, [alertId]) : null;
  const title = a?.title || String(req.body?.title || '').trim().slice(0, 160);
  if (!title) return fail(res, 400, 'Say what the guard should check');
  const g = req.body?.guardId ? await one(`SELECT id, name FROM staff WHERE id=$1 AND role_code IN ('guard','security')`, [Number(req.body.guardId)]) : null;
  const t = await one(`INSERT INTO guard_tasks (alert_id, title, place, note, guard_staff_id, sent_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [a?.id || null, title, String(req.body?.place || '').slice(0, 120) || null, String(req.body?.note || '').slice(0, 300) || null, g?.id || null, req.user.name]);
  if (a) await q(`UPDATE alerts SET ack_at=COALESCE(ack_at, now()), ack_by=COALESCE(ack_by, $2) WHERE id=$1 AND status='open'`, [a.id, req.user.name]).catch(() => {});
  await audit(req, 'security.dispatch', 'guard_task', t.id, { alertId: a?.id || null, guard: g?.name || 'any guard', outcome: 'saved' });
  await emitEvent({ type: 'security.dispatched', module: 'Access control', summary: `${req.user.name} sent ${g?.name || 'a guard'} to: ${title}`, entity: 'guard_task', entityId: t.id, payload: { guardId: g?.id || null } });
  res.status(201).json({ id: t.id });
}));

async function guardStep(req, res, to) {
  const t = await one(`SELECT * FROM guard_tasks WHERE id=$1`, [Number(req.params.id)]);
  if (!t) return fail(res, 404, 'Task not found');
  if (req.user.role === 'guard' && t.guard_staff_id && t.guard_staff_id !== req.user.staffId) return fail(res, 403, 'This task was sent to another guard');
  if (to === 'on_way' && t.status !== 'sent') return fail(res, 409, 'Already on the way');
  if (to === 'resolved' && t.status === 'resolved') return fail(res, 409, 'Already resolved');
  const outcome = to === 'resolved' ? String(req.body?.outcome || '').trim().slice(0, 300) : null;
  if (to === 'resolved' && !outcome) return fail(res, 400, 'Say what you found');
  await q(`UPDATE guard_tasks SET status=$2, guard_staff_id=COALESCE(guard_staff_id, $3), ${to === 'on_way' ? 'on_way_at' : 'resolved_at'}=now(), outcome=COALESCE($4, outcome) WHERE id=$1`, [t.id, to, req.user.staffId, outcome]);
  if (to === 'resolved' && t.alert_id) await q(`UPDATE alerts SET status='resolved', closed_at=now(), outcome_note=$2, closed_by=$3 WHERE id=$1 AND status='open'`, [t.alert_id, `Guard: ${outcome}`, req.user.name]).catch(() => {});
  await audit(req, to === 'on_way' ? 'security.on_way' : 'security.resolved', 'guard_task', t.id, { outcome: 'saved' });
  await emitEvent({ type: to === 'on_way' ? 'security.on_way' : 'security.resolved', module: 'Access control',
    summary: to === 'on_way' ? `${req.user.name} is on the way: ${t.title}` : `${req.user.name} resolved: ${t.title} — ${outcome}`, entity: 'guard_task', entityId: t.id });
  res.json({ ok: true });
}
guard.post('/tasks/:id/on-way', wrap((req, res) => guardStep(req, res, 'on_way')));
guard.post('/tasks/:id/resolve', wrap((req, res) => guardStep(req, res, 'resolved')));
