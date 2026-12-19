// Demo stand-in for the laboratory system. In a hospital, results arrive from the lab analysers through
// an interface (LIS / HL7). Here a simulated analyser picks up each ordered test, marks the sample
// collected, then returns a result shaped by the patient's diagnosis and earlier values, so the AI
// monitor has something real to react to. Runs only in the demo environment, sped up for a live demo.
import { one, many, q } from '../db.js';
import { emitEvent } from '../events.js';
import { LAB_TESTS, LAB_DP, labFlag, round } from '../lib/clinical.js';

const SPEED = { urgent: { collect: 20, result: 45 }, routine: { collect: 45, result: 100 } }; // seconds, demo pace
// Orders for anyone else wait longer, so a lab technician signed in to the demo gets to collect and result them first.
const SLOW = 6;

// Diagnoses that push particular tests out of range. 'rise' continues an upward trend on repeat tests.
const BIAS = [
  [/kidney|renal|\bAKI\b|nephr/i, { CREAT: [2.2, 3.0, 'rise'], K: [6.1, 6.5] }],
  [/coronary|STEMI|NSTEMI|myocard|angina|chest pain|chest discomfort|heart attack/i, { TROP: [70, 140, 'rise'] }],
  [/sepsis|pneumonia|infection|cellulitis/i, { WBC: [14, 22], LACT: [2.4, 3.6] }],
  [/anaemi|bleed|haemorrhag/i, { HB: [6.0, 7.6] }],
  [/diabet|DKA|hyperglyc/i, { GLU: [320, 470] }],
  [/liver|cirrho|hepat/i, { INR: [1.6, 2.4], PLT: [70, 120] }],
];
const between = ([a, b]) => a + Math.random() * (b - a);

async function valueFor(order) {
  const t = LAB_TESTS[order.test_code];
  const last = await one(`SELECT value FROM lab_results WHERE patient_id=$1 AND test_code=$2 ORDER BY resulted_at DESC LIMIT 1`, [order.patient_id, order.test_code]);
  const rule = BIAS.filter(([re]) => re.test(order.diagnosis || '')).map(([, r]) => r[order.test_code]).find(Boolean);
  let v;
  if (rule) {
    v = last && rule[2] === 'rise' && Number(last.value) > t.high ? Number(last.value) * (1.3 + Math.random() * 0.25) : between(rule);
  } else if (last) {
    v = Number(last.value) * (0.96 + Math.random() * 0.08);
  } else {
    v = between(t.normal);
  }
  return round(v, LAB_DP[order.test_code]);
}

async function tick() {
  const due = await many(
    `SELECT o.*, p.name, COALESCE(a.diagnosis, (SELECT v.diagnosis FROM op_visits v WHERE v.patient_id=o.patient_id AND v.diagnosis IS NOT NULL AND v.visit_at > now() - interval '1 day' ORDER BY v.id DESC LIMIT 1)) AS diagnosis, w.building_id FROM lab_orders o JOIN patients p ON p.id=o.patient_id
       LEFT JOIN admissions a ON a.id=o.admission_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
      WHERE (o.status='ordered' AND o.ordered_at < now() - make_interval(secs => (CASE o.priority WHEN 'urgent' THEN ${SPEED.urgent.collect} ELSE ${SPEED.routine.collect} END)
                * CASE WHEN o.patient_id IN (SELECT patient_id FROM account_members) THEN 1 ELSE ${SLOW} END))
         OR (o.status='collected' AND o.collected_at < now() - make_interval(secs => (CASE o.priority WHEN 'urgent' THEN ${SPEED.urgent.result} ELSE ${SPEED.routine.result} END)
                * CASE WHEN o.patient_id IN (SELECT patient_id FROM account_members) THEN 1 ELSE ${SLOW} END))
      ORDER BY o.id LIMIT 20`,
  );
  const collected = new Map();
  for (const o of due) {
    if (o.status === 'ordered') {
      await q(`UPDATE lab_orders SET status='collected', collected_at=now() WHERE id=$1 AND status='ordered'`, [o.id]);
      const k = o.patient_id;
      if (!collected.has(k)) collected.set(k, { o, tests: [] });
      collected.get(k).tests.push(LAB_TESTS[o.test_code]?.name || o.test_code);
      continue;
    }
    const t = LAB_TESTS[o.test_code];
    const value = await valueFor(o);
    const flag = labFlag(o.test_code, value);
    const lab = await one(
      `INSERT INTO lab_results (patient_id, admission_id, test_code, test_name, value, unit, ref_low, ref_high, flag, resulted_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now()) RETURNING id`,
      [o.patient_id, o.admission_id, o.test_code, t.name, value, t.unit, t.low, t.high, flag]);
    const upd = await one(`UPDATE lab_orders SET status='resulted', resulted_at=now(), result_id=$2 WHERE id=$1 AND status='collected' RETURNING id`, [o.id, lab.id]);
    if (!upd) continue;
    await emitEvent({
      type: 'lab.result', module: 'Laboratory', summary: `${t.name} resulted for ${o.name}: ${value} ${t.unit}${flag !== 'normal' ? ` (${flag})` : ''}`,
      entity: 'lab_result', entityId: lab.id, patientId: o.patient_id, buildingId: o.building_id, payload: { labId: lab.id, code: o.test_code, value, flag, orderId: o.id },
    });
  }
  for (const { o, tests } of collected.values()) {
    await emitEvent({ type: 'lab.collected', module: 'Laboratory', summary: `Samples collected from ${o.name}: ${tests.join(', ')}`, entity: 'patient', entityId: o.patient_id, patientId: o.patient_id, buildingId: o.building_id });
  }
}

let running = false;
export function startAnalyser() {
  setInterval(async () => {
    if (running) return;
    running = true;
    try { await tick(); } catch (e) { console.error('[analyser]', e.message); } finally { running = false; }
  }, 5000);
}
