// The notification worker. It reads the event stream from the database in order, behind a saved
// cursor, so delivery is asynchronous (it never slows the event that caused it), survives restarts,
// and retries a failed event before moving on. Each event is written in one transaction, and every
// notification carries a dedupe key or group key, so a retry never produces a duplicate.
import { pool, one, many, q } from '../db.js';
import { onEvent, emitEvent } from '../events.js';
import { toUser } from '../realtime.js';
import { makeRules, GROUPS, UNMUTABLE, groupKeyFor } from './rules.js';

const BATCH = 200;
const MAX_ATTEMPTS = 5;
const BACKFILL_HOURS = 3;

let userCache = { list: [], at: 0 };
const users = () => userCache.list;
async function refreshUsers() {
  userCache = {
    at: Date.now(),
    list: await many(`SELECT u.id, u.username, u.role_code AS role, u.staff_id, r.modules FROM users u JOIN roles r ON r.code=u.role_code WHERE u.active`),
  };
}

const rules = makeRules({ one, many, users });
const attempts = new Map();
let running = false;
let paused = false;
let timer = null;
let kpiTimer = null;

async function prefsFor(client, ids) {
  if (!ids.length) return new Map();
  const rows = (await client.query(`SELECT user_id, muted, group_similar FROM notification_prefs WHERE user_id = ANY($1)`, [ids])).rows;
  return new Map(rows.map((r) => [r.user_id, r]));
}

function groupLink(draft, meta, count) {
  if (draft.link) return draft.link;
  if (draft.group[0] === 'labs') return `/patients/${meta.pid}`;
  return count === 1 && meta.pid ? `/patients/${meta.pid}` : '/patients';
}

// Write one notification draft. Returns the row id when something new or changed reached the person.
async function deliver(client, d, prefs, eventId) {
  const u = users().find((x) => x.id === d.userId);
  if (!u) return null;
  const p = prefs.get(u.id);
  if (p?.muted?.includes(d.category) && d.priority !== 'critical' && !UNMUTABLE.includes(d.category)) return null;
  const allowed = (link) => (link && (!d.linkModule || u.modules.includes(d.linkModule)) ? link : null);

  if (d.group && p?.group_similar !== false) {
    const [name, item] = d.group;
    const g = GROUPS[name];
    const key = groupKeyFor(d);
    const cur = (await client.query(
      `SELECT id, meta, group_count FROM notifications WHERE user_id=$1 AND group_key=$2 AND read_at IS NULL AND archived_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [u.id, key],
    )).rows[0];
    if (cur?.meta?.events?.includes(eventId)) return null; // already counted (retry)
    const meta = g.merge(cur?.meta || {}, item);
    meta.events = [eventId, ...((cur?.meta?.events) || [])].slice(0, 50);
    const count = (cur?.group_count || 0) + 1;
    const { title, body } = g.render(meta);
    const link = allowed(groupLink(d, meta, count));
    if (cur) {
      await client.query(`UPDATE notifications SET meta=$2, group_count=$3, title=$4, body=$5, link=$6, updated_at=$7, source_event_id=$8 WHERE id=$1`,
        [cur.id, meta, count, title, body, link, d.at, eventId]);
      return cur.id;
    }
    const r = await client.query(
      `INSERT INTO notifications (user_id, category, priority, title, body, link, link_module, group_key, group_count, meta, source_event_id, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,1,$9,$10,$11,$11) RETURNING id`,
      [u.id, d.category, d.priority, title, body, link, d.linkModule || null, key, meta, eventId, d.at],
    );
    return r.rows[0].id;
  }

  if (d.group) {
    // Grouping switched off by this person: one notification per update.
    const [name, item] = d.group;
    const { title, body } = GROUPS[name].render(GROUPS[name].merge({}, item));
    d = { ...d, title, body, link: groupLink(d, { pid: item.pid }, 1), dedupeKey: `${name}:ev${eventId}` };
  }
  const r = await client.query(
    `INSERT INTO notifications (user_id, category, priority, title, body, link, link_module, alert_id, patient_id, entity, entity_id, dedupe_key, source_event_id, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)
     ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING RETURNING id`,
    [u.id, d.category, d.priority, d.title, d.body || '', allowed(d.link), d.linkModule || null, d.alertId || null, d.patientId || null,
      d.entity || null, d.entityId || null, d.dedupeKey || null, eventId, d.at || new Date()],
  );
  return r.rows[0]?.id || null;
}

async function unreadFor(userId) {
  const r = await one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE priority='critical')::int AS critical FROM notifications WHERE user_id=$1 AND read_at IS NULL AND archived_at IS NULL`, [userId]);
  return r;
}
export async function pushCount(userId, extra = {}) {
  const c = await unreadFor(userId);
  toUser(userId, 'notifications', { unread: c.n, critical: c.critical, ...extra });
}

// Turn drafts into rows inside one transaction, then tell each person's screens.
async function write(drafts, eventId) {
  if (!drafts.length) return;
  const client = await pool.connect();
  const touched = new Map();
  try {
    await client.query('BEGIN');
    const prefs = await prefsFor(client, [...new Set(drafts.map((d) => d.userId))]);
    for (const d of drafts) {
      const id = await deliver(client, d, prefs, eventId);
      if (id) touched.set(d.userId, { id, priority: d.priority, title: d.title, category: d.category });
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  for (const [uid, n] of touched) await pushCount(uid, { latest: n });
}

async function processEvent(ev) {
  if (ev.type.startsWith('alert.') && !['alert.raised', 'alert.escalated'].includes(ev.type)) {
    // Acknowledged, resolved or marked not useful: the notification stays, its status changes on every screen that shows it.
    const rows = await many(`SELECT DISTINCT user_id FROM notifications WHERE alert_id=$1`, [ev.entity_id]);
    for (const r of rows) toUser(r.user_id, 'notifications', { changed: true });
    return;
  }
  const h = rules.handlers[ev.type];
  if (!h) return;
  await write(await h(ev), ev.id);
}

async function cursor() {
  const r = await one('SELECT last_event_id FROM notifier_state WHERE id=1');
  if (r) return Number(r.last_event_id);
  // First run on this database: start a few hours back so the bell reflects what is already happening,
  // and pick up the AI alerts that are still open from before the stream existed.
  const start = await one(`SELECT COALESCE(max(id), 0) AS id FROM events WHERE created_at < now() - interval '${BACKFILL_HOURS} hours'`);
  const open = await many(`SELECT id, created_at FROM alerts WHERE status IN ('open','acknowledged') AND created_at > now() - interval '24 hours' ORDER BY created_at`);
  for (const a of open) {
    const covered = await one(`SELECT 1 FROM events WHERE type='alert.raised' AND entity_id=$1`, [a.id]);
    if (!covered) await write(await rules.handlers['alert.raised']({ entity_id: a.id, payload: { alertId: a.id }, created_at: a.created_at }), 0);
  }
  await q(`INSERT INTO notifier_state (id, last_event_id) VALUES (1,$1) ON CONFLICT (id) DO NOTHING`, [start.id]);
  return Number(start.id);
}

async function drain() {
  if (running || paused) return;
  running = true;
  try {
    if (Date.now() - userCache.at > 30000) await refreshUsers();
    for (;;) {
      const from = await cursor();
      const evs = await many(`SELECT * FROM events WHERE id > $1 ORDER BY id LIMIT ${BATCH}`, [from]);
      if (!evs.length || paused) break;
      let last = from;
      for (const ev of evs) {
        try {
          await processEvent(ev);
          attempts.delete(ev.id);
        } catch (e) {
          const n = (attempts.get(ev.id) || 0) + 1;
          attempts.set(ev.id, n);
          if (n < MAX_ATTEMPTS) { console.error(`[notify] event ${ev.id} failed (attempt ${n}), will retry:`, e.message); break; }
          console.error(`[notify] event ${ev.id} failed ${n} times, recorded for follow-up:`, e.message);
          await q(`INSERT INTO notification_failures (event_id, error, attempts) VALUES ($1,$2,$3)`, [ev.id, e.message, n]);
          attempts.delete(ev.id);
        }
        last = ev.id;
      }
      // Advance only past events that were handled (or recorded as failed).
      const done = evs.findIndex((e) => attempts.has(e.id));
      const upTo = done === -1 ? last : (done === 0 ? from : evs[done - 1].id);
      if (upTo > from) await q(`UPDATE notifier_state SET last_event_id=$1, updated_at=now() WHERE id=1`, [upTo]);
      if (done !== -1 || evs.length < BATCH) break;
    }
  } catch (e) {
    console.error('[notify] worker error:', e.message);
  } finally {
    running = false;
  }
}

// Business checks run on a timer and put what they find on the event stream.
async function kpiScan() {
  if (paused) return;
  try {
    const occ = await one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE status='occupied')::int AS occupied FROM beds b JOIN wards w ON w.id=b.ward_id WHERE w.kind NOT IN ('er','daycare')`);
    const pct = occ.total ? Math.round((occ.occupied / occ.total) * 1000) / 10 : 0;
    if (pct >= 90) {
      const recent = await one(`SELECT 1 FROM events WHERE type='kpi.occupancy_high' AND created_at > now() - interval '6 hours'`);
      if (!recent) await emitEvent({ type: 'kpi.occupancy_high', module: 'Business', summary: `Bed occupancy reached ${pct}%`, payload: { pct, occupied: occ.occupied, total: occ.total } });
    }
    const y = await one(`SELECT day::text AS day, revenue FROM daily_stats WHERE day < (now() AT TIME ZONE 'Asia/Kolkata')::date ORDER BY day DESC LIMIT 1`);
    if (y) {
      const seen = await one(`SELECT 1 FROM events WHERE type='kpi.revenue_daily' AND payload->>'day'=$1`, [y.day]);
      if (!seen) {
        const avg = await one(`SELECT round(avg(revenue))::bigint AS v FROM (SELECT revenue FROM daily_stats WHERE day < $1::date ORDER BY day DESC LIMIT 30) x`, [y.day]);
        if (avg?.v) {
          const change = Math.round(((Number(y.revenue) - Number(avg.v)) / Number(avg.v)) * 1000) / 10;
          await emitEvent({ type: 'kpi.revenue_daily', module: 'Business', summary: `Revenue for ${y.day} recorded`, payload: { day: y.day, revenue: Number(y.revenue), avg: Number(avg.v), pct: change } });
        }
      }
    }
  } catch (e) {
    console.error('[notify] kpi scan:', e.message);
  }
}

export function startNotifier() {
  onEvent(() => { clearTimeout(timer); timer = setTimeout(drain, 300); });
  setInterval(drain, 3000);
  kpiTimer = setInterval(kpiScan, 5 * 60000);
  kpiScan().then(drain);
}
export function pauseNotifier() { paused = true; userCache.at = 0; }
export function resumeNotifier() { paused = false; attempts.clear(); kpiScan().then(drain); }
export const notifierUsersRefresh = refreshUsers;
void kpiTimer;
