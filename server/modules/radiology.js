// Radiology: doctors order scans from the patient's record, the scan is done, a radiologist writes and signs
// the report, and the report reaches the doctor, the record and the patient's phone. Each step is an event.
import { Router } from 'express';
import { one, many, q } from '../db.js';
import { requireModule, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { emitEvent } from '../events.js';
import { current, treats } from '../routes/care.js';

export const ROOMS = { 'X-ray': ['X-ray room 1', 'X-ray room 2'], CT: ['CT scanner 1'], MRI: ['MRI 1.5T'], Ultrasound: ['Ultrasound room 1', 'Ultrasound room 2'], Mammography: ['Mammography room'] };
export const PLACE = 'Radiology, ground floor, Main Tower';

// Report starting points for the radiologist. The radiologist edits and signs; nothing is signed automatically
// except by the live simulator's synthetic radiologists.
export const TEMPLATES = {
  'XR-CHEST': { normal: ['Lungs are clear. No consolidation, effusion or pneumothorax. Heart size is normal. Costophrenic angles are clear.', 'Normal chest X-ray.'],
    abnormal: ['Patchy consolidation in the right lower zone with air bronchograms. No pneumothorax. Heart size is normal.', 'Right lower lobe consolidation, likely pneumonia.'],
    critical: ['Large right-sided pneumothorax with partial collapse of the right lung. Mediastinum is shifted to the left.', 'Large right pneumothorax with mediastinal shift.'] },
  'XR-ABD': { normal: ['Normal bowel gas pattern. No dilated loops. No free air under the diaphragm.', 'Normal abdominal X-ray.'],
    abnormal: ['Multiple dilated small-bowel loops with air-fluid levels. No free air.', 'Features of small-bowel obstruction.'],
    critical: ['Free air under both domes of the diaphragm.', 'Pneumoperitoneum, suggesting bowel perforation.'] },
  'XR-KNEE': { normal: ['Joint spaces are preserved. No fracture or dislocation.', 'Normal knee X-ray.'],
    abnormal: ['Medial joint-space narrowing with marginal osteophytes and subchondral sclerosis.', 'Moderate osteoarthritis of the knee.'] },
  'XR-SPINE': { normal: ['Normal alignment. Vertebral heights and disc spaces are preserved.', 'Normal lumbar spine.'],
    abnormal: ['Reduced L4–L5 disc space with anterior osteophytes.', 'Degenerative change at L4–L5.'] },
  'CT-BRAIN': { normal: ['No intracranial haemorrhage, mass or infarct. Ventricles and sulci are normal for age. Midline structures are central.', 'Normal plain CT brain.'],
    abnormal: ['Hypodensity in the left basal ganglia, consistent with an old lacunar infarct. No haemorrhage.', 'Old left lacunar infarct; no acute abnormality.'],
    critical: ['Hyperdense crescentic collection over the right convexity, 11 mm thick, with 6 mm midline shift to the left.', 'Acute right subdural haematoma with midline shift.'] },
  'CT-CHEST': { normal: ['Lung parenchyma is normal. No nodules, consolidation or interstitial change.', 'Normal HRCT chest.'],
    abnormal: ['Bilateral peripheral ground-glass opacities in the lower lobes.', 'Bilateral ground-glass opacities; infective or inflammatory.'] },
  'CT-ABD': { normal: ['Liver, gallbladder, pancreas, spleen and kidneys are normal. No free fluid or collection.', 'Normal CT abdomen and pelvis.'],
    abnormal: ['Inflamed appendix, 11 mm, with surrounding fat stranding. No perforation or abscess.', 'Acute appendicitis without perforation.'],
    critical: ['Free intraperitoneal air and fluid with a defect in the anterior wall of the duodenum.', 'Perforated duodenal ulcer with pneumoperitoneum.'] },
  CTPA: { normal: ['Pulmonary arteries opacify well. No filling defect.', 'No pulmonary embolism.'],
    critical: ['Filling defects in the right and left lower-lobe pulmonary arteries. Right ventricle is dilated.', 'Bilateral pulmonary embolism with right-heart strain.'] },
  'MRI-BRAIN': { normal: ['No restricted diffusion, mass or abnormal enhancement. Ventricles are normal.', 'Normal MRI brain.'],
    abnormal: ['Scattered small white-matter hyperintensities in both frontal lobes.', 'Mild small-vessel ischaemic change.'],
    critical: ['Restricted diffusion in the left middle cerebral artery territory.', 'Acute left MCA territory infarct.'] },
  'MRI-SPINE': { normal: ['Normal alignment and signal. No disc herniation or canal stenosis.', 'Normal MRI lumbar spine.'],
    abnormal: ['L4–L5 disc protrusion indenting the left traversing nerve root.', 'L4–L5 disc protrusion with left nerve-root compression.'] },
  'MRI-KNEE': { normal: ['Menisci and ligaments are intact. No joint effusion.', 'Normal MRI knee.'],
    abnormal: ['Oblique tear of the posterior horn of the medial meniscus. Small joint effusion.', 'Medial meniscal tear.'] },
  'USG-ABD': { normal: ['Liver is normal in size and echotexture. Gallbladder, pancreas, spleen and kidneys are normal.', 'Normal ultrasound abdomen.'],
    abnormal: ['Multiple gallstones, the largest 14 mm. Gallbladder wall is not thickened.', 'Cholelithiasis without cholecystitis.'] },
  'USG-PELV': { normal: ['Uterus and both ovaries are normal. No free fluid.', 'Normal pelvic ultrasound.'],
    abnormal: ['Simple cyst in the right ovary, 32 mm.', 'Simple right ovarian cyst.'] },
  'USG-DOPP': { normal: ['Deep veins of the left lower limb are compressible with normal flow.', 'No deep vein thrombosis.'],
    critical: ['Non-compressible left common femoral and popliteal veins with echogenic thrombus.', 'Acute deep vein thrombosis, left lower limb.'] },
  MAMMO: { normal: ['Scattered fibroglandular density. No mass, distortion or suspicious calcification.', 'BI-RADS 1: negative.'],
    abnormal: ['Benign-appearing calcifications in the left upper outer quadrant.', 'BI-RADS 2: benign finding.'] },
};

// Words that, in a report, mean the doctor must hear today. The AI reads every signed report for them.
export const CRITICAL_WORDS = ['pneumothorax', 'pneumoperitoneum', 'free air', 'haemorrhage', 'hemorrhage', 'subdural', 'extradural', 'midline shift',
  'pulmonary embolism', 'perforat', 'dissection', 'acute infarct', 'mca territory infarct', 'deep vein thrombosis', 'torsion', 'ruptured'];
// A word only counts when the clause does not deny it ("no pneumothorax", "without perforation").
export function criticalWordIn(text) {
  for (const clause of String(text || '').toLowerCase().split(/[.;:\n]| but /)) {
    for (const w of CRITICAL_WORDS) {
      const at = clause.indexOf(w);
      if (at < 0) continue;
      if (/\b(no|without|not|negative for|rule out|ruled out|nor)\b/.test(clause.slice(0, at))) continue;
      return w;
    }
  }
  return null;
}

const roomFor = (modality, id) => { const rs = ROOMS[modality]; return rs[id % rs.length]; };

// ---------- the three steps ----------
export async function orderScan({ patientId, admissionId, code, priority, note, userId, doctorStaffId, by }) {
  const c = await one(`SELECT * FROM imaging_catalogue WHERE code=$1`, [code]);
  if (!c) throw Object.assign(new Error('Choose a scan'), { status: 400 });
  const p = await one(`SELECT name, payer FROM patients WHERE id=$1`, [patientId]);
  const o = await one(
    `INSERT INTO imaging_orders (patient_id, admission_id, code, priority, clinical_note, status, ordered_by, ordering_doctor_id, price)
     VALUES ($1,$2,$3,$4,$5,'ordered',$6,$7,$8) RETURNING *`, [patientId, admissionId || null, code, priority, note || null, userId, doctorStaffId || null, c.price]);
  const room = roomFor(c.modality, o.id);
  await q(`UPDATE imaging_orders SET room=$2 WHERE id=$1`, [o.id, room]);
  // Outpatients get a bill now (paid at the desk or on the app); inpatients' scans go on the final bill.
  if (!admissionId) {
    const b = await one(`INSERT INTO bills (bill_no, patient_id, category, department_id, amount, paid, payer, created_at)
      VALUES ($1,$2,'radiology',(SELECT id FROM departments WHERE code='RAD'),$3,0,$4,now()) RETURNING id`, [`RAD${o.id}`, patientId, c.price, p.payer]);
    await q(`UPDATE imaging_orders SET bill_id=$2 WHERE id=$1`, [o.id, b.id]);
  }
  await emitEvent({ type: 'rad.ordered', module: 'Radiology', summary: `${priority === 'urgent' ? 'Urgent' : 'Routine'} ${c.name} ordered for ${p.name}`,
    entity: 'imaging_order', entityId: o.id, patientId, payload: { orderId: o.id, code, priority, room, by } });
  return { ...o, room, name: c.name };
}

export async function performScan(id, by) {
  const o = await one(`UPDATE imaging_orders SET status='done', performed_at=now(), performed_by=$2 WHERE id=$1 AND status='ordered' RETURNING *`, [id, by]);
  if (!o) throw Object.assign(new Error('This scan is not waiting to be done'), { status: 409 });
  const x = await one(`SELECT c.name, p.name AS patient FROM imaging_catalogue c, patients p WHERE c.code=$1 AND p.id=$2`, [o.code, o.patient_id]);
  await emitEvent({ type: 'rad.performed', module: 'Radiology', summary: `${x.name} done for ${x.patient} in ${o.room}`, entity: 'imaging_order', entityId: o.id, patientId: o.patient_id, payload: { orderId: o.id, code: o.code } });
  return o;
}

export async function signReport(id, { findings, impression, critical }, by) {
  const o = await one(`UPDATE imaging_orders SET status='reported', reported_at=now(), reported_by=$2, findings=$3, impression=$4, critical=$5
                        WHERE id=$1 AND status='done' RETURNING *`, [id, by, findings, impression, !!critical]);
  if (!o) throw Object.assign(new Error('This scan is not waiting for a report'), { status: 409 });
  const x = await one(`SELECT c.name, p.name AS patient FROM imaging_catalogue c, patients p WHERE c.code=$1 AND p.id=$2`, [o.code, o.patient_id]);
  await emitEvent({ type: 'rad.reported', module: 'Radiology', summary: `${x.name} reported for ${x.patient}${o.critical ? ' — critical finding' : ''}`,
    entity: 'imaging_order', entityId: o.id, patientId: o.patient_id, payload: { orderId: o.id, code: o.code, critical: o.critical, impression } });
  return o;
}

// ---------- routes ----------
const router = Router();
const fail = (res, code, error) => { res.status(code).json({ error }); return null; };
const clean = (s, max = 4000) => String(s ?? '').trim().slice(0, max);
const send = (res, e) => { if (e.status) return fail(res, e.status, e.message); throw e; };

router.get('/catalogue', wrap(async (req, res) => {
  res.json(await many(`SELECT code, name, modality, price FROM imaging_catalogue ORDER BY modality, name`));
}));

// The doctor orders from the patient's record (treating doctor only, as for tests).
router.post('/patients/:id/orders', requireModule('orders'), wrap(async (req, res) => {
  const c = await current(Number(req.params.id));
  if (!c) return fail(res, 404, 'Patient not found');
  if (!(await treats(req.user, c))) return fail(res, 403, 'Only the treating doctor can order scans for this patient');
  const priority = req.body?.priority === 'urgent' ? 'urgent' : 'routine';
  try {
    const o = await orderScan({ patientId: c.patient_id, admissionId: c.id, code: String(req.body?.code || ''), priority, note: clean(req.body?.note, 300), userId: req.user.uid, doctorStaffId: req.user.staffId, by: req.user.username });
    await audit(req, 'rad.order', 'patient', c.patient_id, { code: o.code, priority, outcome: 'saved' });
    res.status(201).json({ id: o.id, room: o.room });
  } catch (e) { send(res, e); }
}));

const LIST = `SELECT o.id, o.code, c.name AS scan, c.modality, o.priority, o.status, o.clinical_note, o.ordered_at, o.performed_at, o.reported_at,
       o.room, o.performed_by, o.reported_by, o.findings, o.impression, o.critical,
       round(extract(epoch FROM (COALESCE(o.reported_at, now()) - o.ordered_at))/60)::int AS age_min,
       CASE WHEN o.priority='urgent' THEN c.urgent_tat_min ELSE c.tat_min END AS tat_min,
       p.id AS patient_id, p.name AS patient, p.uhid, p.gender, date_part('year', age(p.dob))::int AS age,
       w.name AS ward, b.code AS bed, COALESCE(s.name, u.display_name) AS doctor
  FROM imaging_orders o JOIN imaging_catalogue c ON c.code=o.code JOIN patients p ON p.id=o.patient_id
  LEFT JOIN admissions a ON a.id=o.admission_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
  LEFT JOIN staff s ON s.id=o.ordering_doctor_id LEFT JOIN users u ON u.id=o.ordered_by`;

router.get('/worklist', requireModule('radiology'), wrap(async (req, res) => {
  const [toScan, toReport, reported, today] = await Promise.all([
    many(`${LIST} WHERE o.status='ordered' ORDER BY (o.priority='urgent') DESC, o.ordered_at LIMIT 200`),
    many(`${LIST} WHERE o.status='done' ORDER BY (o.priority='urgent') DESC, o.performed_at LIMIT 200`),
    many(`${LIST} WHERE o.status='reported' AND o.reported_at > now() - interval '24 hours' ORDER BY o.reported_at DESC LIMIT 60`),
    one(`SELECT count(*) FILTER (WHERE o.status='reported')::int AS reported,
                count(*) FILTER (WHERE o.status='reported' AND extract(epoch FROM (o.reported_at - o.ordered_at))/60 <= CASE WHEN o.priority='urgent' THEN c.urgent_tat_min ELSE c.tat_min END)::int AS on_time,
                count(*) FILTER (WHERE o.critical)::int AS critical
           FROM imaging_orders o JOIN imaging_catalogue c ON c.code=o.code
          WHERE o.ordered_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`),
  ]);
  res.json({ toScan, toReport, reported, today, templates: TEMPLATES });
}));

router.post('/orders/:id/done', requireModule('radiology'), wrap(async (req, res) => {
  try {
    const o = await performScan(Number(req.params.id), req.user.name || req.user.username);
    await audit(req, 'rad.performed', 'imaging_order', o.id, { outcome: 'saved' });
    res.json({ ok: true });
  } catch (e) { send(res, e); }
}));

router.post('/orders/:id/report', requireModule('radiology'), wrap(async (req, res) => {
  const findings = clean(req.body?.findings);
  const impression = clean(req.body?.impression, 600);
  if (findings.length < 10) return fail(res, 400, 'Write the findings');
  if (impression.length < 3) return fail(res, 400, 'Write the impression');
  try {
    const o = await signReport(Number(req.params.id), { findings, impression, critical: !!req.body?.critical }, req.user.name || req.user.username);
    await audit(req, 'rad.report', 'imaging_order', o.id, { critical: o.critical, outcome: 'saved' });
    res.json({ ok: true });
  } catch (e) { send(res, e); }
}));

export default router;
