import { Router } from 'express';
import { one, many } from '../db.js';
import { requireModule, requireRole, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { TODAY } from './command.js';

// Access control, audit trail, users & roles, and demo reset.
export const access = Router();

access.get('/', requireModule('access'), wrap(async (req, res) => {
  const [zones, overview] = await Promise.all([
    many(`SELECT z.id, z.code, z.name, z.level, z.roles, b.name AS building, b.id AS building_id,
                 count(e.id) FILTER (WHERE e.result='granted')::int AS granted,
                 count(e.id) FILTER (WHERE e.result<>'granted')::int AS exceptions
            FROM access_zones z JOIN buildings b ON b.id=z.building_id
            LEFT JOIN door_events e ON e.zone_id=z.id AND e.at >= ${TODAY}
           GROUP BY z.id, b.id ORDER BY CASE z.level WHEN 'critical' THEN 0 WHEN 'restricted' THEN 1 ELSE 2 END, z.name`),
    one(`SELECT (SELECT count(*) FROM access_zones)::int AS zones,
                (SELECT count(*) FROM access_zones WHERE level='critical')::int AS critical,
                (SELECT count(*) FROM access_zones WHERE level='restricted')::int AS restricted,
                (SELECT count(*) FROM door_events WHERE at >= ${TODAY} AND result='granted')::int AS entries_today,
                (SELECT count(*) FROM door_events WHERE at >= ${TODAY} AND result<>'granted')::int AS exceptions_today,
                (SELECT count(*) FROM door_events WHERE at >= ${TODAY} AND result='denied')::int AS denied_today`),
  ]);
  const buildings = await many('SELECT id, name FROM buildings ORDER BY id');
  res.json({ overview, zones, buildings });
}));

access.get('/zones/:id', requireModule('access'), wrap(async (req, res) => {
  const id = Number(req.params.id);
  const zone = await one(`SELECT z.*, b.name AS building FROM access_zones z JOIN buildings b ON b.id=z.building_id WHERE z.id=$1`, [id]);
  if (!zone) return res.status(404).json({ error: 'Zone not found' });
  const [counts, exceptions, recent] = await Promise.all([
    one(`SELECT count(*) FILTER (WHERE result='granted')::int AS granted, count(*) FILTER (WHERE result='denied')::int AS denied,
                count(*) FILTER (WHERE result IN ('held_open','forced'))::int AS door_warnings
           FROM door_events WHERE zone_id=$1 AND at >= ${TODAY}`, [id]),
    many(`SELECT e.at, e.result, e.reason, s.name AS staff, r.name AS role FROM door_events e
           LEFT JOIN staff s ON s.id=e.staff_id LEFT JOIN roles r ON r.code=s.role_code
          WHERE e.zone_id=$1 AND e.result<>'granted' ORDER BY e.at DESC LIMIT 8`, [id]),
    many(`SELECT e.at, e.result, s.name AS staff, r.name AS role FROM door_events e
           LEFT JOIN staff s ON s.id=e.staff_id LEFT JOIN roles r ON r.code=s.role_code
          WHERE e.zone_id=$1 ORDER BY e.at DESC LIMIT 12`, [id]),
  ]);
  const roleNames = await many('SELECT code, name FROM roles WHERE code = ANY($1)', [zone.roles]);
  res.json({ zone: { ...zone, role_names: roleNames.map((r) => r.name) }, today: counts, exceptions, recent });
}));

// Door events, filtered and paged. Exceptions are the same table without the granted entries.
function doorQuery(req, onlyExceptions) {
  const params = [];
  const conds = [onlyExceptions ? `e.result<>'granted'` : 'TRUE'];
  const { zone, type, role, from, to, q, building } = req.query;
  if (zone) { params.push(Number(zone)); conds.push(`e.zone_id=$${params.length}`); }
  if (building) { params.push(Number(building)); conds.push(`z.building_id=$${params.length}`); }
  if (type) { params.push(type); conds.push(`e.result=$${params.length}`); }
  if (role) { params.push(role); conds.push(`s.role_code=$${params.length}`); }
  if (from) { params.push(from); conds.push(`e.at >= ($${params.length}::date AT TIME ZONE 'Asia/Kolkata')`); }
  if (to) { params.push(to); conds.push(`e.at < (($${params.length}::date + 1) AT TIME ZONE 'Asia/Kolkata')`); }
  if (q && String(q).trim()) {
    params.push(`%${String(q).trim().toLowerCase()}%`);
    conds.push(`(lower(z.name) LIKE $${params.length} OR lower(COALESCE(s.name,'')) LIKE $${params.length})`);
  }
  const limit = Math.min(100, Number(req.query.limit) || (onlyExceptions ? 10 : 25));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  params.push(limit + 1, offset);
  return {
    sql: `SELECT e.id, e.at, e.result, e.reason, z.id AS zone_id, z.name AS zone, z.level, z.roles AS zone_roles, b.name AS building,
                 s.name AS staff, s.designation, r.name AS role
            FROM door_events e JOIN access_zones z ON z.id=e.zone_id JOIN buildings b ON b.id=z.building_id
            LEFT JOIN staff s ON s.id=e.staff_id LEFT JOIN roles r ON r.code=s.role_code
           WHERE ${conds.join(' AND ')} ORDER BY e.at DESC, e.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params, limit,
  };
}
access.get('/exceptions', requireModule('access'), wrap(async (req, res) => {
  const { sql, params, limit } = doorQuery(req, true);
  const rows = await many(sql, params);
  res.json({ items: rows.slice(0, limit), more: rows.length > limit });
}));
access.get('/events', requireModule('access'), wrap(async (req, res) => {
  const { sql, params, limit } = doorQuery(req, false);
  const rows = await many(sql, params);
  res.json({ items: rows.slice(0, limit), more: rows.length > limit });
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
    await onReset(req.user);
    await audit(req, 'demo.reset', 'system', null);
    res.json({ ok: true });
  }));
  return r;
}
