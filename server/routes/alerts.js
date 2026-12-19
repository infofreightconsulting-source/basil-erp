import { Router } from 'express';
import { one, many } from '../db.js';
import { requireModule, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { emitEvent } from '../events.js';
import { broadcast } from '../realtime.js';

const router = Router();

// Who sees which alerts. Management sees everything; everyone else sees what is routed to them.
export function visibility(user, params) {
  switch (user.role) {
    case 'admin': case 'ceo': case 'coo': case 'md': return 'TRUE';
    case 'cfo': return `a.category='revenue'`;
    case 'cio': return `a.category IN ('security','operations')`;
    case 'security': return `(a.category='security' AND a.rule <> 'sec.login_repeat')`;
    case 'housekeeping': return `a.route_role='housekeeping'`;
    case 'radiologist': case 'stores': case 'hr': case 'ot': return `a.route_role='${user.role}'`;
    case 'accounts': return `(a.route_role='accounts' OR a.category='revenue')`;
    case 'nurse': return `a.category='clinical'`;
    case 'doctor': params.push(user.staffId); return `(a.category='clinical' AND a.route_staff_id=$${params.length})`;
    default: return 'FALSE';
  }
}

const SEVERITY_ORDER = `CASE a.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END`;
const SORTS = {
  urgent: `CASE a.status WHEN 'open' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END, ${SEVERITY_ORDER}, a.created_at DESC`,
  newest: 'a.created_at DESC',
  oldest: 'a.created_at ASC',
  resolved: 'a.closed_at DESC NULLS LAST, a.created_at DESC',
  patient: 'p.name ASC NULLS LAST, a.created_at DESC',
};

// Everything except status, so tab counts and the list agree.
function filters(req, params) {
  const conds = [visibility(req.user, params)];
  const { category, severity, department, from, to, q } = req.query;
  if (category) { params.push(category); conds.push(`a.category=$${params.length}`); }
  if (severity) { params.push(severity); conds.push(`a.severity=$${params.length}`); }
  if (department) { params.push(Number(department)); conds.push(`COALESCE(adm.department_id, last_adm.department_id)=$${params.length}`); }
  if (from) { params.push(from); conds.push(`a.created_at >= ($${params.length}::date AT TIME ZONE 'Asia/Kolkata')`); }
  if (to) { params.push(to); conds.push(`a.created_at < (($${params.length}::date + 1) AT TIME ZONE 'Asia/Kolkata')`); }
  if (q && String(q).trim()) {
    params.push(`%${String(q).trim().toLowerCase()}%`);
    const n = params.length;
    conds.push(`(lower(p.name) LIKE $${n} OR lower(p.uhid) LIKE $${n} OR lower(a.title) LIKE $${n} OR lower(COALESCE(s.name,'')) LIKE $${n} OR lower(COALESCE(d.name,'')) LIKE $${n})`);
  }
  return conds;
}

const FROM = `
  FROM alerts a
  LEFT JOIN patients p ON p.id=a.patient_id
  LEFT JOIN staff s ON s.id=a.route_staff_id
  LEFT JOIN admissions adm ON adm.patient_id=a.patient_id AND adm.status='admitted'
  LEFT JOIN LATERAL (SELECT x.department_id, x.doctor_id FROM admissions x WHERE x.patient_id=a.patient_id ORDER BY x.admitted_at DESC LIMIT 1) last_adm ON true
  LEFT JOIN departments d ON d.id=COALESCE(adm.department_id, last_adm.department_id)
  LEFT JOIN staff doc ON doc.id=COALESCE(adm.doctor_id, last_adm.doctor_id)
  LEFT JOIN beds b ON b.id=adm.bed_id
  LEFT JOIN wards w ON w.id=b.ward_id`;

router.get('/', requireModule('alerts'), wrap(async (req, res) => {
  const params = [];
  const conds = filters(req, params);
  const status = req.query.status || 'open';
  const tabParams = [...params];
  if (status !== 'all') { params.push(status); conds.push(`a.status=$${params.length}`); }
  const sort = SORTS[req.query.sort] || SORTS.urgent;
  const size = Math.min(100, Math.max(5, Number(req.query.size) || 20));
  const page = Math.max(1, Number(req.query.page) || 1);
  const total = (await one(`SELECT count(*)::int AS n ${FROM} WHERE ${conds.join(' AND ')}`, params)).n;
  const rows = await many(
    `SELECT a.*, p.name AS patient_name, p.uhid, p.gender, date_part('year', age(p.dob))::int AS age,
            s.name AS route_staff_name, d.name AS department, doc.name AS doctor_name, b.code AS bed, w.name AS ward
     ${FROM} WHERE ${conds.join(' AND ')} ORDER BY ${sort} LIMIT ${size} OFFSET ${(page - 1) * size}`, params,
  );
  const tabs = await many(`SELECT a.status, count(*)::int AS n ${FROM} WHERE ${filters(req, []).join(' AND ')} GROUP BY a.status`, tabParams);
  const sParams = [];
  const severities = await many(
    `SELECT a.severity, count(*)::int AS n FROM alerts a WHERE a.status='open' AND ${visibility(req.user, sParams)} GROUP BY a.severity`, sParams,
  );
  res.json({ alerts: rows, total, page, size, tabs, counts: severities, updated: new Date() });
}));

// Counts for the notification bell: open alerts only, as this person is allowed to see them.
router.get('/summary', requireModule('alerts'), wrap(async (req, res) => {
  const params = [];
  const r = await one(
    `SELECT count(*) FILTER (WHERE a.severity='critical')::int AS critical, count(*)::int AS open
       FROM alerts a WHERE a.status='open' AND ${visibility(req.user, params)}`, params,
  );
  res.json(r);
}));

router.get('/departments', requireModule('alerts'), wrap(async (req, res) => {
  res.json(await many(`SELECT id, name FROM departments WHERE kind='clinical' ORDER BY name`));
}));

// How often staff acted on each kind of alert. This measures usefulness to staff, not diagnostic accuracy.
router.get('/learning', requireModule('alerts'), wrap(async (req, res) => {
  const params = [];
  const rows = await many(
    `SELECT a.rule, count(*)::int AS total,
            count(*) FILTER (WHERE a.status IN ('resolved','acknowledged'))::int AS acted,
            count(*) FILTER (WHERE a.status='dismissed')::int AS dismissed,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM COALESCE(a.ack_at, a.closed_at, a.acted_at)-a.created_at)/60))::int AS median_response_min
       FROM alerts a WHERE a.created_at > now() - interval '30 days' AND a.status <> 'open' AND ${visibility(req.user, params)}
      GROUP BY a.rule ORDER BY total DESC`, params,
  );
  res.json({ rules: rows });
}));

async function act(req, res, status) {
  const params = [req.params.id];
  const a = await one(`SELECT a.* FROM alerts a WHERE a.id=$1 AND ${visibility(req.user, params)}`, params);
  if (!a) return res.status(404).json({ error: 'Alert not found' });
  const via = req.body?.via === 'notification' ? 'notification' : 'alerts page';
  const refuse = async (code, error) => {
    await audit(req, `alert.${status}_refused`, 'alert', a.id, { via, outcome: error, title: a.title });
    return res.status(code).json({ error });
  };
  if (a.status === 'resolved' || a.status === 'dismissed') return refuse(409, 'This alert is already closed');
  if (status === 'acknowledged' && a.status === 'acknowledged') return refuse(409, `Already acknowledged by ${a.ack_by}`);
  const note = (req.body?.note || '').toString().slice(0, 500) || null;
  if (status === 'dismissed' && !note) return res.status(400).json({ error: 'Please give a reason. The AI uses it to improve.' });
  const row = status === 'acknowledged'
    ? await one(`UPDATE alerts SET status='acknowledged', ack_at=now(), ack_by=$2, acted_at=now(), acted_by=$2 WHERE id=$1 RETURNING *`, [a.id, req.user.name])
    : await one(
      `UPDATE alerts SET status=$2, outcome_note=COALESCE($3, outcome_note), closed_at=now(), closed_by=$4, acted_at=now(), acted_by=$4 WHERE id=$1 RETURNING *`,
      [a.id, status, note, req.user.name],
    );
  await audit(req, `alert.${status}`, 'alert', a.id, { note, title: a.title, via, outcome: 'saved', event_ref: `alert:${a.id}` });
  await emitEvent({ type: `alert.${status}`, module: 'AI monitor', summary: `${req.user.name} ${status === 'acknowledged' ? 'is handling' : status === 'resolved' ? 'resolved' : 'marked not useful'}: ${a.title}`, entity: 'alert', entityId: a.id, patientId: a.patient_id });
  broadcast('alert', { id: a.id, status });
  res.json(row);
}
router.post('/:id/acknowledge', requireModule('alerts'), wrap((req, res) => act(req, res, 'acknowledged')));
router.post('/:id/resolve', requireModule('alerts'), wrap((req, res) => act(req, res, 'resolved')));
router.post('/:id/dismiss', requireModule('alerts'), wrap((req, res) => act(req, res, 'dismissed')));

export default router;
