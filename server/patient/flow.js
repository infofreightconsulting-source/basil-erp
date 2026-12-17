// How the hospital's events reach the patient's phone, and the clinic steps shared by the doctor's screen and
// the demo autopilot. Every step is written to the event stream once; this listener turns the ones a patient
// should know about into a WhatsApp-style message on their account (shown in the app's inbox in the demo).
import { one, many, q } from '../db.js';
import { config } from '../config.js';
import { onEvent, emitEvent } from '../events.js';
import { istDateStr } from '../lib/time.js';
import { news2 } from '../lib/clinical.js';
import { accountsFor, sendToPatient, doctorInfo, roomFor, sessionQueue, sessionOf, hm } from './core.js';
import { toDisplays } from '../realtime.js';
import { dispenseOrder } from '../routes/pharmacy.js';

const money = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const minuteKey = (prefix, id) => `${prefix}:${id}:${Math.floor(Date.now() / 60000)}`;

async function appVisit(id) {
  return one(`SELECT v.*, v.visit_date::text AS vdate, p.name FROM op_visits v JOIN patients p ON p.id=v.patient_id WHERE v.id=$1 AND v.source='app'`, [id]);
}
async function opContext(patientId) {
  // The app visit this patient is in today, if any, so pharmacy and lab messages can say where to go.
  return one(`SELECT v.id, v.token_no, v.doctor_id FROM op_visits v WHERE v.patient_id=$1 AND v.source='app' AND v.visit_date=(now() AT TIME ZONE 'Asia/Kolkata')::date
              AND v.status IN ('waiting','in_consult','done') ORDER BY v.id DESC LIMIT 1`, [patientId]);
}

async function admissionOf(patientId) {
  return one(`SELECT a.id, w.name AS ward, b.code AS bed FROM admissions a JOIN beds b ON b.id=a.bed_id JOIN wards w ON w.id=b.ward_id WHERE a.patient_id=$1 AND a.status='admitted'`, [patientId]);
}
const condition = (score) => (score >= 7 ? 'The doctors are with them now' : score >= 5 ? 'Being watched closely' : 'Stable');

// ---------- events → patient messages ----------
export function startPatientFlow() {
  onEvent(async (ev) => {
    const p = ev.payload || {};
    const tell = async (patientId, msg) => {
      for (const a of await accountsFor(patientId)) await sendToPatient(a.account_id, { ...msg, eventId: ev.id, patientId });
    };
    switch (ev.type) {
      case 'op.booked': {
        const v = await appVisit(ev.entity_id);
        if (!v) return;
        const d = await doctorInfo(v.doctor_id);
        await tell(v.patient_id, { kind: 'booking', title: `Token ${v.token_no} booked for ${v.name}`, body: `${d.name}, ${d.department}. Payment received. Stay home — we will tell you when to leave.`, link: `/app/visit/${v.id}` });
        toDisplays('queue', { doctorId: v.doctor_id });
        break;
      }
      case 'op.leave_alert': {
        const v = await appVisit(ev.entity_id);
        if (v) await tell(v.patient_id, { kind: 'leave', title: 'Time to leave for the hospital', body: `${v.name}'s turn with the doctor is expected around ${p.estTime}. Leave now to reach on time.`, link: `/app/visit/${v.id}` });
        break;
      }
      case 'op.checkin': {
        const v = ev.entity === 'op_visit' ? await appVisit(ev.entity_id) : null;
        if (!v) return;
        const d = await doctorInfo(v.doctor_id);
        await tell(v.patient_id, { kind: 'checkin', title: `${v.name} is checked in`, body: `Token ${v.token_no}. Please wait near ${roomFor(d).label}. Your phone will tell you when it is your turn.`, link: `/app/visit/${v.id}` });
        toDisplays('queue', { doctorId: v.doctor_id });
        break;
      }
      case 'op.vitals': {
        const v = await appVisit(ev.entity_id);
        if (v) await tell(v.patient_id, { kind: 'vitals', title: 'Today’s checks are done', body: 'The nurse has recorded the pulse, blood pressure, oxygen and temperature. The doctor will see them.', link: `/app/visit/${v.id}` });
        break;
      }
      case 'op.called': {
        const v = ev.entity === 'op_visit' ? await appVisit(ev.entity_id) : null;
        if (!v) return;
        const d = await doctorInfo(v.doctor_id);
        await tell(v.patient_id, { kind: 'turn', title: `It's ${v.name}'s turn now`, body: `Please go to ${roomFor(d).label}. ${d.name} is ready.`, link: `/app/visit/${v.id}` });
        toDisplays('queue', { doctorId: v.doctor_id });
        break;
      }
      case 'op.completed': {
        const v = ev.entity === 'op_visit' ? await appVisit(ev.entity_id) : null;
        if (!v) return;
        const urgent = await one(`SELECT 1 FROM lab_orders WHERE patient_id=$1 AND priority='urgent' AND status='ordered' AND ordered_at >= $2`, [v.patient_id, v.called_at || v.booked_at]);
        await tell(v.patient_id, urgent
          ? { kind: 'done', title: 'Consultation complete — urgent tests', body: 'Please give your blood sample on floor 1, Main Tower, and wait in the lounge. Results come in minutes; the doctor sees them first.', link: `/app/visit/${v.id}` }
          : { kind: 'done', title: 'Consultation complete', body: 'The prescription and any tests are in the app. Pharmacy and the lab already have them.', link: `/app/visit/${v.id}` });
        toDisplays('queue', { doctorId: v.doctor_id });
        break;
      }
      case 'rad.ordered': {
        const o = await one(`SELECT o.room, o.patient_id, c.name FROM imaging_orders o JOIN imaging_catalogue c ON c.code=o.code WHERE o.id=$1`, [ev.payload.orderId]);
        if (!o) return;
        const adm = await admissionOf(o.patient_id);
        await tell(o.patient_id, adm
          ? { kind: 'lab', title: 'Scan ordered', body: `${o.name}. The ward team will take them to Radiology when it is their turn.`, link: `/app/admission/${adm.id}` }
          : { kind: 'lab', title: 'Scan booked', body: `${o.name}. Please go to Radiology, ground floor, Main Tower (${o.room}).`, link: '/app/records' });
        break;
      }
      case 'rad.reported': {
        const o = await one(`SELECT o.patient_id, o.critical, o.impression, o.findings, c.name FROM imaging_orders o JOIN imaging_catalogue c ON c.code=o.code WHERE o.id=$1`, [ev.payload.orderId]);
        if (!o) return;
        const { criticalWordIn } = await import('../modules/radiology.js');
        const held = o.critical || criticalWordIn(`${o.impression} ${o.findings}`);
        await tell(o.patient_id, held
          ? { kind: 'report', title: 'Your scan report is with the doctor', body: `${o.name}. The doctor is looking at it now and will speak to you.`, link: '/app/records' }
          : { kind: 'report', title: 'Scan report ready', body: `${o.name}. The report is in the app and with your doctor.`, link: '/app/records' });
        break;
      }
      case 'op.running_late': {
        const v = await appVisit(ev.entity_id);
        if (!v) return;
        await tell(v.patient_id, { kind: 'visit', title: `Reception knows you are running late`, body: `About ${ev.payload?.minutes} minutes. You keep token ${v.token_no} for up to 15 minutes after your turn; after that you are seen after the next patient who is here.`, link: `/app/visit/${v.id}`, dedupeKey: `late:${v.id}`, replace: true });
        break;
      }
      case 'op.rescheduled': {
        const v = await appVisit(ev.payload?.newId);
        if (!v) return;
        await tell(v.patient_id, { kind: 'booked', title: `Moved to token ${v.token_no}`, body: `${ev.summary.replace(/^.*? moved /, 'Moved ')}. Your payment carries over.`, link: `/app/visit/${v.id}` });
        break;
      }
      case 'ip.consult_requested': case 'ip.consult_decided': {
        const r = await one(`SELECT c.*, d.name AS dept FROM consult_requests c JOIN departments d ON d.id=c.department_id WHERE c.id=$1`, [ev.entity_id]);
        if (!r) return;
        await tell(r.patient_id, ev.type === 'ip.consult_requested'
          ? { kind: 'admission', title: `${r.dept} opinion requested`, body: 'The care team has your request and will reply here.', link: `/app/admission/${r.admission_id}` }
          : { kind: 'admission', title: `${r.dept} opinion ${r.status === 'accepted' ? 'arranged' : 'not needed now'}`, body: `${r.decided_by}: ${r.decision_note || (r.status === 'accepted' ? 'The specialist will see them on the ward.' : 'The care team will explain at the next round.')}`, link: `/app/admission/${r.admission_id}` });
        break;
      }
      case 'op.recall': {
        const v = await appVisit(ev.entity_id);
        if (!v) return;
        const d = await doctorInfo(v.doctor_id);
        await tell(v.patient_id, { kind: 'turn', title: `${d.name} wants to see ${v.name} again now`, body: `Please come back to ${roomFor(d).label} about the report. Please do not leave the hospital.`, link: `/app/visit/${v.id}` });
        break;
      }
      case 'vitals.recorded': {
        const a = await admissionOf(ev.patient_id);
        if (!a || !(await accountsFor(ev.patient_id)).length) return;
        const x = ev.payload || {};
        await tell(ev.patient_id, { kind: 'admission', title: `Latest check: ${condition(Number(x.news2) || 0)}`,
          body: `${a.ward}. Pulse ${x.hr}, blood pressure ${x.sbp}/${x.dbp}, oxygen ${x.spo2}%. Checked ${new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true })}.`,
          link: `/app/admission/${a.id}`, dedupeKey: `vitals:${a.id}`, replace: true });
        break;
      }
      case 'med.prescribed': {
        const adm = await admissionOf(ev.patient_id);
        if (adm) { await tell(ev.patient_id, { kind: 'rx', title: 'Treatment started', body: ev.summary.replace(/ prescribed for .*$/, ''), link: `/app/admission/${adm.id}`, dedupeKey: minuteKey('rx', ev.patient_id) }); return; }
        const op = await opContext(ev.patient_id);
        if (op) await tell(ev.patient_id, { kind: 'rx', title: 'Prescription sent to the pharmacy', body: ev.summary.replace(/ prescribed for .*$/, ''), link: `/app/visit/${op.id}`, dedupeKey: minuteKey('rx', ev.patient_id) });
        break;
      }
      case 'med.dispensed': {
        const adm = await admissionOf(ev.patient_id);
        if (adm) { await tell(ev.patient_id, { kind: 'pharmacy', title: 'Medicines sent to the ward', body: `Pharmacy has sent the medicines to ${adm.ward}. The nurse gives them on time.`, link: `/app/admission/${adm.id}`, dedupeKey: minuteKey('ward-meds', ev.patient_id) }); return; }
        const op = await opContext(ev.patient_id);
        if (op) await tell(ev.patient_id, { kind: 'pharmacy', title: 'Medicines are packed', body: `Collect them at the pharmacy counter, ground floor, Main Tower. Just say token ${op.token_no}.`, link: `/app/visit/${op.id}`, dedupeKey: minuteKey('packed', ev.patient_id) });
        break;
      }
      case 'lab.ordered': {
        const adm = await admissionOf(ev.patient_id);
        if (adm) { await tell(ev.patient_id, { kind: 'lab', title: 'Repeat test ordered', body: `${ev.summary.replace(/^.*?: /, '')}. The nurse takes the sample on the ward.`, link: `/app/admission/${adm.id}`, dedupeKey: minuteKey('ward-lab', ev.patient_id) }); return; }
        const op = await opContext(ev.patient_id);
        if (op) await tell(ev.patient_id, { kind: 'lab', title: 'Tests ordered', body: `${ev.summary.replace(/^.*?: /, '')}. Go to sample collection, floor 1, Main Tower, and say token ${op.token_no}.`, link: `/app/visit/${op.id}` });
        break;
      }
      case 'lab.collected': {
        if (await admissionOf(ev.patient_id)) return;
        const op = await opContext(ev.patient_id);
        const urgent = op && await one(`SELECT 1 FROM lab_orders WHERE patient_id=$1 AND priority='urgent' AND status='collected' AND collected_at > now() - interval '2 minutes'`, [ev.patient_id]);
        if (op) await tell(ev.patient_id, { kind: 'lab', title: 'Samples collected', body: urgent ? 'Urgent tests: results in a few minutes. Please wait in the lounge.' : 'You will get a message the moment the report is ready. No need to wait at the hospital.', link: `/app/visit/${op.id}`, dedupeKey: minuteKey('coll', ev.patient_id) });
        break;
      }
      case 'lab.result': {
        const accts = await accountsFor(ev.patient_id);
        if (!accts.length) return;
        const op = await opContext(ev.patient_id);
        const test = ev.summary.split(' resulted for ')[0];
        const adm = await admissionOf(ev.patient_id);
        // An outpatient's abnormal report goes to the doctor first; the patient is told to stay, not shown a number alone.
        const held = !adm && op && await one(`SELECT 1 FROM lab_results WHERE patient_id=$1 AND flag IN ('high','critical') AND resulted_at > now() - interval '10 minutes'`, [ev.patient_id]);
        if (held) {
          await tell(ev.patient_id, { kind: 'report', title: 'Your report is with the doctor', body: 'The doctor is looking at your results now. Please stay at the hospital.', link: `/app/visit/${op.id}`, dedupeKey: `held:${op.id}`, replace: true });
          return;
        }
        await tell(ev.patient_id, { kind: 'report', title: 'Report ready', body: test, link: op ? `/app/visit/${op.id}` : `/app/records/${ev.patient_id}`, dedupeKey: minuteKey('report', ev.patient_id) });
        break;
      }
      case 'ip.admit': {
        const a = await one(`SELECT a.id, p.name, w.name AS ward, b.code AS bed FROM admissions a JOIN patients p ON p.id=a.patient_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id WHERE a.id=$1`, [ev.entity_id]);
        if (a) await tell(ev.patient_id, { kind: 'admission', title: `${a.name} has been admitted`, body: `${a.ward}, bed ${a.bed}. Follow the stay, the estimated bill and the discharge in the app.`, link: `/app/admission/${a.id}` });
        break;
      }
      case 'ip.discharge_planned':
        await tell(ev.patient_id, { kind: 'admission', title: 'Discharge has been planned', body: 'The doctor has planned the discharge. The final bill is being prepared.', link: `/app/admission/${ev.entity_id}` });
        break;
      case 'bill.finalised':
        if (p.admissionId || ev.payload?.admissionId) await tell(ev.patient_id, { kind: 'bill', title: 'Final bill is ready', body: `Bill ${ev.summary.match(/bill \S+|[A-Z]{2,}\d+/)?.[0] || ''} — ${ev.summary.split('—').pop().trim()}. Pay at the billing desk or ask the desk for a UPI link.`, link: `/app/admission/${p.admissionId || ev.payload.admissionId}` });
        break;
      case 'bill.payment':
        await tell(ev.patient_id, { kind: 'bill', title: 'Payment received', body: ev.summary.replace(/^Payment of /, '').replace(/ received/, ' received'), link: `/app/records/${ev.patient_id}` });
        break;
      case 'ip.discharge':
        await tell(ev.patient_id, { kind: 'admission', title: 'Discharged — get well soon', body: 'The discharge summary, bill and medicines are in the app. We will remind you about doses and the follow-up.', link: `/app/admission/${ev.entity_id}` });
        break;
      default:
    }
  });
}

// ---------- clinic steps (doctor's screen and demo autopilot) ----------
export async function callVisit(visitId, by = 'doctor') {
  const v = await one(`UPDATE op_visits SET status='in_consult', called_at=now() WHERE id=$1 AND status='waiting' AND source='app' RETURNING id, patient_id, doctor_id, token_no`, [visitId]);
  if (!v) return null;
  const d = await doctorInfo(v.doctor_id);
  const p = await one('SELECT name FROM patients WHERE id=$1', [v.patient_id]);
  await emitEvent({ type: 'op.called', module: 'OP', summary: `${d.name} called token ${v.token_no} (${p.name}) into ${roomFor(d).label}`, entity: 'op_visit', entityId: v.id, patientId: v.patient_id, buildingId: d.building_id, payload: { channel: by, token: v.token_no, doctorId: d.id } });
  return v;
}

export async function completeVisit(visitId, by = 'doctor') {
  const v = await one(`UPDATE op_visits SET status='done', done_at=now() WHERE id=$1 AND status='in_consult' AND source='app' RETURNING id, patient_id, doctor_id, token_no, fee`, [visitId]);
  if (!v) return null;
  const d = await doctorInfo(v.doctor_id);
  const p = await one('SELECT name FROM patients WHERE id=$1', [v.patient_id]);
  await emitEvent({ type: 'op.completed', module: 'OP', summary: `${p.name}: ${d.department} consultation completed by ${d.name} (token ${v.token_no})`, entity: 'op_visit', entityId: v.id, patientId: v.patient_id, buildingId: d.building_id, payload: { amount: 0, departmentId: d.department_id, channel: by } });
  return v;
}

// ---------- background: "time to leave" alerts, and the demo autopilot ----------
// The autopilot stands in for the nurse and doctor when nobody is driving the staff screens, so a single
// person can see the whole journey: vitals at check-in, the call, and a standard consultation outcome.
// It never acts on a visit a real user is handling (a doctor's own click always comes first).
async function tick() {
  const today = istDateStr();
  if (config.demo) {
    // Pharmacy: clinic prescriptions of app patients are packed about a minute after the doctor sends them.
    const due = await many(`SELECT m.id FROM medication_orders m JOIN op_visits v ON v.patient_id=m.patient_id AND v.source='app' AND v.visit_date=$1
                             WHERE m.status='pending' AND m.admission_id IS NULL AND m.ordered_at < now() - interval '60 seconds' AND m.ordered_at >= v.booked_at LIMIT 10`, [today]);
    for (const { id } of due) await dispenseOrder(id, null, 0).catch((e) => console.error('[patient-flow] dispense', e.message));
  }
  const sessions = await many(`SELECT DISTINCT doctor_id, session FROM op_visits WHERE source='app' AND visit_date=$1 AND status IN ('booked','waiting','in_consult')`, [today]);
  for (const { doctor_id: doctorId, session } of sessions) {
    const qd = await sessionQueue(doctorId, today, session);
    // Time to leave: when the estimated turn is within the patient's travel time plus ten minutes.
    for (const r of qd.waiting.filter((x) => x.status === 'booked')) {
      const acct = r.account_id ? await one('SELECT travel_minutes FROM patient_accounts WHERE id=$1', [r.account_id]) : null;
      const travel = acct?.travel_minutes || 30;
      if (r.estMinutes <= travel + 10) {
        const upd = await one(`UPDATE op_visits SET leave_alert_at=now() WHERE id=$1 AND leave_alert_at IS NULL RETURNING id`, [r.id]);
        if (upd) {
          await emitEvent({ type: 'op.leave_alert', module: 'Patient app', summary: `${r.name} told to leave home now — token ${r.token_no}, expected around ${hm(r.estAt)}`, entity: 'op_visit', entityId: r.id, patientId: r.patient_id, payload: { estTime: hm(r.estAt), travel } });
        }
      }
    }
    if (!config.demo) continue;
    // Nurse station: vitals about 20 seconds after check-in.
    for (const r of qd.waiting.filter((x) => x.status === 'waiting' && new Date(x.checked_in_at) < new Date(Date.now() - 20000))) {
      if (await one(`SELECT 1 FROM vitals WHERE patient_id=$1 AND recorded_at >= $2`, [r.patient_id, r.checked_in_at])) continue;
      const v = { hr: 72 + (r.id % 17), sbp: 118 + (r.id % 19), dbp: 76 + (r.id % 9), spo2: 97 + (r.id % 3), rr: 14 + (r.id % 4), temp: 36.6 + (r.id % 6) / 10 };
      await q(`INSERT INTO vitals (patient_id, hr, sbp, dbp, spo2, rr, temp, consciousness, news2, recorded_at) VALUES ($1,$2,$3,$4,$5,$6,$7,'A',$8,now())`,
        [r.patient_id, v.hr, v.sbp, v.dbp, v.spo2, v.rr, v.temp, news2(v)]);
      await emitEvent({ type: 'op.vitals', module: 'Nursing', summary: `Clinic nurse recorded vitals for ${r.name} (token ${r.token_no}): pulse ${v.hr}, BP ${v.sbp}/${v.dbp}, SpO₂ ${v.spo2}%`, entity: 'op_visit', entityId: r.id, patientId: r.patient_id });
    }
    // Doctor: call the next patient who is present, if nobody is in the room and nobody called them for 75 seconds.
    const last = qd.rows.reduce((m, r) => Math.max(m, r.called_at ? new Date(r.called_at).getTime() : 0, r.done_at ? new Date(r.done_at).getTime() : 0), 0);
    const sess = sessionOf(today, session);
    const open = sess && Date.now() >= sess.startAt.getTime();
    if (open && !qd.current && qd.nextPresent && new Date(qd.nextPresent.checked_in_at) < new Date(Date.now() - 75000) && Date.now() - last > 45000) {
      await callVisit(qd.nextPresent.id, 'autopilot');
    }
    // Doctor: finish a consultation left open for two minutes, with a standard outcome if nothing was ordered.
    if (qd.current && qd.current.called_at && new Date(qd.current.called_at) < new Date(Date.now() - 120000)) {
      const c = qd.current;
      const ordered = await one(`SELECT (SELECT count(*) FROM medication_orders WHERE patient_id=$1 AND ordered_at >= $2) + (SELECT count(*) FROM lab_orders WHERE patient_id=$1 AND ordered_at >= $2) AS n`, [c.patient_id, c.called_at]);
      if (!Number(ordered.n)) await standardOutcome(c, doctorId);
      await completeVisit(c.id, 'autopilot');
    }
  }
}

// A plain, low-risk outcome the simulated doctor records: paracetamol as needed and a blood count.
async function standardOutcome(c, doctorId) {
  const d = await doctorInfo(doctorId);
  const user = await one(`SELECT id FROM users WHERE staff_id=$1`, [doctorId]);
  const by = user?.id || 0;
  const m = await one(`INSERT INTO medication_orders (patient_id, drug_code, dose, route, frequency, days, quantity, instructions, status, ordered_by)
                       VALUES ($1,'PCM650','1 tablet','oral','SOS',3,6,'For fever or pain, at least 6 hours apart','pending',$2) RETURNING id`, [c.patient_id, by]);
  await emitEvent({ type: 'med.prescribed', module: 'Pharmacy', summary: `Paracetamol 650 mg prescribed for ${c.name}`, entity: 'medication_order', entityId: m.id, patientId: c.patient_id, buildingId: d.building_id, payload: { orderId: m.id, drug: 'PCM650', overridden: false } });
  const t = await one(`SELECT code, name, price FROM test_catalogue WHERE code='HB'`);
  if (t) {
    const o = await one(`INSERT INTO lab_orders (patient_id, test_code, priority, status, ordered_by, price) VALUES ($1,'HB','routine','ordered',$2,$3) RETURNING id`, [c.patient_id, by, t.price]);
    await emitEvent({ type: 'lab.ordered', module: 'Laboratory', summary: `Routine tests ordered for ${c.name}: ${t.name}`, entity: 'patient', entityId: c.patient_id, patientId: c.patient_id, buildingId: d.building_id, payload: { orderIds: [o.id], priority: 'routine' } });
  }
}

let running = false;
export function startPatientScheduler() {
  setInterval(async () => {
    if (running) return;
    running = true;
    try { await tick(); } catch (e) { console.error('[patient-flow]', e.message); } finally { running = false; }
  }, 10000);
}
