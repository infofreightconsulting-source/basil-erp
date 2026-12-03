import { Router } from 'express';
import { one, many } from '../db.js';
import { requireModule, wrap } from '../auth.js';

export const TODAY = `(date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;
const router = Router();

export async function liveToday() {
  return one(`
    SELECT
      (SELECT count(*) FROM op_visits WHERE visit_at >= ${TODAY} AND status <> 'no_show')::int AS op_today,
      (SELECT count(*) FROM op_visits WHERE status='waiting')::int AS op_waiting,
      (SELECT count(*) FROM op_visits WHERE status='in_consult')::int AS op_in_consult,
      (SELECT COALESCE(round(avg(extract(epoch FROM now()-visit_at)/60)),0) FROM op_visits WHERE status='waiting')::int AS op_wait_min,
      (SELECT count(*) FROM er_visits WHERE arrived_at >= ${TODAY})::int AS er_today,
      (SELECT count(*) FROM er_visits WHERE status='waiting')::int AS er_waiting,
      (SELECT count(*) FROM er_visits WHERE status='waiting' AND triage='red')::int AS er_red_waiting,
      (SELECT count(*) FROM admissions WHERE status='admitted')::int AS inpatients,
      (SELECT count(*) FROM admissions WHERE admitted_at >= ${TODAY})::int AS admissions_today,
      (SELECT count(*) FROM admissions WHERE discharged_at >= ${TODAY})::int AS discharges_today,
      (SELECT count(*) FROM beds)::int AS beds_total,
      (SELECT count(*) FROM beds WHERE status='occupied')::int AS beds_occupied,
      (SELECT count(*) FROM beds WHERE status='vacant')::int AS beds_vacant,
      (SELECT count(*) FROM beds WHERE status='cleaning')::int AS beds_cleaning,
      (SELECT count(*) FROM beds b JOIN wards w ON w.id=b.ward_id WHERE w.kind IN ('icu','nicu','picu') AND b.status='occupied')::int AS icu_occupied,
      (SELECT count(*) FROM beds b JOIN wards w ON w.id=b.ward_id WHERE w.kind IN ('icu','nicu','picu'))::int AS icu_total,
      (SELECT count(*) FROM ot_cases WHERE scheduled_at >= ${TODAY} AND scheduled_at < ${TODAY} + interval '1 day')::int AS ot_total,
      (SELECT count(*) FROM ot_cases WHERE scheduled_at >= ${TODAY} AND scheduled_at < ${TODAY} + interval '1 day' AND status='done')::int AS ot_done,
      (SELECT count(*) FROM ot_cases WHERE status='in_progress')::int AS ot_running,
      (SELECT count(*) FROM ot_cases WHERE status='delayed')::int AS ot_delayed,
      (SELECT COALESCE(sum(amount),0) FROM bills WHERE created_at >= ${TODAY})::bigint AS billed_today,
      (SELECT COALESCE(sum(paid),0) FROM bills WHERE created_at >= ${TODAY})::bigint AS collected_today,
      (SELECT count(*) FROM alerts WHERE status='open' AND severity='critical')::int AS alerts_critical,
      (SELECT count(*) FROM alerts WHERE status='open' AND severity='high')::int AS alerts_high,
      (SELECT count(*) FROM alerts WHERE status='open')::int AS alerts_open,
      (SELECT count(*) FROM events WHERE created_at >= ${TODAY})::int AS events_today
  `);
}

router.get('/overview', requireModule('command'), wrap(async (req, res) => {
  const [live, yesterday, avg7, buildings, wards, deptOp, trend, events, alerts, hospital] = await Promise.all([
    liveToday(),
    one(`SELECT * FROM daily_stats ORDER BY day DESC LIMIT 1`),
    one(`SELECT round(avg(op_visits))::int AS op_visits, round(avg(revenue))::bigint AS revenue, round(avg(occupancy_pct),1) AS occupancy_pct,
                round(avg(er_visits))::int AS er_visits FROM (SELECT * FROM daily_stats ORDER BY day DESC LIMIT 7) t`),
    many(`SELECT bl.id, bl.code, bl.name,
                 count(b.id)::int AS beds, count(b.id) FILTER (WHERE b.status='occupied')::int AS occupied,
                 count(b.id) FILTER (WHERE b.status='cleaning')::int AS cleaning, count(b.id) FILTER (WHERE b.status='vacant')::int AS vacant
            FROM buildings bl JOIN wards w ON w.building_id=bl.id JOIN beds b ON b.ward_id=w.id GROUP BY bl.id ORDER BY bl.id`),
    many(`SELECT w.id, w.code, w.name, w.kind, w.building_id, w.floor,
                 count(b.id)::int AS beds, count(b.id) FILTER (WHERE b.status='occupied')::int AS occupied,
                 count(b.id) FILTER (WHERE b.status='cleaning')::int AS cleaning, count(b.id) FILTER (WHERE b.status='vacant')::int AS vacant,
                 count(b.id) FILTER (WHERE b.status='blocked')::int AS blocked
            FROM wards w JOIN beds b ON b.ward_id=w.id GROUP BY w.id ORDER BY w.building_id, w.floor, w.id`),
    many(`SELECT d.name, count(v.id)::int AS visits, count(v.id) FILTER (WHERE v.status='waiting')::int AS waiting
            FROM op_visits v JOIN departments d ON d.id=v.department_id
           WHERE v.visit_at >= ${TODAY} AND v.status <> 'no_show' GROUP BY d.name ORDER BY visits DESC LIMIT 12`),
    many(`SELECT to_char(day,'DD Mon') AS label, day, op_visits, revenue, occupancy_pct, er_visits FROM daily_stats WHERE day > current_date - 31 ORDER BY day`),
    many(`SELECT id, type, module, summary, building_id, created_at FROM events ORDER BY id DESC LIMIT 40`),
    many(`SELECT a.id, a.severity, a.category, a.title, a.why, a.created_at, a.escalated FROM alerts a WHERE a.status='open'
           ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, a.created_at DESC LIMIT 8`),
    one(`SELECT name, city, tagline, beds_total FROM hospital`),
  ]);
  res.json({ hospital, live, yesterday, avg7, buildings, wards, deptOp, trend, events, alerts });
}));

// Bed-level detail for hover/focus on the bed map. Patient names only for roles allowed to open patient records.
router.get('/beds', requireModule('command'), wrap(async (req, res) => {
  const role = await one('SELECT modules FROM roles WHERE code=$1', [req.user.role]);
  const showPatient = role?.modules.includes('patients');
  const rows = await many(
    `SELECT b.id, b.code, b.ward_id, b.status, round(extract(epoch FROM now()-b.status_since)/60)::int AS mins,
            ${showPatient ? 'p.name AS patient, a.diagnosis' : 'NULL AS patient, NULL AS diagnosis'}
       FROM beds b LEFT JOIN admissions a ON a.bed_id=b.id AND a.status='admitted' LEFT JOIN patients p ON p.id=a.patient_id
      ORDER BY b.ward_id, b.code`,
  );
  res.json({ beds: rows });
}));

export default router;
