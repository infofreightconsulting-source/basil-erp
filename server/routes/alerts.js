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
    case 'security': return `a.category='security'`;
    case 'housekeeping': return `a.route_role='housekeeping'`;
    case 'nurse': return `a.category='clinical'`;
    case 'doctor': params.push(user.staffId); return `(a.category='clinical' AND a.route_staff_id=$${params.length})`;
    default: return 'FALSE';
  }
}

router.get('/', requireModule('alerts'), wrap(async (req, res) => {
  const params = [];
  const conds = [visibility(req.user, params)];
  const status = req.query.status || 'open';
  if (status !== 'all') { params.push(status); conds.push(`a.status=$${params.length}`); }
  if (req.query.category) { params.push(req.query.category); conds.push(`a.category=$${params.length}`); }
  if (req.query.severity) { params.push(req.query.severity); conds.push(`a.severity=$${params.length}`); }
  const rows = await many(
    `SELECT a.*, p.name AS patient_name, p.uhid, s.name AS route_staff_name
       FROM alerts a LEFT JOIN patients p ON p.id=a.patient_id LEFT JOIN staff s ON s.id=a.route_staff_id
      WHERE ${conds.join(' AND ')}
      ORDER BY CASE a.status WHEN 'open' THEN 0 ELSE 1 END,
               CASE a.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, a.created_at DESC
      LIMIT 200`, params,
  );
  const cParams = [];
  const counts = await many(
    `SELECT a.severity, count(*)::int AS n FROM alerts a WHERE a.status='open' AND ${visibility(req.user, cParams)} GROUP BY a.severity`, cParams,
  );
  res.json({ alerts: rows, counts });
}));

// How useful the AI's flags have been: every alert records what staff did with it.
router.get('/learning', requireModule('alerts'), wrap(async (req, res) => {
  const rows = await many(
    `SELECT rule, count(*)::int AS total,
            count(*) FILTER (WHERE status='resolved' OR status='acknowledged')::int AS acted,
            count(*) FILTER (WHERE status='dismissed')::int AS dismissed,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM acted_at-created_at)/60))::int AS median_response_min
       FROM alerts WHERE created_at > now() - interval '30 days' AND status <> 'open' GROUP BY rule ORDER BY total DESC`,
  );
  res.json({ rules: rows });
}));

async function act(req, res, status) {
  const params = [req.params.id];
  const a = await one(`SELECT a.* FROM alerts a WHERE a.id=$1 AND ${visibility(req.user, params)}`, params);
  if (!a) return res.status(404).json({ error: 'Alert not found' });
  if (a.status === 'resolved' || a.status === 'dismissed') return res.status(409).json({ error: 'This alert is already closed' });
  const note = (req.body?.note || '').toString().slice(0, 500) || null;
  if (status === 'dismissed' && !note) return res.status(400).json({ error: 'Please give a reason. The AI uses it to improve.' });
  const row = await one(
    `UPDATE alerts SET status=$2, outcome_note=COALESCE($3, outcome_note), acted_at=now(), acted_by=$4 WHERE id=$1 RETURNING *`,
    [a.id, status, note, req.user.name],
  );
  await audit(req, `alert.${status}`, 'alert', a.id, { note, title: a.title });
  await emitEvent({ type: `alert.${status}`, module: 'AI monitor', summary: `${req.user.name} ${status} alert: ${a.title}`, entity: 'alert', entityId: a.id, patientId: a.patient_id });
  broadcast('alert', { id: a.id, status });
  res.json(row);
}
router.post('/:id/acknowledge', requireModule('alerts'), wrap((req, res) => act(req, res, 'acknowledged')));
router.post('/:id/resolve', requireModule('alerts'), wrap((req, res) => act(req, res, 'resolved')));
router.post('/:id/dismiss', requireModule('alerts'), wrap((req, res) => act(req, res, 'dismissed')));

export default router;
