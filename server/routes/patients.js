import { Router } from 'express';
import { criticalWordIn } from '../modules/radiology.js';
import { one, many } from '../db.js';
import { emitEvent } from '../events.js';
import { requireModule, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { permissionsFor } from './care.js';

const router = Router();

// Identifiers are masked at the server, so no screen can show them in full by mistake.
export const maskPhone = (p) => (p ? `${p.slice(0, 2)}xxxxx${p.slice(-3)}` : null);
export const maskAbha = (a) => (a ? `xx-xxxx-xxxx-${a.slice(-4)}` : null);

// The patient list: inpatients, today's outpatients or everyone, with filters, search and pages.
router.get('/', requireModule('patients'), wrap(async (req, res) => {
  const term = String(req.query.q || '').trim();
  const scope = ['inpatients', 'today', 'all'].includes(req.query.scope) ? req.query.scope : (term ? 'all' : 'inpatients');
  const size = Math.min(100, Math.max(10, Number(req.query.size) || 25));
  const page = Math.max(1, Number(req.query.page) || 1);
  const params = [];
  const conds = ['TRUE'];
  if (scope === 'inpatients') conds.push('a.id IS NOT NULL');
  if (scope === 'today') conds.push(`EXISTS (SELECT 1 FROM op_visits v WHERE v.patient_id=p.id AND v.visit_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AND v.status NOT IN ('cancelled','booked'))`);
  if (req.query.ward) { params.push(Number(req.query.ward)); conds.push(`w.id=$${params.length}`); }
  if (req.query.department) { params.push(Number(req.query.department)); conds.push(`a.department_id=$${params.length}`); }
  if (req.query.payer) { params.push(req.query.payer); conds.push(`p.payer=$${params.length}`); }
  if (req.query.alerts === '1') conds.push(`EXISTS (SELECT 1 FROM alerts x WHERE x.patient_id=p.id AND x.status='open')`);
  if (term) {
    if (/^\d{4,}$/.test(term)) { params.push(`%${term}%`); conds.push(`p.phone LIKE $${params.length}`); }
    else if (/^(BSL|IP)/i.test(term)) { params.push(`${term.toUpperCase()}%`); conds.push(`(p.uhid ILIKE $${params.length} OR a.ip_no ILIKE $${params.length})`); }
    else { params.push(`%${term.toLowerCase()}%`); conds.push(`lower(p.name) LIKE $${params.length}`); }
  }
  const from = `FROM patients p
                LEFT JOIN admissions a ON a.patient_id=p.id AND a.status='admitted'
                LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
                LEFT JOIN departments d ON d.id=a.department_id LEFT JOIN staff s ON s.id=a.doctor_id
               WHERE ${conds.join(' AND ')}`;
  const [count, rows] = await Promise.all([
    one(`SELECT count(*)::int AS n ${from}`, params),
    many(`SELECT p.id, p.uhid, p.name, p.gender, date_part('year', age(p.dob))::int AS age, p.phone, p.city, p.payer, p.insurer, p.abha,
                 a.ip_no, a.admitted_at, b.code AS bed, w.name AS ward, d.name AS department, s.name AS doctor,
                 (SELECT count(*) FROM alerts x WHERE x.patient_id=p.id AND x.status='open')::int AS open_alerts
            ${from}
           ORDER BY (SELECT count(*) FROM alerts x WHERE x.patient_id=p.id AND x.status='open') DESC, (w.kind IN ('icu','hdu','picu','nicu')) DESC NULLS LAST, a.admitted_at DESC NULLS LAST, p.id DESC
           LIMIT ${size} OFFSET ${(page - 1) * size}`, params),
  ]);
  res.json({ patients: rows.map((r) => ({ ...r, phone: maskPhone(r.phone), abha: maskAbha(r.abha) })), total: count.n, page, size, scope });
}));

router.get('/filters', requireModule('patients'), wrap(async (req, res) => {
  const [wards, departments] = await Promise.all([
    many(`SELECT id, name FROM wards ORDER BY name`),
    many(`SELECT id, name FROM departments WHERE kind='clinical' ORDER BY name`),
  ]);
  res.json({ wards, departments });
}));

router.get('/:id', requireModule('patients'), wrap(async (req, res) => {
  const id = Number(req.params.id);
  const p = await one(`SELECT p.*, date_part('year', age(p.dob))::int AS age FROM patients p WHERE p.id=$1`, [id]);
  if (!p) return res.status(404).json({ error: 'Patient not found' });
  const [admission, admissions, visits, labs, vitals, alerts, er, orders, notes, can, medicines, imaging, requests] = await Promise.all([
    one(`SELECT a.*, d.name AS department, s.name AS doctor, b.code AS bed, w.name AS ward, w.kind AS ward_kind, bl.name AS building
           FROM admissions a JOIN departments d ON d.id=a.department_id JOIN staff s ON s.id=a.doctor_id
           LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id LEFT JOIN buildings bl ON bl.id=w.building_id
          WHERE a.patient_id=$1 AND a.status='admitted'`, [id]),
    many(`SELECT a.ip_no, a.admitted_at, a.discharged_at, a.diagnosis, d.name AS department, s.name AS doctor FROM admissions a
           JOIN departments d ON d.id=a.department_id JOIN staff s ON s.id=a.doctor_id
          WHERE a.patient_id=$1 AND a.status='discharged' ORDER BY a.admitted_at DESC LIMIT 10`, [id]),
    many(`SELECT v.visit_at, v.token_no, v.status, d.name AS department, s.name AS doctor FROM op_visits v
           JOIN departments d ON d.id=v.department_id JOIN staff s ON s.id=v.doctor_id WHERE v.patient_id=$1 ORDER BY v.visit_at DESC LIMIT 10`, [id]),
    many(`SELECT test_code, test_name, value, unit, ref_low, ref_high, flag, resulted_at FROM lab_results WHERE patient_id=$1 ORDER BY resulted_at DESC LIMIT 60`, [id]),
    many(`SELECT hr, sbp, dbp, spo2, rr, temp, news2, recorded_at FROM vitals WHERE patient_id=$1 ORDER BY recorded_at DESC LIMIT 24`, [id]),
    many(`SELECT a.id, a.rule, a.severity, a.category, a.title, a.explanation, a.why, a.action, a.status, a.created_at, a.ack_at, a.ack_by,
                 a.closed_at, a.closed_by, a.outcome_note, a.escalated, a.escalate_at, a.escalate_role, a.route_role, s.name AS route_staff_name
            FROM alerts a LEFT JOIN staff s ON s.id=a.route_staff_id WHERE a.patient_id=$1 ORDER BY a.created_at DESC LIMIT 30`, [id]),
    many(`SELECT triage, complaint, arrived_at, status FROM er_visits WHERE patient_id=$1 ORDER BY arrived_at DESC LIMIT 5`, [id]),
    many(`SELECT o.id, o.test_code, c.name, o.priority, o.status, o.ordered_at, o.collected_at, o.resulted_at, u.display_name AS ordered_by, r.value, r.unit, r.flag
            FROM lab_orders o JOIN test_catalogue c ON c.code=o.test_code LEFT JOIN users u ON u.id=o.ordered_by LEFT JOIN lab_results r ON r.id=o.result_id
           WHERE o.patient_id=$1 ORDER BY o.ordered_at DESC LIMIT 40`, [id]),
    many(`SELECT id, admission_id, kind, author_name, body, created_at FROM clinical_notes WHERE patient_id=$1 ORDER BY created_at DESC LIMIT 30`, [id]),
    permissionsFor(req.user, id),
    many(`SELECT m.id, m.drug_code, d.name, d.strength, d.form, m.dose, m.route, m.frequency, m.days, m.quantity, m.instructions, m.status,
                 m.warnings, m.override_reason, m.ordered_at, m.dispensed_at, m.dispensed_qty, u.display_name AS ordered_by
            FROM medication_orders m JOIN drugs d ON d.code=m.drug_code LEFT JOIN users u ON u.id=m.ordered_by
           WHERE m.patient_id=$1 ORDER BY (m.status='stopped'), m.ordered_at DESC LIMIT 40`, [id]),
    many(`SELECT o.id, c.name, o.priority, o.status, o.room, o.ordered_at, o.performed_at, o.reported_at, o.reported_by, o.findings, o.impression, o.critical
            FROM imaging_orders o JOIN imaging_catalogue c ON c.code=o.code WHERE o.patient_id=$1 ORDER BY o.ordered_at DESC LIMIT 20`, [id]),
    many(`SELECT c.id, d.name AS department, c.note, c.status, c.created_at, c.decided_by, c.decided_at, c.decision_note, a.doctor_id
            FROM consult_requests c JOIN departments d ON d.id=c.department_id JOIN admissions a ON a.id=c.admission_id WHERE c.patient_id=$1 ORDER BY c.created_at DESC LIMIT 10`, [id]),
  ]);
  await audit(req, 'patient.view', 'patient', id, { uhid: p.uhid });
  // Medicines and procedures are not recorded yet in this build; the report says so instead of guessing.
  res.json({ patient: { ...p, phone: maskPhone(p.phone), abha: maskAbha(p.abha) }, admission, admissions, visits, labs, vitals, alerts, er, orders, notes, can, medicines, requests: requests.map(({ doctor_id: docId, ...r }) => ({ ...r, canAnswer: r.status === 'requested' && (['md', 'admin'].includes(req.user.role) || (req.user.role === 'doctor' && req.user.staffId === docId)) })), imaging: imaging.map((o) => ({ ...o, critical: o.critical || (o.status === 'reported' && !!criticalWordIn(`${o.impression} ${o.findings}`)) })), treatments: [] });
}));

export default router;

// The treating doctor (or the medical director) answers a family's request for another specialist's opinion.
router.post('/:id/requests/:rid', requireModule('patients'), wrap(async (req, res) => {
  const pid = Number(req.params.id);
  const r = await one(`SELECT c.*, a.doctor_id FROM consult_requests c JOIN admissions a ON a.id=c.admission_id WHERE c.id=$1 AND c.patient_id=$2`, [Number(req.params.rid), pid]);
  if (!r) return res.status(404).json({ error: 'Request not found' });
  if (!(req.user.role === 'md' || req.user.role === 'admin' || (req.user.role === 'doctor' && req.user.staffId === r.doctor_id))) return res.status(403).json({ error: 'Only the treating doctor can answer this request' });
  if (r.status !== 'requested') return res.status(409).json({ error: 'This request has already been answered' });
  const accept = req.body?.decision === 'accept';
  const note = String(req.body?.note || '').trim().slice(0, 300) || null;
  await one(`UPDATE consult_requests SET status=$2, decided_by=$3, decided_at=now(), decision_note=$4 WHERE id=$1 RETURNING id`, [r.id, accept ? 'accepted' : 'declined', req.user.name, note]);
  await audit(req, accept ? 'ip.consult_accept' : 'ip.consult_decline', 'consult_request', r.id, { outcome: 'saved' });
  const dep = await one('SELECT name FROM departments WHERE id=$1', [r.department_id]);
  await emitEvent({ type: 'ip.consult_decided', module: 'Inpatient', summary: `${req.user.name} ${accept ? 'arranged' : 'declined'} a ${dep.name} opinion requested by the family`, entity: 'consult_request', entityId: r.id, patientId: pid });
  res.json({ ok: true });
}));
