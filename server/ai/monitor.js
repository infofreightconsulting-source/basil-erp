// The AI monitor: reads every event on the stream, applies clinical, operational, revenue and
// security rules, and raises ranked, explained alerts routed to the right person.
// It never acts on a patient: it flags, and a human decides.
import { one, many } from '../db.js';
import { onEvent } from '../events.js';
import { broadcast } from '../realtime.js';
import { LAB_TESTS } from '../lib/clinical.js';

const DEDUPE_HOURS = 6;

export async function patientContext(patientId) {
  return one(
    `SELECT p.id, p.name, p.uhid, p.gender, date_part('year', age(p.dob))::int AS age,
            a.id AS admission_id, a.ip_no, a.diagnosis, a.doctor_id, a.admitted_at, d.name AS doctor_name,
            b.code AS bed, w.name AS ward, w.kind AS ward_kind
       FROM patients p
       LEFT JOIN admissions a ON a.patient_id=p.id AND a.status='admitted'
       LEFT JOIN staff d ON d.id=a.doctor_id
       LEFT JOIN beds b ON b.id=a.bed_id
       LEFT JOIN wards w ON w.id=b.ward_id
      WHERE p.id=$1`, [patientId],
  );
}

const where = (ctx) => (ctx?.bed ? `${ctx.ward}, bed ${ctx.bed}` : 'outpatient');
const fmt = (v, code) => `${v}${LAB_TESTS[code]?.unit ? ' ' + LAB_TESTS[code].unit : ''}`;

export async function createAlert(a) {
  if (a.dedupeKey) {
    const dup = await one(`SELECT id FROM alerts WHERE dedupe_key=$1 AND created_at > now() - interval '${DEDUPE_HOURS} hours'`, [a.dedupeKey]);
    if (dup) return null;
  }
  const row = await one(
    `INSERT INTO alerts (rule, severity, category, title, explanation, evidence, patient_id, route_role, route_staff_id,
                         escalate_role, escalate_at, dedupe_key, source_event_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, CASE WHEN $11::int IS NULL THEN NULL ELSE now() + ($11::int * interval '1 minute') END, $12, $13)
     RETURNING id, severity, category, title, created_at`,
    [a.rule, a.severity, a.category, a.title, a.explanation, JSON.stringify(a.evidence || []), a.patientId || null, a.routeRole,
      a.routeStaffId || null, a.escalateRole || null, a.escalateAfterMin ?? null, a.dedupeKey || null, a.sourceEventId || null],
  );
  broadcast('alert', { id: row.id, severity: row.severity, category: row.category });
  return row;
}

// ---------- Clinical rules ----------
async function onLabResult(ev) {
  const { code, value, flag, labId } = ev.payload;
  const t = LAB_TESTS[code];
  if (!t) return;
  const ctx = await patientContext(ev.patient_id);
  if (!ctx) return;
  const history = await many(
    `SELECT value, resulted_at FROM lab_results WHERE patient_id=$1 AND test_code=$2 ORDER BY resulted_at DESC LIMIT 4`, [ev.patient_id, code],
  );

  if (flag === 'critical') {
    const dir = t.critHigh != null && value >= t.critHigh ? 'high' : 'low';
    await createAlert({
      rule: 'lab.critical', severity: 'critical', category: 'clinical', patientId: ctx.id, sourceEventId: ev.id,
      title: `Critical ${t.name.toLowerCase()}: ${fmt(value, code)} — ${ctx.name}`,
      explanation: `${t.name} is critically ${dir} at ${fmt(value, code)} (normal ${t.low}–${t.high}). ` +
        `${ctx.name}, ${ctx.age}${ctx.gender}, ${where(ctx)}${ctx.diagnosis ? `, admitted for ${ctx.diagnosis.toLowerCase()}` : ''}. ` +
        `Flagged the moment the lab released it, before anyone opened the report. Sent to ${ctx.doctor_name || 'the treating doctor'}; ` +
        `escalates to the Medical Director if not acknowledged in 10 minutes.`,
      evidence: [...history].reverse().map((h) => ({ label: t.name, value: fmt(h.value, code), at: h.resulted_at })),
      routeRole: 'doctor', routeStaffId: ctx.doctor_id, escalateRole: 'md', escalateAfterMin: 10,
      dedupeKey: `lab.critical:${ctx.id}:${code}`,
    });
    return;
  }

  // Trends that a single "normal/abnormal" flag misses.
  if ((code === 'CREAT' || code === 'TROP') && history.length >= 3) {
    const vals = history.slice(0, 3).map((h) => Number(h.value)).reverse(); // oldest → newest
    const rising = vals[0] < vals[1] && vals[1] < vals[2];
    const ratio = vals[2] / Math.max(0.01, vals[0]);
    if (rising && vals[2] > t.high && ratio >= (code === 'CREAT' ? 1.5 : 1.5)) {
      const hoursSpan = Math.round((new Date(history[0].resulted_at) - new Date(history[2].resulted_at)) / 3600000);
      const creat = code === 'CREAT';
      await createAlert({
        rule: `lab.trend.${code === 'CREAT' ? 'creatinine' : 'troponin'}`, severity: creat ? 'high' : 'critical', category: 'clinical', patientId: ctx.id, sourceEventId: ev.id,
        title: `${creat ? 'Creatinine' : 'Troponin'} rising: ${vals.join(' → ')} ${t.unit} — ${ctx.name}`,
        explanation: creat
          ? `Creatinine has risen ${Math.round((ratio - 1) * 100)}% over ${hoursSpan} hours across three reports (${vals.join(' → ')} ${t.unit}). ` +
            `This pattern meets the usual definition of possible acute kidney injury (a rise of 1.5 times or more). ` +
            `Suggest reviewing fluids and any kidney-affecting medicines. ${ctx.name}, ${where(ctx)}.`
          : `hs-Troponin I has risen from ${vals[0]} to ${vals[2]} ${t.unit} over ${hoursSpan} hours. A rising pattern suggests ongoing heart muscle injury. ` +
            `${ctx.name}, ${where(ctx)}. Suggest urgent cardiology review.`,
        evidence: history.slice(0, 3).reverse().map((h) => ({ label: t.name, value: fmt(h.value, code), at: h.resulted_at })),
        routeRole: 'doctor', routeStaffId: ctx.doctor_id, escalateRole: 'md', escalateAfterMin: creat ? 60 : 15,
        dedupeKey: `lab.trend:${ctx.id}:${code}`,
      });
    }
  }
}

async function onVitals(ev) {
  const { news2: score, redFlag, hr, sbp, spo2, rr, temp } = ev.payload;
  if (score == null || (score < 5 && !redFlag)) return;
  const ctx = await patientContext(ev.patient_id);
  if (!ctx?.admission_id) return;
  const prev = await many(`SELECT news2, recorded_at FROM vitals WHERE admission_id=$1 ORDER BY recorded_at DESC LIMIT 4`, [ctx.admission_id]);
  const trail = prev.map((p) => p.news2).reverse();
  const severity = score >= 7 ? 'critical' : 'high';
  const parts = [];
  if (hr >= 111 || hr <= 50) parts.push(`heart rate ${hr}`);
  if (sbp <= 100) parts.push(`BP ${sbp} systolic`);
  if (spo2 <= 93) parts.push(`SpO₂ ${spo2}%`);
  if (rr >= 21 || rr <= 11) parts.push(`breathing rate ${rr}/min`);
  if (temp >= 38.1 || temp <= 36) parts.push(`temperature ${temp}°C`);
  await createAlert({
    rule: 'vitals.news2', severity, category: 'clinical', patientId: ctx.id, sourceEventId: ev.id,
    title: `Early warning score ${score}${severity === 'critical' ? ' — urgent review' : ''}: ${ctx.name}`,
    explanation: `NEWS2 early warning score is ${score} (trend ${trail.join(' → ')}). Driven by ${parts.join(', ') || 'a single red-flag reading'}. ` +
      `${ctx.name}, ${where(ctx)}. ${severity === 'critical' ? 'Score 7 or more needs emergency assessment by the critical care team.' : 'Score 5–6 needs urgent review by the treating doctor.'}`,
    evidence: prev.slice(0, 3).reverse().map((p) => ({ label: 'NEWS2', value: String(p.news2), at: p.recorded_at })),
    routeRole: 'nurse', routeStaffId: ctx.doctor_id, escalateRole: 'md', escalateAfterMin: severity === 'critical' ? 10 : 30,
    dedupeKey: `vitals.news2:${ctx.admission_id}:${severity}`,
  });
}

// ---------- Revenue rules ----------
async function onDischarge(ev) {
  const { unbilled, claimRisk, amount, payer, insurer } = ev.payload;
  const ctx = await one(`SELECT name, uhid FROM patients WHERE id=$1`, [ev.patient_id]);
  if (unbilled?.length) {
    const total = unbilled.reduce((s, x) => s + x.amount, 0);
    await createAlert({
      rule: 'rev.unbilled', severity: 'medium', category: 'revenue', patientId: ev.patient_id, sourceEventId: ev.id,
      title: `₹${total.toLocaleString('en-IN')} used but not billed — ${ctx.name}`,
      explanation: `Items issued to this patient were not on the final bill: ${unbilled.map((u) => `${u.item} (₹${u.amount.toLocaleString('en-IN')})`).join(', ')}. ` +
        `Found by matching pharmacy and store issues against the bill at discharge. Add them before the bill is closed.`,
      evidence: unbilled.map((u) => ({ label: u.item, value: `₹${u.amount.toLocaleString('en-IN')}` })),
      routeRole: 'cfo', escalateRole: 'coo', escalateAfterMin: 120, dedupeKey: `rev.unbilled:${ev.entity_id}`,
    });
  }
  if (claimRisk) {
    await createAlert({
      rule: 'rev.claim_risk', severity: 'medium', category: 'revenue', patientId: ev.patient_id, sourceEventId: ev.id,
      title: `Claim likely to be rejected — ₹${amount.toLocaleString('en-IN')} (${insurer || payer})`,
      explanation: `${claimRisk.reason}. Claims with this gap were rejected or short-paid ${claimRisk.history} in the last 90 days. ` +
        `Fix before submission: ${claimRisk.fix}.`,
      evidence: [{ label: 'Missing', value: claimRisk.missing }],
      routeRole: 'cfo', dedupeKey: `rev.claim:${ev.entity_id}`,
    });
  }
}

// ---------- Security rules ----------
async function onDoor(ev) {
  const { zone, zoneLevel, staffId, staffName, result } = ev.payload;
  if (result === 'denied' && staffId) {
    const n = await one(`SELECT count(*)::int AS n FROM door_events WHERE staff_id=$1 AND result='denied' AND at > now() - interval '30 minutes'`, [staffId]);
    if (n.n >= 3) {
      await createAlert({
        rule: 'sec.denied_repeat', severity: 'high', category: 'security', sourceEventId: ev.id,
        title: `${n.n} denied attempts at ${zone} — ${staffName}`,
        explanation: `${staffName} tried to enter ${zone} ${n.n} times in 30 minutes without permission for that zone. ` +
          `Check the nearest camera and speak to the person. Access rules come from role, zone and rostered shift.`,
        routeRole: 'security', escalateRole: 'coo', escalateAfterMin: 15, dedupeKey: `sec.denied:${staffId}`,
      });
    }
  }
  if ((result === 'held_open' || result === 'forced') && zoneLevel === 'critical') {
    await createAlert({
      rule: 'sec.door', severity: 'high', category: 'security', sourceEventId: ev.id,
      title: `${result === 'forced' ? 'Door forced' : 'Door held open'} — ${zone}`,
      explanation: `${zone} is a critical zone. The door was ${result === 'forced' ? 'opened without a valid credential' : 'held open for over 60 seconds'}. ` +
        `Security on duty notified with the camera clip.`,
      routeRole: 'security', escalateRole: 'coo', escalateAfterMin: 10, dedupeKey: `sec.door:${zone}`,
    });
  }
}

// ---------- Periodic operational checks ----------
export async function operationalScan() {
  const overdueBeds = await many(
    `SELECT b.id, b.code, w.name AS ward, round(extract(epoch FROM now()-b.status_since)/60)::int AS mins
       FROM beds b JOIN wards w ON w.id=b.ward_id WHERE b.status='cleaning' AND b.status_since < now() - interval '60 minutes'`,
  );
  for (const b of overdueBeds) {
    await createAlert({
      rule: 'ops.bed_turnaround', severity: 'medium', category: 'operations',
      title: `Bed ${b.code} waiting for cleaning ${b.mins} min`,
      explanation: `Bed ${b.code} in ${b.ward} was vacated ${b.mins} minutes ago and is still not ready. Target turnaround is 45 minutes. ` +
        `Patients may be waiting in Emergency for a bed. Assigned to housekeeping; escalates to the COO after 30 more minutes.`,
      routeRole: 'housekeeping', escalateRole: 'coo', escalateAfterMin: 30, dedupeKey: `ops.bed:${b.id}`,
    });
  }
  const erWaiting = await many(
    `SELECT e.id, e.complaint, p.name, round(extract(epoch FROM now()-e.arrived_at)/60)::int AS mins, e.patient_id
       FROM er_visits e JOIN patients p ON p.id=e.patient_id
      WHERE e.triage='red' AND e.seen_at IS NULL AND e.arrived_at < now() - interval '10 minutes' AND e.arrived_at > now() - interval '6 hours'`,
  );
  for (const e of erWaiting) {
    await createAlert({
      rule: 'ops.er_wait', severity: 'high', category: 'operations', patientId: e.patient_id,
      title: `Red-triage patient waiting ${e.mins} min — ${e.complaint}`,
      explanation: `${e.name} arrived in Emergency ${e.mins} minutes ago, triaged RED (${e.complaint.toLowerCase()}), and has not been seen by a doctor. ` +
        `Red-triage patients should be seen immediately.`,
      routeRole: 'md', dedupeKey: `ops.er:${e.id}`,
    });
  }
  const delayedOt = await many(
    `SELECT c.id, c.procedure, r.name AS room, round(extract(epoch FROM now()-c.scheduled_at)/60)::int AS mins
       FROM ot_cases c JOIN ot_rooms r ON r.id=c.ot_room_id
      WHERE c.status IN ('delayed','scheduled') AND c.scheduled_at < now() - interval '30 minutes' AND c.scheduled_at > now() - interval '8 hours'`,
  );
  for (const c of delayedOt) {
    await createAlert({
      rule: 'ops.ot_delay', severity: 'medium', category: 'operations',
      title: `${c.room}: ${c.procedure} running ${c.mins} min late`,
      explanation: `The case was scheduled ${c.mins} minutes ago and has not started. Later cases in ${c.room} will slip; consider moving them to a free theatre.`,
      routeRole: 'coo', dedupeKey: `ops.ot:${c.id}`,
    });
  }
}

// Alerts not acknowledged in time move up to the next person.
export async function escalationScan() {
  const due = await many(
    `UPDATE alerts SET escalated=true WHERE status='open' AND escalated=false AND escalate_at IS NOT NULL AND escalate_at < now()
     RETURNING id, severity, category, title, escalate_role`,
  );
  for (const a of due) broadcast('alert', { id: a.id, severity: a.severity, category: a.category, escalated: true });
  return due.length;
}

// On start: look at what is already true in the hospital so the first screen reflects reality.
export async function startupScan() {
  // Only a patient's latest result for each test counts: an old critical value followed by a normal one is not flagged.
  const crit = await many(
    `SELECT * FROM (
       SELECT DISTINCT ON (l.patient_id, l.test_code) l.id, l.patient_id, l.test_code, l.value, l.flag, l.resulted_at FROM lab_results l
         JOIN admissions a ON a.id=l.admission_id AND a.status='admitted'
        ORDER BY l.patient_id, l.test_code, l.resulted_at DESC) x
     WHERE x.flag='critical' AND x.resulted_at > now() - interval '6 hours'`,
  );
  for (const l of crit) await onLabResult({ id: null, patient_id: l.patient_id, payload: { code: l.test_code, value: Number(l.value), flag: l.flag } });
  const trends = await many(
    `SELECT DISTINCT ON (l.patient_id, l.test_code) l.patient_id, l.test_code, l.value FROM lab_results l
      JOIN admissions a ON a.id=l.admission_id AND a.status='admitted'
     WHERE l.test_code IN ('CREAT','TROP') ORDER BY l.patient_id, l.test_code, l.resulted_at DESC`,
  );
  for (const c of trends) {
    if (Number(c.value) > LAB_TESTS[c.test_code].high) await onLabResult({ id: null, patient_id: c.patient_id, payload: { code: c.test_code, value: Number(c.value), flag: 'high' } });
  }
  const vit = await many(
    `SELECT DISTINCT ON (v.admission_id) v.* FROM vitals v JOIN admissions a ON a.id=v.admission_id AND a.status='admitted'
     WHERE v.recorded_at > now() - interval '3 hours' ORDER BY v.admission_id, v.recorded_at DESC`,
  );
  for (const v of vit) if (v.news2 >= 5) await onVitals({ id: null, patient_id: v.patient_id, payload: { news2: v.news2, hr: v.hr, sbp: v.sbp, spo2: v.spo2, rr: v.rr, temp: Number(v.temp) } });
  await operationalScan();
}

export function startMonitor() {
  onEvent(async (ev) => {
    if (ev.type === 'lab.result') return onLabResult(ev);
    if (ev.type === 'vitals.recorded') return onVitals(ev);
    if (ev.type === 'ip.discharge') return onDischarge(ev);
    if (ev.type.startsWith('door.')) return onDoor(ev);
  });
  const ops = setInterval(() => operationalScan().catch((e) => console.error('[ai] ops scan', e.message)), 60000);
  const esc = setInterval(() => escalationScan().catch((e) => console.error('[ai] escalation', e.message)), 20000);
  return () => { clearInterval(ops); clearInterval(esc); };
}

export async function eventsToday() {
  const r = await one(`SELECT count(*)::int AS n FROM events WHERE created_at > date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`);
  return r.n;
}

