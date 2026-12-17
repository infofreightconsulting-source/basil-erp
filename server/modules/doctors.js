// Doctors, for leadership: who they are, how busy they are today, the patients under their care, and what their
// work brings in. Every figure is counted from the hospital's own records (visits, admissions, bills, alerts).
import { Router } from 'express';
import { one, many } from '../db.js';
import { requireModule, wrap } from '../auth.js';
import { audit } from '../audit.js';

const router = Router();
router.use(requireModule('doctors'));
const TODAY = `(date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;

const SORTS = {
  busy: 'op_today DESC, inpatients DESC, s.name',
  revenue: 'revenue_30 DESC, s.name',
  inpatients: 'inpatients DESC, s.name',
  name: 's.name',
  experience: 's.joined_on ASC NULLS LAST, s.name',
};

const STATS = `
  SELECT s.id, s.name, s.designation, s.joined_on::text AS joined_on, d.id AS department_id, d.name AS department,
         date_part('year', age(now(), s.joined_on))::int AS years,
         COALESCE(op.today, 0)::int AS op_today, COALESCE(op.waiting, 0)::int AS op_waiting, COALESCE(op.d30, 0)::int AS op_30,
         COALESCE(ip.now, 0)::int AS inpatients, COALESCE(ip.d30, 0)::int AS admissions_30,
         (COALESCE(op.fees30, 0) + COALESCE(ipb.v, 0))::bigint AS revenue_30,
         COALESCE(al.n, 0)::int AS open_alerts
    FROM staff s JOIN departments d ON d.id=s.department_id
    LEFT JOIN (SELECT doctor_id,
                      count(*) FILTER (WHERE visit_at >= ${TODAY} AND status NOT IN ('cancelled','booked','no_show')) AS today,
                      count(*) FILTER (WHERE visit_at >= ${TODAY} AND status='waiting') AS waiting,
                      count(*) FILTER (WHERE visit_at > now() - interval '30 days' AND status='done') AS d30,
                      sum(fee) FILTER (WHERE visit_at > now() - interval '30 days' AND status='done') AS fees30
                 FROM op_visits GROUP BY doctor_id) op ON op.doctor_id=s.id
    LEFT JOIN (SELECT doctor_id, count(*) FILTER (WHERE status='admitted') AS now, count(*) FILTER (WHERE admitted_at > now() - interval '30 days') AS d30
                 FROM admissions GROUP BY doctor_id) ip ON ip.doctor_id=s.id
    LEFT JOIN (SELECT a.doctor_id, sum(b.amount) AS v FROM bills b JOIN admissions a ON a.id=b.admission_id
                WHERE b.created_at > now() - interval '30 days' GROUP BY a.doctor_id) ipb ON ipb.doctor_id=s.id
    LEFT JOIN (SELECT route_staff_id, count(*) AS n FROM alerts WHERE status='open' GROUP BY route_staff_id) al ON al.route_staff_id=s.id
   WHERE s.role_code='doctor' AND s.active`;

router.get('/', wrap(async (req, res) => {
  const params = [];
  const conds = ['TRUE'];
  const term = String(req.query.q || '').trim();
  if (term) { params.push(`%${term.toLowerCase()}%`); conds.push(`(lower(x.name) LIKE $${params.length} OR lower(x.designation) LIKE $${params.length})`); }
  if (req.query.department) { params.push(Number(req.query.department)); conds.push(`x.department_id=$${params.length}`); }
  if (req.query.status === 'clinic') conds.push('x.op_today > 0');
  const size = 20;
  const page = Math.max(1, Number(req.query.page) || 1);
  const sort = (SORTS[req.query.sort] || SORTS.busy).replace(/s\.name/g, 'x.name').replace(/s\.joined_on/g, 'x.joined_on');
  const [rows, totals, departments] = await Promise.all([
    many(`SELECT * FROM (${STATS}) x WHERE ${conds.join(' AND ')} ORDER BY ${sort} LIMIT ${size} OFFSET ${(page - 1) * size}`, params),
    one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE op_today > 0)::int AS in_clinic, COALESCE(sum(inpatients),0)::int AS inpatients,
                COALESCE(sum(op_today),0)::int AS op_today, COALESCE(sum(revenue_30),0)::bigint AS revenue_30
           FROM (${STATS}) x WHERE ${conds.join(' AND ')}`, params),
    many(`SELECT d.id, d.name, count(s.*)::int AS n FROM departments d JOIN staff s ON s.department_id=d.id AND s.role_code='doctor' AND s.active GROUP BY d.id ORDER BY d.name`),
  ]);
  res.json({ rows, total: totals.n, totals, page, size, departments });
}));

router.get('/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const doc = await one(`SELECT * FROM (${STATS}) x WHERE x.id=$1`, [id]);
  if (!doc) return res.status(404).json({ error: 'Doctor not found' });
  const [inpatients, clinic, trend, mix] = await Promise.all([
    many(`SELECT p.id, p.name, p.uhid, date_part('year', age(p.dob))::int AS age, p.gender, a.diagnosis, a.admitted_at, w.name AS ward, b.code AS bed,
                 (SELECT news2 FROM vitals v WHERE v.patient_id=p.id ORDER BY recorded_at DESC LIMIT 1) AS news2,
                 (SELECT count(*) FROM alerts x WHERE x.patient_id=p.id AND x.status='open')::int AS alerts
            FROM admissions a JOIN patients p ON p.id=a.patient_id JOIN beds b ON b.id=a.bed_id JOIN wards w ON w.id=b.ward_id
           WHERE a.doctor_id=$1 AND a.status='admitted' ORDER BY alerts DESC, news2 DESC NULLS LAST LIMIT 40`, [id]),
    one(`SELECT count(*) FILTER (WHERE status='done')::int AS done, count(*) FILTER (WHERE status='waiting')::int AS waiting,
                count(*) FILTER (WHERE status='in_consult')::int AS in_consult, count(*) FILTER (WHERE status='booked')::int AS booked
           FROM op_visits WHERE doctor_id=$1 AND visit_at >= ${TODAY}`, [id]),
    many(`SELECT to_char(d, 'DD Mon') AS label,
                 (SELECT count(*) FROM op_visits v WHERE v.doctor_id=$1 AND v.status='done' AND (v.visit_at AT TIME ZONE 'Asia/Kolkata')::date = d::date)::int AS op,
                 (SELECT count(*) FROM admissions a WHERE a.doctor_id=$1 AND (a.admitted_at AT TIME ZONE 'Asia/Kolkata')::date = d::date)::int AS ip
            FROM generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date - 13, (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day') d`, [id]),
    many(`SELECT p.payer AS label, count(*)::int AS value FROM admissions a JOIN patients p ON p.id=a.patient_id WHERE a.doctor_id=$1 AND a.admitted_at > now() - interval '90 days' GROUP BY p.payer ORDER BY 2 DESC`, [id]),
  ]);
  await audit(req, 'doctor.view', 'staff', id, { outcome: 'viewed' });
  res.json({ doctor: doc, inpatients, clinic, trend, mix });
}));

export default router;
