// Notifications API. Unread critical notifications are always listed first.
// Every query is limited to the signed-in person's own rows; links and alert
// details are re-checked against their current role on every read, so a revoked permission takes
// effect at once even for notifications delivered earlier.
import { Router } from 'express';
import { one, many, q } from '../db.js';
import { wrap } from '../auth.js';
import { audit } from '../audit.js';
import { visibility } from './alerts.js';
import { pushCount } from '../notify/worker.js';
import { CATEGORIES, UNMUTABLE } from '../notify/rules.js';

const router = Router();
const PRIORITIES = ['critical', 'high', 'medium', 'info'];

async function modulesOf(user) {
  return (await one('SELECT modules FROM roles WHERE code=$1', [user.role]))?.modules || [];
}

const ids = (body) => {
  const list = Array.isArray(body?.ids) ? body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  return [...new Set(list)].slice(0, 500);
};

function where(req, params) {
  params.push(req.user.uid);
  const c = [`n.user_id=$${params.length}`];
  const { view = 'inbox', category, priority, from, to, q: text } = req.query;
  if (view === 'archived') c.push('n.archived_at IS NOT NULL');
  else c.push('n.archived_at IS NULL');
  if (view === 'unread') c.push('n.read_at IS NULL');
  if (view === 'read') c.push('n.read_at IS NOT NULL');
  const cats = String(category || '').split(',').filter((x) => CATEGORIES[x]);
  if (cats.length) { params.push(cats); c.push(`n.category = ANY($${params.length})`); }
  const pris = String(priority || '').split(',').filter((x) => PRIORITIES.includes(x));
  if (pris.length) { params.push(pris); c.push(`n.priority = ANY($${params.length})`); }
  if (from) { params.push(from); c.push(`n.updated_at >= ($${params.length}::date AT TIME ZONE 'Asia/Kolkata')`); }
  if (to) { params.push(to); c.push(`n.updated_at < (($${params.length}::date + 1) AT TIME ZONE 'Asia/Kolkata')`); }
  if (text && String(text).trim()) {
    params.push(`%${String(text).trim().toLowerCase().slice(0, 80)}%`);
    c.push(`(lower(n.title) LIKE $${params.length} OR lower(n.body) LIKE $${params.length})`);
  }
  return c.join(' AND ');
}

async function counts(uid) {
  return one(
    `SELECT count(*)::int AS unread, count(*) FILTER (WHERE priority='critical')::int AS critical
       FROM notifications WHERE user_id=$1 AND read_at IS NULL AND archived_at IS NULL`, [uid],
  );
}

router.get('/', wrap(async (req, res) => {
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 25));
  const page = Math.max(1, Number(req.query.page) || 1);
  const params = [];
  const cond = where(req, params);
  const total = (await one(`SELECT count(*)::int AS n FROM notifications n WHERE ${cond}`, params)).n;
  const vp = [...params];
  const vis = visibility(req.user, vp);
  vp.push(pageSize, (page - 1) * pageSize);
  const rows = await many(
    `SELECT n.id, n.category, n.priority, n.title, n.body, n.link, n.link_module, n.alert_id, n.group_count, n.created_at, n.updated_at, n.read_at, n.archived_at,
            al.status AS alert_status, al.ack_by AS alert_ack_by, al.closed_by AS alert_closed_by,
            (n.alert_id IS NULL OR EXISTS (SELECT 1 FROM alerts a WHERE a.id=n.alert_id AND (${vis}))) AS can_see
       FROM notifications n LEFT JOIN alerts al ON al.id=n.alert_id
      WHERE ${cond} ORDER BY CASE WHEN n.read_at IS NULL AND n.archived_at IS NULL AND n.priority='critical' THEN 0 ELSE 1 END, n.updated_at DESC, n.id DESC LIMIT $${vp.length - 1} OFFSET $${vp.length}`, vp,
  );
  const mods = await modulesOf(req.user);
  const items = rows.map((r) => {
    if (!r.can_see) {
      return { ...r, title: 'An alert you no longer have access to', body: 'Your access changed after this was sent.', link: null, alert_status: null, can_act: false };
    }
    const link = r.link && (!r.link_module || mods.includes(r.link_module)) ? r.link : null;
    return { ...r, link, can_act: !!r.alert_id && r.alert_status === 'open' && mods.includes('alerts') };
  });
  res.json({ items, total, page, pageSize, ...(await counts(req.user.uid)) });
}));

router.get('/count', wrap(async (req, res) => res.json(await counts(req.user.uid))));

async function mark(req, res, sql, action, extra = {}) {
  const list = ids(req.body);
  const all = req.body?.all === true;
  if (!all && !list.length) { res.status(400).json({ error: 'Choose at least one notification' }); return null; }
  const params = [req.user.uid];
  let cond = 'user_id=$1';
  if (!all) { params.push(list); cond += ` AND id = ANY($2)`; }
  const r = await q(`UPDATE notifications SET ${sql} WHERE ${cond} ${extra.where || ''} RETURNING id`, params);
  await audit(req, action, 'notification', all ? 'all' : list.length === 1 ? list[0] : null, { all, requested: all ? null : list.length, changed: r.rowCount, outcome: 'saved' });
  await pushCount(req.user.uid, { changed: true });
  return { changed: r.rowCount, ids: r.rows.map((x) => Number(x.id)) };
}

router.post('/read', wrap(async (req, res) => {
  const out = await mark(req, res, 'read_at=now()', 'notifications.read', { where: 'AND read_at IS NULL AND archived_at IS NULL' });
  if (out) res.json({ ...out, ...(await counts(req.user.uid)) });
}));
router.post('/unread', wrap(async (req, res) => {
  const out = await mark(req, res, 'read_at=NULL', 'notifications.unread', { where: 'AND read_at IS NOT NULL' });
  if (out) res.json({ ...out, ...(await counts(req.user.uid)) });
}));
// Archiving hides a notification, never the problem: one linked to an alert that is still open stays until the alert is closed.
router.post('/archive', wrap(async (req, res) => {
  const out = await mark(req, res, 'archived_at=now(), read_at=COALESCE(read_at, now())', 'notifications.archive', {
    where: `AND archived_at IS NULL AND (alert_id IS NULL OR NOT EXISTS (SELECT 1 FROM alerts a WHERE a.id=notifications.alert_id AND a.status IN ('open','acknowledged')))`,
  });
  if (!out) return;
  const kept = req.body?.all ? null : ids(req.body).length - out.changed;
  res.json({ ...out, kept, ...(await counts(req.user.uid)) });
}));
router.post('/unarchive', wrap(async (req, res) => {
  const out = await mark(req, res, 'archived_at=NULL', 'notifications.unarchive', { where: 'AND archived_at IS NOT NULL' });
  if (out) res.json({ ...out, ...(await counts(req.user.uid)) });
}));

router.get('/prefs', wrap(async (req, res) => {
  const p = await one('SELECT muted, group_similar, updated_at FROM notification_prefs WHERE user_id=$1', [req.user.uid]);
  res.json({ muted: p?.muted || [], group_similar: p?.group_similar ?? true, updated_at: p?.updated_at || null, categories: CATEGORIES, unmutable: UNMUTABLE });
}));
router.put('/prefs', wrap(async (req, res) => {
  const muted = [...new Set((Array.isArray(req.body?.muted) ? req.body.muted : []).filter((c) => CATEGORIES[c] && !UNMUTABLE.includes(c)))];
  const group = req.body?.group_similar !== false;
  const before = await one('SELECT muted, group_similar FROM notification_prefs WHERE user_id=$1', [req.user.uid]);
  const p = await one(
    `INSERT INTO notification_prefs (user_id, muted, group_similar, updated_at) VALUES ($1,$2,$3,now())
     ON CONFLICT (user_id) DO UPDATE SET muted=EXCLUDED.muted, group_similar=EXCLUDED.group_similar, updated_at=now()
     RETURNING muted, group_similar, updated_at`, [req.user.uid, muted, group],
  );
  await audit(req, 'notifications.preferences_changed', 'user', req.user.uid, { before: before || { muted: [], group_similar: true }, after: { muted, group_similar: group }, outcome: 'saved' });
  res.json({ ...p, categories: CATEGORIES, unmutable: UNMUTABLE });
}));

export default router;
