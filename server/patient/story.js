// Demo only. "Play the full story" on the Patient journey screen plays one patient's journey end to end, so a
// single presenter can show it: book → visit → consultation → lab reports → doctor's immediate action →
// admission → treatment → monitoring. Every step is a normal action written to the event stream, so the
// patient's phone, every staff screen and the AI monitor react exactly as they would to real staff.
// A real person always comes first: if the presenter taps on the phone, or a doctor acts on their own screen,
// the story waits for them and only fills in what nobody did.
import { one, many, q, pool } from '../db.js';
import { config } from '../config.js';
import { emitEvent } from '../events.js';
import { audit } from '../audit.js';
import { istDateStr, istParts } from '../lib/time.js';
import { news2, news2RedFlag, LAB_TESTS } from '../lib/clinical.js';
import { checkPrescription } from '../ai/medcheck.js';
import { dispenseOrder } from '../routes/pharmacy.js';
import { createBooking } from '../routes/patientApp.js';
import { doctorInfo, roomFor, sessionsOn, sessionQueue } from './core.js';
import { callVisit, completeVisit } from './flow.js';
import { DEMO_PATIENT_PHONE } from '../seed/demoUsers.js';

const AUTOPILOT = { user: { uid: null, username: 'demo-autopilot', role: 'system' } };
const ago = (t, s) => t && Date.now() - new Date(t).getTime() > s * 1000;
const WORKING_DIAGNOSIS = 'Chest discomfort on exertion — rule out heart attack';
const ADMIT_DIAGNOSIS = 'Suspected NSTEMI — chest discomfort with raised troponin';
const TREATMENT = [
  { drug: 'ASP75', dose: '4 tablets (300 mg)', frequency: 'STAT', days: 1, quantity: 4, instructions: 'Loading dose, chew' },
  { drug: 'CLOP75', dose: '1 tablet', frequency: 'OD', days: 5, quantity: 5, instructions: null },
  { drug: 'ATOR40', dose: '1 tablet', frequency: 'HS', days: 5, quantity: 5, instructions: 'At night' },
  { drug: 'ENOX40', dose: '40 mg', frequency: 'BD', days: 3, quantity: 6, instructions: 'Subcutaneous' },
];

export async function activeStory() {
  return one(`SELECT * FROM demo_stories WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1`);
}

async function doctorUser(staffId) {
  return (await one(`SELECT id FROM users WHERE staff_id=$1`, [staffId]))?.id || 0;
}

// Start: book the demo patient with the demo cardiologist in the session running now.
export async function startStory(by) {
  if (!config.demo) throw Object.assign(new Error('The story plays only in the demo'), { status: 400 });
  const acct = await one(`SELECT id FROM patient_accounts WHERE phone=$1`, [DEMO_PATIENT_PHONE]);
  const self = acct && await one(`SELECT p.id, p.name FROM account_members m JOIN patients p ON p.id=m.patient_id WHERE m.account_id=$1 AND m.relation='Self'`, [acct.id]);
  const doc = await one(`SELECT s.id FROM staff s JOIN users u ON u.staff_id=s.id WHERE u.username='doctor'`);
  if (!self || !doc) throw Object.assign(new Error('The demo family is missing. Reset the demo hospital and try again.'), { status: 409 });

  // Finish anything left from an earlier run, so the story always starts from the same place: the earlier
  // run's tests, checks and medicines are cleared (synthetic demo patient only) and its alerts closed.
  const prev = await one(`SELECT min(started_at) AS t FROM demo_stories WHERE patient_id=$1`, [self.id]);
  if (prev?.t) {
    for (const t of ['lab_orders', 'medication_orders']) await q(`DELETE FROM ${t} WHERE patient_id=$1 AND ordered_at >= $2`, [self.id, prev.t]);
    await q(`DELETE FROM lab_results WHERE patient_id=$1 AND resulted_at >= $2`, [self.id, prev.t]);
    await q(`DELETE FROM vitals WHERE patient_id=$1 AND recorded_at >= $2`, [self.id, prev.t]);
    await q(`UPDATE alerts SET status='resolved', closed_at=COALESCE(closed_at, now()), closed_by=COALESCE(closed_by, 'demo restart'), dedupe_key=NULL WHERE patient_id=$1 AND created_at >= $2`, [self.id, prev.t]);
  }
  await q(`UPDATE demo_stories SET ended_at=now() WHERE ended_at IS NULL`);
  await q(`UPDATE op_visits SET status='cancelled' WHERE patient_id=$1 AND source='app' AND status IN ('booked','waiting')`, [self.id]);
  await q(`UPDATE op_visits SET status='done', done_at=now() WHERE patient_id=$1 AND source='app' AND status='in_consult'`, [self.id]);
  const old = await one(`UPDATE admissions SET status='discharged', discharged_at=now() WHERE patient_id=$1 AND status='admitted' RETURNING id, bed_id`, [self.id]);
  if (old) {
    await q(`UPDATE beds SET status='vacant', status_since=now() WHERE id=$1`, [old.bed_id]);
    await emitEvent({ type: 'ip.discharge', module: 'Inpatient', summary: `${self.name} discharged (demo story restarted)`, entity: 'admission', entityId: old.id, patientId: self.id, payload: { demoReset: true } });
  }
  const date = istDateStr();
  const s = sessionsOn(date).find((x) => x.key === 'demo') || sessionsOn(date).find((x) => Date.now() >= x.startAt.getTime() - 30 * 60000 && Date.now() < x.endAt.getTime() - 20 * 60000);
  if (!s) throw Object.assign(new Error('No clinic session is open right now'), { status: 409 });
  const d = await doctorInfo(doc.id);
  const visit = await createBooking({ aid: acct.id, pid: self.id, d, date, s, mode: 'upi', channel: 'app' });
  const row = await one(`INSERT INTO demo_stories (visit_id, patient_id, started_at) SELECT $1, $2, booked_at - interval '1 second' FROM op_visits WHERE id=$1 RETURNING *`, [visit.id, self.id]);
  return { id: row.id, visitId: visit.id, by };
}

// ---------- the story, one step at a time ----------
async function tick() {
  const st = await activeStory();
  if (!st) return;
  const v = await one(`SELECT v.*, v.visit_date::text AS vdate, p.name FROM op_visits v JOIN patients p ON p.id=v.patient_id WHERE v.id=$1`, [st.visit_id]);
  if (!v || v.status === 'cancelled') { await q(`UPDATE demo_stories SET ended_at=now() WHERE id=$1`, [st.id]); return; }
  const d = await doctorInfo(v.doctor_id);

  // 1–2. The patient: on the way after the "time to leave" message, then the QR at the entrance.
  if (v.status === 'booked') {
    if (v.leave_alert_at && !v.on_the_way_at && ago(v.leave_alert_at, 10)) {
      await q('UPDATE op_visits SET on_the_way_at=now() WHERE id=$1', [v.id]);
      await emitEvent({ type: 'op.on_the_way', module: 'Patient app', summary: `${v.name} (token ${v.token_no}, ${d.name}) is on the way`, entity: 'op_visit', entityId: v.id, patientId: v.patient_id, buildingId: d.building_id, payload: { channel: 'app' } });
    } else if (v.on_the_way_at && ago(v.on_the_way_at, 12)) {
      const up = await one(`UPDATE op_visits SET status='waiting', checked_in_at=now(), visit_at=now() WHERE id=$1 AND status='booked' RETURNING id`, [v.id]);
      if (up) await emitEvent({ type: 'op.checkin', module: 'Patient app', summary: `${v.name} checked in by scanning the entrance QR — token ${v.token_no}, ${d.name}`, entity: 'op_visit', entityId: v.id, patientId: v.patient_id, buildingId: d.building_id, payload: { channel: 'app', token: v.token_no, doctorId: d.id } });
    }
    return;
  }

  // 3. Consultation: the clinic nurse's checks, the call, and the doctor's orders.
  if (v.status === 'waiting') {
    const vit = await one(`SELECT 1 FROM vitals WHERE patient_id=$1 AND recorded_at >= $2`, [v.patient_id, v.checked_in_at]);
    if (!vit && ago(v.checked_in_at, 8)) {
      const x = { hr: 104, sbp: 152, dbp: 94, spo2: 96, rr: 20, temp: 36.8 };
      await q(`INSERT INTO vitals (patient_id, hr, sbp, dbp, spo2, rr, temp, consciousness, news2, recorded_at) VALUES ($1,$2,$3,$4,$5,$6,$7,'A',$8,now())`,
        [v.patient_id, x.hr, x.sbp, x.dbp, x.spo2, x.rr, x.temp, news2(x)]);
      await emitEvent({ type: 'op.vitals', module: 'Nursing', summary: `Clinic nurse recorded vitals for ${v.name} (token ${v.token_no}): pulse ${x.hr}, BP ${x.sbp}/${x.dbp}, SpO₂ ${x.spo2}%`, entity: 'op_visit', entityId: v.id, patientId: v.patient_id });
    } else if (vit && ago(v.checked_in_at, 20)) {
      const qd = await sessionQueue(v.doctor_id, v.vdate, v.session);
      if (!qd.current) await callVisit(v.id, 'autopilot');
    }
    return;
  }
  const ordered = await one(`SELECT 1 FROM lab_orders WHERE patient_id=$1 AND test_code='TROP' AND ordered_at >= $2`, [v.patient_id, st.started_at]);
  if (!ordered && ((v.status === 'in_consult' && ago(v.called_at, 30)) || v.status === 'done')) {
    await q(`UPDATE op_visits SET diagnosis=$2 WHERE id=$1`, [v.id, WORKING_DIAGNOSIS]);
    const by = await doctorUser(v.doctor_id);
    const tests = await many(`SELECT code, name, price FROM test_catalogue WHERE code IN ('TROP','K','CREAT') ORDER BY array_position(ARRAY['TROP','K','CREAT'], code)`);
    const ids = [];
    for (const t of tests) ids.push((await one(`INSERT INTO lab_orders (patient_id, test_code, priority, status, ordered_by, price) VALUES ($1,$2,'urgent','ordered',$3,$4) RETURNING id`, [v.patient_id, t.code, by, t.price])).id);
    await emitEvent({ type: 'lab.ordered', module: 'Laboratory', summary: `Urgent tests ordered for ${v.name}: ${tests.map((t) => t.name).join(', ')}`, entity: 'patient', entityId: v.patient_id, patientId: v.patient_id, buildingId: d.building_id, payload: { orderIds: ids, priority: 'urgent', waitForResults: true } });
    await audit(AUTOPILOT, 'lab.order', 'patient', v.patient_id, { tests: tests.map((t) => t.code), via: 'demo story', outcome: 'saved' });
    if (v.status === 'in_consult') await completeVisit(v.id, 'autopilot');
    return;
  }

  // 4–5. Lab reports and the doctor's immediate action: the AI's alert, the doctor taking it, the patient called back.
  let alert = st.alert_id ? await one(`SELECT * FROM alerts WHERE id=$1`, [st.alert_id])
    : await one(`SELECT * FROM alerts WHERE patient_id=$1 AND rule='lab.op_result' AND created_at >= $2 ORDER BY id LIMIT 1`, [v.patient_id, st.started_at]);
  if (alert && !st.alert_id) await q(`UPDATE demo_stories SET alert_id=$2 WHERE id=$1`, [st.id, alert.id]);
  if (!alert) return;
  if (alert.status === 'open' && ago(alert.created_at, 20)) {
    alert = await one(`UPDATE alerts SET status='acknowledged', ack_at=now(), ack_by=$2, acted_at=now(), acted_by=$2 WHERE id=$1 AND status='open' RETURNING *`, [alert.id, d.name]) || alert;
    await emitEvent({ type: 'alert.acknowledged', module: 'AI monitor', summary: `${d.name} is handling: ${alert.title}`, entity: 'alert', entityId: alert.id, patientId: alert.patient_id });
    return;
  }
  if (alert.status === 'open') return;
  if (!st.recall_at) {
    await q(`UPDATE demo_stories SET recall_at=now() WHERE id=$1`, [st.id]);
    await emitEvent({ type: 'op.recall', module: 'OP', summary: `${d.name} called ${v.name} back to ${roomFor(d).label} about the troponin report`, entity: 'op_visit', entityId: v.id, patientId: v.patient_id, buildingId: d.building_id, payload: { doctorId: d.id } });
    return;
  }

  // 6. Admission: straight to a cardiac bed, nobody queues at the admission desk.
  if (!st.admission_id) {
    if (!ago(st.recall_at, 15)) return;
    const adm = await admit(v, d);
    if (adm) await q(`UPDATE demo_stories SET admission_id=$2 WHERE id=$1`, [st.id, adm.id]);
    return;
  }
  const a = await one(`SELECT a.*, b.code AS bed, w.name AS ward, w.building_id FROM admissions a JOIN beds b ON b.id=a.bed_id JOIN wards w ON w.id=b.ward_id WHERE a.id=$1`, [st.admission_id]);
  if (!a || a.status !== 'admitted') { await q(`UPDATE demo_stories SET ended_at=now() WHERE id=$1`, [st.id]); return; }

  // 7. Treatment: the doctor's orders, each checked by the AI before saving, then sent up from pharmacy.
  const meds = await many(`SELECT id, status, ordered_at FROM medication_orders WHERE admission_id=$1`, [a.id]);
  if (!meds.length) {
    if (ago(a.admitted_at, 12)) await treat(v, d, a);
    return;
  }
  for (const m of meds.filter((x) => x.status === 'pending' && ago(x.ordered_at, 25))) {
    await dispenseOrder(m.id, null, 0).catch((e) => console.error('[story] dispense', e.message));
  }

  // 8. Monitoring: closer observations, and repeat troponin so the AI can read the trend across reports.
  const lastV = await one(`SELECT * FROM vitals WHERE admission_id=$1 ORDER BY recorded_at DESC LIMIT 1`, [a.id]);
  if (!lastV || ago(lastV.recorded_at, 30)) {
    const base = lastV || { hr: 100, sbp: 148, dbp: 92, spo2: 96, rr: 19, temp: 36.8 };
    const x = { hr: Math.max(78, Number(base.hr) - 4), sbp: Math.max(128, Number(base.sbp) - 4), dbp: Math.max(80, Number(base.dbp) - 2), spo2: Math.min(98, Number(base.spo2) + (lastV ? 1 : 0)), rr: Math.max(16, Number(base.rr) - 1), temp: 36.8 };
    const score = news2(x);
    const row = await one(`INSERT INTO vitals (patient_id, admission_id, hr, sbp, dbp, spo2, rr, temp, consciousness, news2, recorded_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'A',$9,now()) RETURNING id`,
      [a.patient_id, a.id, x.hr, x.sbp, x.dbp, x.spo2, x.rr, x.temp, score]);
    await emitEvent({ type: 'vitals.recorded', module: 'Nursing', summary: `Vitals for ${v.name} (${a.bed}): HR ${x.hr}, BP ${x.sbp}/${x.dbp}, SpO₂ ${x.spo2}% — NEWS2 ${score}`,
      entity: 'vitals', entityId: row.id, patientId: a.patient_id, buildingId: a.building_id, payload: { news2: score, redFlag: news2RedFlag(x), ...x } });
  }
  const trops = await many(`SELECT id, status, ordered_at FROM lab_orders WHERE patient_id=$1 AND test_code='TROP' AND ordered_at >= $2 ORDER BY id`, [v.patient_id, st.started_at]);
  const lastT = trops[trops.length - 1];
  if (trops.length < 3 && lastT.status === 'resulted' && ago(a.admitted_at, 20)) {
    const t = await one(`SELECT code, name, price FROM test_catalogue WHERE code='TROP'`);
    const o = await one(`INSERT INTO lab_orders (patient_id, admission_id, test_code, priority, status, ordered_by, price) VALUES ($1,$2,'TROP','urgent','ordered',$3,$4) RETURNING id`, [a.patient_id, a.id, await doctorUser(v.doctor_id), t.price]);
    await emitEvent({ type: 'lab.ordered', module: 'Laboratory', summary: `Urgent tests ordered for ${v.name}: ${LAB_TESTS.TROP.name} (repeat)`, entity: 'patient', entityId: a.patient_id, patientId: a.patient_id, buildingId: a.building_id, payload: { orderIds: [o.id], priority: 'urgent' } });
  }
  // The trend alert, once the doctor has it, closes the story; the patient stays in the Cardiac Care Unit.
  const trend = await one(`SELECT * FROM alerts WHERE patient_id=$1 AND rule LIKE 'lab.trend.%' AND created_at >= $2 ORDER BY id LIMIT 1`, [v.patient_id, st.started_at]);
  if (trend?.status === 'open' && ago(trend.created_at, 25)) {
    await q(`UPDATE alerts SET status='acknowledged', ack_at=now(), ack_by=$2, acted_at=now(), acted_by=$2 WHERE id=$1 AND status='open'`, [trend.id, d.name]);
    await emitEvent({ type: 'alert.acknowledged', module: 'AI monitor', summary: `${d.name} is handling: ${trend.title}`, entity: 'alert', entityId: trend.id, patientId: trend.patient_id });
  } else if (trend && trend.status !== 'open' && ago(trend.ack_at || trend.acted_at, 20)) {
    await q(`UPDATE demo_stories SET ended_at=now() WHERE id=$1`, [st.id]);
  } else if (!trend && trops.length >= 3 && trops.every((x) => x.status === 'resulted') && ago(a.admitted_at, 600)) {
    await q(`UPDATE demo_stories SET ended_at=now() WHERE id=$1`, [st.id]);
  }
}

async function admit(v, d) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const bed = (await client.query(
      `SELECT b.id, b.code, w.name AS ward, w.building_id FROM beds b JOIN wards w ON w.id=b.ward_id
        WHERE b.status='vacant' AND (w.name ILIKE 'Cardiac Care%' OR w.name ILIKE 'Cardiology%' OR w.kind='icu')
        ORDER BY (w.name ILIKE 'Cardiac Care%') DESC, (w.name ILIKE 'Cardiology%') DESC, b.code LIMIT 1 FOR UPDATE OF b`)).rows[0];
    if (!bed) { await client.query('ROLLBACK'); return null; }
    const p = (await client.query(`SELECT payer FROM patients WHERE id=$1`, [v.patient_id])).rows[0];
    const id = (await client.query(`SELECT nextval(pg_get_serial_sequence('admissions','id'))::int AS id`)).rows[0].id;
    const ipNo = `IP${String(istParts().y).slice(2)}${String(id).padStart(6, '0')}`;
    await client.query(
      `INSERT INTO admissions (id, ip_no, patient_id, department_id, doctor_id, bed_id, admitted_at, status, payer, diagnosis, expected_los, source)
       VALUES ($1,$2,$3,$4,$5,$6,now(),'admitted',$7,$8,4,'opd')`,
      [id, ipNo, v.patient_id, d.department_id, d.id, bed.id, p.payer, ADMIT_DIAGNOSIS]);
    await client.query(`UPDATE beds SET status='occupied', status_since=now() WHERE id=$1`, [bed.id]);
    await client.query('COMMIT');
    await audit(AUTOPILOT, 'ip.admit', 'admission', id, { ipNo, bed: bed.code, doctor: d.name, via: 'demo story', outcome: 'saved' });
    await emitEvent({ type: 'ip.admit', module: 'Inpatient', summary: `${v.name} admitted to ${bed.ward}, bed ${bed.code}`, entity: 'admission', entityId: id, patientId: v.patient_id, buildingId: bed.building_id, payload: { from: 'opd', doctorId: d.id } });
    return { id };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function treat(v, d, a) {
  const by = await doctorUser(v.doctor_id);
  for (const t of TREATMENT) {
    const drug = await one(`SELECT * FROM drugs WHERE code=$1`, [t.drug]);
    if (!drug) continue;
    const warnings = await checkPrescription(a.patient_id, drug);
    if (warnings.some((w) => w.level === 'critical' || w.level === 'high')) continue; // the simulated doctor follows the AI's warning
    const m = await one(
      `INSERT INTO medication_orders (patient_id, admission_id, drug_code, dose, route, frequency, days, quantity, instructions, status, warnings, ordered_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending',$10,$11) RETURNING id`,
      [a.patient_id, a.id, drug.code, t.dose, drug.route, t.frequency, t.days, t.quantity, t.instructions, JSON.stringify(warnings), by]);
    await audit(AUTOPILOT, 'med.prescribe', 'patient', a.patient_id, { drug: drug.code, via: 'demo story', outcome: 'saved' });
    await emitEvent({ type: 'med.prescribed', module: 'Pharmacy', summary: `${drug.name} ${drug.strength} prescribed for ${v.name}`, entity: 'medication_order', entityId: m.id, patientId: a.patient_id, buildingId: a.building_id,
      payload: { orderId: m.id, drug: drug.code, overridden: false, checked: true, warnings: warnings.length } });
  }
}

let running = false;
export function startStoryPlayer() {
  if (!config.demo) return;
  setInterval(async () => {
    if (running) return;
    running = true;
    try { await tick(); } catch (e) { console.error('[story]', e.message); } finally { running = false; }
  }, 3000);
}
