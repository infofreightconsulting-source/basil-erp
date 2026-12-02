import { Router } from 'express';
import { one, many } from '../db.js';
import { requireModule, requireRole, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { TODAY } from './command.js';

// Access control, audit trail, users & roles, and demo reset.
export const access = Router();
access.get('/', requireModule('access'), wrap(async (req, res) => {
  const [zones, recent, denied] = await Promise.all([
    many(`SELECT z.id, z.code, z.name, z.level, z.roles, b.name AS building,
                 count(e.id) FILTER (WHERE e.result='granted')::int AS granted,
                 count(e.id) FILTER (WHERE e.result<>'granted')::int AS exceptions
            FROM access_zones z JOIN buildings b ON b.id=z.building_id
            LEFT JOIN door_events e ON e.zone_id=z.id AND e.at >= ${TODAY}
           GROUP BY z.id, b.name ORDER BY CASE z.level WHEN 'critical' THEN 0 WHEN 'restricted' THEN 1 ELSE 2 END, z.name`),
    many(`SELECT e.id, e.result, e.reason, e.at, z.name AS zone, z.level, s.name AS staff, s.designation
            FROM door_events e JOIN access_zones z ON z.id=e.zone_id LEFT JOIN staff s ON s.id=e.staff_id ORDER BY e.at DESC LIMIT 60`),
    many(`SELECT e.at, e.result, e.reason, z.name AS zone, s.name AS staff, s.designation
            FROM door_events e JOIN access_zones z ON z.id=e.zone_id LEFT JOIN staff s ON s.id=e.staff_id
           WHERE e.result <> 'granted' ORDER BY e.at DESC LIMIT 20`),
  ]);
  res.json({ zones, recent, denied });
}));

export const auditRouter = Router();
auditRouter.get('/', requireModule('audit'), wrap(async (req, res) => {
  const params = [];
  const conds = ['TRUE'];
  if (req.query.user) { params.push(req.query.user); conds.push(`username=$${params.length}`); }
  if (req.query.action) { params.push(`${req.query.action}%`); conds.push(`action LIKE $${params.length}`); }
  const rows = await many(`SELECT * FROM audit_log WHERE ${conds.join(' AND ')} ORDER BY at DESC LIMIT 300`, params);
  const summary = await many(`SELECT action, count(*)::int AS n FROM audit_log WHERE at > now() - interval '7 days' GROUP BY action ORDER BY n DESC`);
  res.json({ entries: rows, summary });
}));

export const users = Router();
users.get('/', requireModule('users'), wrap(async (req, res) => {
  const [list, roles, staffCounts] = await Promise.all([
    many(`SELECT u.username, u.display_name, u.title, u.role_code, u.active, u.last_login, r.name AS role_name, r.modules
            FROM users u JOIN roles r ON r.code=u.role_code ORDER BY u.id`),
    many(`SELECT r.code, r.name, r.modules, count(s.id)::int AS staff FROM roles r LEFT JOIN staff s ON s.role_code=r.code GROUP BY r.code ORDER BY staff DESC`),
    one(`SELECT count(*)::int AS total FROM staff WHERE active`),
  ]);
  res.json({ users: list, roles, staffTotal: staffCounts.total });
}));

export function adminRouter({ onReset }) {
  const r = Router();
  r.post('/reset-demo', requireRole('admin', 'ceo'), wrap(async (req, res) => {
    await audit(req, 'demo.reset_started', 'system', null);
    await onReset();
    await audit(req, 'demo.reset', 'system', null);
    res.json({ ok: true });
  }));
  return r;
}
