// People: who is on duty now, attendance, and leave. Nurses belong to a ward and a shift, so the AI can
// compare nurses on duty with what each ward's patients need and flag a short ward before the shift suffers.
import { Router } from 'express';
import { one, many, q } from '../db.js';
import { requireModule, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { emitEvent } from '../events.js';
import { istParts, istDateStr } from '../lib/time.js';

// Patients per nurse a ward can safely run with (Indian nursing-council style norms, simplified for the demo).
export const RATIO = { icu: 2, nicu: 2, picu: 2, hdu: 3, er: 4, daycare: 5, general: 6, private: 6 };
export const SHIFTS = { morning: [7, 14], evening: [14, 21], night: [21, 31], general: [9, 17] };
export const SHIFT_LABEL = { morning: 'Morning (7 am – 2 pm)', evening: 'Evening (2 pm – 9 pm)', night: 'Night (9 pm – 7 am)', general: 'General (9 am – 5 pm)' };

// The ward shift running now, and the date it started on (a night shift after midnight began yesterday).
export function currentShift(d = new Date()) {
  const { h } = istParts(d);
  if (h >= 7 && h < 14) return { shift: 'morning', day: istDateStr(d) };
  if (h >= 14 && h < 21) return { shift: 'evening', day: istDateStr(d) };
  return { shift: 'night', day: h >= 21 ? istDateStr(d) : istDateStr(new Date(d.getTime() - 86400000)) };
}

// Attendance for shifts that have started is marked as staff arrive (synthetic, deterministic per person and day).
export async function markAttendance() {
  const now = new Date();
  const { h, m } = istParts(now);
  const today = istDateStr(now);
  const started = Object.entries(SHIFTS).filter(([, [s]]) => h * 60 + m >= s * 60).map(([k]) => k);
  if (!started.length) return 0;
  const r = await q(
    `INSERT INTO attendance (staff_id, day, shift, status, in_at)
     SELECT p.staff_id, $1::date, p.shift,
            CASE WHEN EXISTS (SELECT 1 FROM leave_requests l WHERE l.staff_id=p.staff_id AND l.status='approved' AND $1::date BETWEEN l.from_day AND l.to_day) THEN 'leave'
                 WHEN (p.staff_id + extract(doy FROM $1::date)::int) % 7 = 0 THEN 'off'
                 WHEN (p.staff_id * 31 + extract(doy FROM $1::date)::int * 17) % 100 < 1 + (p.staff_id * 7) % 9 THEN 'absent'
                 WHEN (p.staff_id * 13 + extract(doy FROM $1::date)::int * 7) % 100 < 1 + (p.staff_id * 11) % 13 THEN 'late'
                 ELSE 'present' END,
            ($1::date + make_interval(hours => sh.h, mins => (p.staff_id % 9) - 6
               + CASE WHEN (p.staff_id * 13 + extract(doy FROM $1::date)::int * 7) % 100 < 1 + (p.staff_id * 11) % 13 THEN 30 ELSE 0 END)) AT TIME ZONE 'Asia/Kolkata'
       FROM hr_profiles p JOIN staff s ON s.id=p.staff_id AND s.active
       JOIN (VALUES ('morning',7),('evening',14),('night',21),('general',9)) AS sh(name, h) ON sh.name=p.shift
      WHERE p.shift = ANY($2)
     ON CONFLICT (staff_id, day) DO NOTHING`, [today, started]);
  await q(`UPDATE attendance SET in_at=NULL WHERE day=$1::date AND status NOT IN ('present','late') AND in_at IS NOT NULL`, [today]);
  return r.rowCount;
}

// Nurses needed and on duty, ward by ward, for the shift running now.
export async function wardStaffing() {
  const { shift, day } = currentShift();
  const rows = await many(
    `SELECT w.id, w.name, w.kind,
            (SELECT count(*) FROM beds b WHERE b.ward_id=w.id AND b.status='occupied')::int AS patients,
            count(p.staff_id)::int AS rostered,
            count(*) FILTER (WHERE a.status IN ('present','late'))::int AS on_duty,
            count(*) FILTER (WHERE a.status='absent')::int AS absent,
            count(*) FILTER (WHERE a.status='leave')::int AS on_leave,
            count(*) FILTER (WHERE a.status='off')::int AS off
       FROM wards w
       LEFT JOIN hr_profiles p ON p.ward_id=w.id AND p.shift=$1
       LEFT JOIN staff s ON s.id=p.staff_id AND s.role_code='nurse'
       LEFT JOIN attendance a ON a.staff_id=s.id AND a.day=$2::date
      GROUP BY w.id ORDER BY w.id`, [shift, day]);
  return { shift, day, wards: rows.map((w) => ({ ...w, needed: Math.ceil(w.patients / (RATIO[w.kind] || 6)) })) };
}

export async function floatPool() {
  const { day } = currentShift();
  return (await one(`SELECT count(*)::int AS n FROM hr_profiles p JOIN staff s ON s.id=p.staff_id AND s.role_code='nurse'
                     JOIN attendance a ON a.staff_id=s.id AND a.day=$1::date AND a.status IN ('present','late') WHERE p.ward_id IS NULL`, [day])).n;
}

// What approving a leave would do to the ward on those days (same ward and shift, already approved leave).
async function leaveImpact(l) {
  if (!l.ward_id) return null;
  const peers = await one(
    `SELECT count(*)::int AS rostered,
            (SELECT count(DISTINCT x.staff_id) FROM leave_requests x JOIN hr_profiles px ON px.staff_id=x.staff_id
              WHERE px.ward_id=$1 AND px.shift=$2 AND x.status='approved' AND x.from_day <= $4 AND x.to_day >= $3 AND x.staff_id <> $5)::int AS away
       FROM hr_profiles p JOIN staff s ON s.id=p.staff_id AND s.role_code='nurse' WHERE p.ward_id=$1 AND p.shift=$2`, [l.ward_id, l.shift, l.from_day, l.to_day, l.staff_id]);
  const w = await one(`SELECT w.name, w.kind, (SELECT count(*) FROM beds b WHERE b.ward_id=w.id AND b.status='occupied')::int AS patients FROM wards w WHERE w.id=$1`, [l.ward_id]);
  const needed = Math.ceil(w.patients / (RATIO[w.kind] || 6));
  // About one in seven is on a weekly off on any day.
  const left = Math.floor((peers.rostered - peers.away - 1) * 6 / 7);
  return { ward: w.name, needed, left, away: peers.away, short: left < needed };
}

// ---------- routes ----------
const router = Router();
router.use(requireModule('hr'));
const fail = (res, code, error) => { res.status(code).json({ error }); return null; };

router.get('/today', wrap(async (req, res) => {
  await markAttendance();
  const today = istDateStr();
  const [staffing, pool, totals, depts] = await Promise.all([
    wardStaffing(), floatPool(),
    one(`SELECT count(*)::int AS rostered, count(*) FILTER (WHERE status IN ('present','late'))::int AS present, count(*) FILTER (WHERE status='late')::int AS late,
                count(*) FILTER (WHERE status='absent')::int AS absent, count(*) FILTER (WHERE status='leave')::int AS on_leave
           FROM attendance WHERE day=$1::date`, [today]),
    many(`SELECT d.name, count(a.*)::int AS rostered, count(*) FILTER (WHERE a.status IN ('present','late'))::int AS present,
                 count(*) FILTER (WHERE a.status='absent')::int AS absent, count(*) FILTER (WHERE a.status='leave')::int AS on_leave
            FROM attendance a JOIN staff s ON s.id=a.staff_id JOIN departments d ON d.id=s.department_id
           WHERE a.day=$1::date GROUP BY d.name ORDER BY count(a.*) DESC LIMIT 14`, [today]),
  ]);
  res.json({ ...staffing, shiftLabel: SHIFT_LABEL[staffing.shift], pool, totals, depts, headcount: (await one(`SELECT count(*)::int AS n FROM staff WHERE active`)).n });
}));

router.get('/leave', wrap(async (req, res) => {
  const rows = await many(
    `SELECT l.*, l.from_day::text AS from_s, l.to_day::text AS to_s, s.name, s.emp_code, s.designation, s.role_code, d.name AS department, p.ward_id, p.shift, w.name AS ward,
            p.cl_left, p.sl_left, p.el_left
       FROM leave_requests l JOIN staff s ON s.id=l.staff_id LEFT JOIN departments d ON d.id=s.department_id
       JOIN hr_profiles p ON p.staff_id=s.id LEFT JOIN wards w ON w.id=p.ward_id
      WHERE l.status='pending' OR l.decided_at > now() - interval '3 days'
      ORDER BY (l.status='pending') DESC, l.from_day LIMIT 80`);
  for (const r of rows) if (r.status === 'pending') r.impact = await leaveImpact(r);
  res.json(rows);
}));

router.post('/leave/:id/decide', wrap(async (req, res) => {
  const approve = req.body?.decision === 'approve';
  const note = String(req.body?.note || '').trim().slice(0, 300);
  if (!approve && note.length < 3) return fail(res, 400, 'Give a reason for rejecting the leave');
  const l = await one(`UPDATE leave_requests SET status=$2, decided_by=$3, decided_at=now(), decision_note=$4 WHERE id=$1 AND status='pending' RETURNING *`,
    [Number(req.params.id), approve ? 'approved' : 'rejected', req.user.name, note || null]);
  if (!l) return fail(res, 409, 'This request has already been decided');
  if (approve) {
    const col = { casual: 'cl_left', sick: 'sl_left', earned: 'el_left' }[l.kind];
    await q(`UPDATE hr_profiles SET ${col} = GREATEST(0, ${col} - $2) WHERE staff_id=$1`, [l.staff_id, l.days]);
  }
  const s = await one(`SELECT name FROM staff WHERE id=$1`, [l.staff_id]);
  await audit(req, approve ? 'hr.leave_approve' : 'hr.leave_reject', 'leave_request', l.id, { days: l.days, outcome: 'saved' });
  await emitEvent({ type: approve ? 'hr.leave_approved' : 'hr.leave_rejected', module: 'People', summary: `${l.kind[0].toUpperCase() + l.kind.slice(1)} leave for ${s.name} ${approve ? 'approved' : 'not approved'} (${l.days} ${l.days === 1 ? 'day' : 'days'})`,
    entity: 'leave_request', entityId: l.id, payload: { staffId: l.staff_id, days: l.days } });
  res.json({ ok: true });
}));

router.get('/people', wrap(async (req, res) => {
  const term = String(req.query.q || '').trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const params = [istDateStr()];
  let where = 's.active';
  if (term) { params.push(`%${term}%`); where += ` AND (s.name ILIKE $2 OR s.emp_code ILIKE $2 OR s.designation ILIKE $2 OR d.name ILIKE $2)`; }
  const rows = await many(
    `SELECT s.id, s.emp_code, s.name, s.designation, s.role_code, s.joined_on::text AS joined_on, d.name AS department, p.shift, w.name AS ward, p.cl_left, p.sl_left, p.el_left,
            (SELECT status FROM attendance a WHERE a.staff_id=s.id AND a.day=$1::date) AS today,
            (SELECT round(100.0 * count(*) FILTER (WHERE status IN ('present','late')) / NULLIF(count(*) FILTER (WHERE status <> 'off'),0))
               FROM attendance a WHERE a.staff_id=s.id AND a.day > $1::date - 30)::int AS attendance_pct
       FROM staff s LEFT JOIN departments d ON d.id=s.department_id LEFT JOIN hr_profiles p ON p.staff_id=s.id LEFT JOIN wards w ON w.id=p.ward_id
      WHERE ${where} ORDER BY s.name LIMIT 25 OFFSET ${(page - 1) * 25}`, params);
  const total = (await one(`SELECT count(*)::int AS n FROM staff s LEFT JOIN departments d ON d.id=s.department_id WHERE $1::date IS NOT NULL AND ${where}`, params)).n;
  res.json({ rows, total, page, size: 25 });
}));

export default router;
