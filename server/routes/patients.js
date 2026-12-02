import { Router } from 'express';
import { one, many } from '../db.js';
import { requireModule, wrap } from '../auth.js';
import { audit } from '../audit.js';

const router = Router();

router.get('/', requireModule('patients'), wrap(async (req, res) => {
  const term = String(req.query.q || '').trim();
  let rows;
  const base = `SELECT p.id, p.uhid, p.name, p.gender, date_part('year', age(p.dob))::int AS age, p.phone, p.city, p.payer, p.insurer, p.abha,
                       a.ip_no, b.code AS bed, w.name AS ward
                  FROM patients p
                  LEFT JOIN admissions a ON a.patient_id=p.id AND a.status='admitted'
                  LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id`;
  if (!term) {
    rows = await many(`${base} WHERE a.id IS NOT NULL
      ORDER BY EXISTS (SELECT 1 FROM alerts x WHERE x.patient_id=p.id AND x.status='open') DESC,
               (w.kind IN ('icu','hdu','picu','nicu')) DESC, a.admitted_at DESC LIMIT 30`);
  } else if (/^\d{4,}$/.test(term)) {
    rows = await many(`${base} WHERE p.phone LIKE $1 ORDER BY p.id DESC LIMIT 30`, [`%${term}%`]);
  } else if (/^(BSL|IP)/i.test(term)) {
    rows = await many(`${base} WHERE p.uhid ILIKE $1 OR a.ip_no ILIKE $1 ORDER BY p.id LIMIT 30`, [`${term}%`]);
  } else {
    rows = await many(`${base} WHERE lower(p.name) LIKE $1 ORDER BY (a.id IS NULL), p.id DESC LIMIT 30`, [`%${term.toLowerCase()}%`]);
  }
  res.json({ patients: rows, mode: term ? 'search' : 'inpatients' });
}));

router.get('/:id', requireModule('patients'), wrap(async (req, res) => {
  const id = Number(req.params.id);
  const p = await one(`SELECT p.*, date_part('year', age(p.dob))::int AS age FROM patients p WHERE p.id=$1`, [id]);
  if (!p) return res.status(404).json({ error: 'Patient not found' });
  const [admission, admissions, visits, labs, vitals, alerts, er] = await Promise.all([
    one(`SELECT a.*, d.name AS department, s.name AS doctor, b.code AS bed, w.name AS ward, w.kind AS ward_kind, bl.name AS building
           FROM admissions a JOIN departments d ON d.id=a.department_id JOIN staff s ON s.id=a.doctor_id
           LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id LEFT JOIN buildings bl ON bl.id=w.building_id
          WHERE a.patient_id=$1 AND a.status='admitted'`, [id]),
    many(`SELECT a.ip_no, a.admitted_at, a.discharged_at, a.diagnosis, d.name AS department FROM admissions a
           JOIN departments d ON d.id=a.department_id WHERE a.patient_id=$1 AND a.status='discharged' ORDER BY a.admitted_at DESC LIMIT 10`, [id]),
    many(`SELECT v.visit_at, v.token_no, v.status, d.name AS department, s.name AS doctor FROM op_visits v
           JOIN departments d ON d.id=v.department_id JOIN staff s ON s.id=v.doctor_id WHERE v.patient_id=$1 ORDER BY v.visit_at DESC LIMIT 10`, [id]),
    many(`SELECT test_code, test_name, value, unit, ref_low, ref_high, flag, resulted_at FROM lab_results WHERE patient_id=$1 ORDER BY resulted_at DESC LIMIT 60`, [id]),
    many(`SELECT hr, sbp, dbp, spo2, rr, temp, news2, recorded_at FROM vitals WHERE patient_id=$1 ORDER BY recorded_at DESC LIMIT 24`, [id]),
    many(`SELECT id, severity, category, title, status, created_at FROM alerts WHERE patient_id=$1 ORDER BY created_at DESC LIMIT 20`, [id]),
    many(`SELECT triage, complaint, arrived_at, status FROM er_visits WHERE patient_id=$1 ORDER BY arrived_at DESC LIMIT 5`, [id]),
  ]);
  await audit(req, 'patient.view', 'patient', id, { uhid: p.uhid });
  res.json({ patient: p, admission, admissions, visits, labs, vitals, alerts, er });
}));

export default router;
