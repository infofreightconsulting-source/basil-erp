// The AI monitor: reads every event on the stream, applies clinical, operational, revenue and
// security rules, and raises ranked, explained alerts routed to the right person.
// It never acts on a patient: it flags, and a human decides.
import { one, many } from '../db.js';
import { onEvent, emitEvent } from '../events.js';
import { broadcast } from '../realtime.js';
import { LAB_TESTS, LAB_PLAIN } from '../lib/clinical.js';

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

const where = (ctx) => (ctx?.bed ? `${ctx.ward}, bed ${ctx.bed}` : 'not admitted');
const fmt = (v, code) => `${v}${LAB_TESTS[code]?.unit ? ' ' + LAB_TESTS[code].unit : ''}`;
const midSentence = (t) => t.split(' ').map((w, i) => (i === 0 && !/^[A-Z0-9-]{2,}$/.test(w) ? w.toLowerCase() : /^[A-Z0-9-]{2,}$/.test(w) ? w : w.toLowerCase())).join(' ');
const who = (ctx) => `${ctx.name} (${ctx.age}${ctx.gender}), ${where(ctx)}${ctx.diagnosis ? `, admitted for ${midSentence(ctx.diagnosis)}` : ''}`;
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// Every alert answers three questions in plain words:
//   explanation = what happened, why = why it matters, action = what to do.
export async function createAlert(a) {
  if (a.dedupeKey) {
    const dup = await one(`SELECT id FROM alerts WHERE dedupe_key=$1 AND created_at > now() - interval '${DEDUPE_HOURS} hours'`, [a.dedupeKey]);
    if (dup) return null;
  }
  const row = await one(
    `INSERT INTO alerts (rule, severity, category, title, explanation, why, action, evidence, patient_id, route_role, route_staff_id,
                         escalate_role, escalate_at, dedupe_key, source_event_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, CASE WHEN $13::int IS NULL THEN NULL ELSE now() + ($13::int * interval '1 minute') END, $14, $15)
     RETURNING id, severity, category, title, patient_id, created_at`,
    [a.rule, a.severity, a.category, a.title, a.explanation, a.why || null, a.action || null, JSON.stringify(a.evidence || []), a.patientId || null,
      a.routeRole, a.routeStaffId || null, a.escalateRole || null, a.escalateAfterMin ?? null, a.dedupeKey || null, a.sourceEventId || null],
  );
  broadcast('alert', { id: row.id, severity: row.severity, category: row.category });
  // On the stream like everything else, so notifications (and anything later) can follow it. No patient detail in the summary.
  await emitEvent({ type: 'alert.raised', module: 'AI monitor', summary: `AI raised a ${row.severity} ${row.category} alert`, entity: 'alert', entityId: row.id, patientId: row.patient_id, payload: { alertId: row.id } });
  return row;
}

// ---------- Clinical rules ----------
async function onLabResult(ev) {
  const { code, value, flag } = ev.payload;
  const t = LAB_TESTS[code];
  const plain = LAB_PLAIN[code];
  if (!t) return;
  const ctx = await patientContext(ev.patient_id);
  if (!ctx) return;
  const history = await many(
    `SELECT value, resulted_at FROM lab_results WHERE patient_id=$1 AND test_code=$2 ORDER BY resulted_at DESC LIMIT 4`, [ev.patient_id, code],
  );

  // An outpatient whose consultation is over and whose report comes back abnormal: in most hospitals the
  // report waits until someone opens it, often after the patient has gone home. The AI sends it to the
  // doctor who saw them while they are still in the building.
  if (!ctx.admission_id && (flag === 'critical' || (flag === 'high' && code === 'TROP'))) {
    const op = await one(
      `SELECT v.id, v.doctor_id, v.token_no, v.diagnosis, v.done_at, s.name AS doctor FROM op_visits v JOIN staff s ON s.id=v.doctor_id
        WHERE v.patient_id=$1 AND v.status IN ('in_consult','done') AND v.visit_at > now() - interval '12 hours' ORDER BY v.id DESC LIMIT 1`, [ctx.id]);
    if (op) {
      const mins = op.done_at ? Math.max(1, Math.round((Date.now() - new Date(op.done_at)) / 60000)) : null;
      await createAlert({
        rule: 'lab.op_result', severity: code === 'TROP' || flag === 'critical' ? 'critical' : 'high', category: 'clinical', patientId: ctx.id, sourceEventId: ev.id,
        title: `${code === 'TROP' ? 'Heart damage marker raised' : `Dangerous ${plain.name.split(' (')[0]}`} — outpatient ${ctx.name}`,
        explanation: `${cap(plain.name)} is ${fmt(value, code)} (normal ${t.low}–${t.high}). ${ctx.name} (${ctx.age}${ctx.gender}) is an outpatient, ` +
          `token ${op.token_no} with ${op.doctor}${op.diagnosis ? ` for ${midSentence(op.diagnosis)}` : ''}${mins ? `; the consultation ended ${mins} min ago` : ''}. The patient is not admitted.`,
        why: `${plain.high || 'This value is outside the safe range.'} An outpatient with this result should not go home without being seen again.`,
        action: `${op.doctor} to call the patient back now and decide on admission.`,
        evidence: [...history].reverse().map((h) => ({ label: t.name, value: fmt(h.value, code), at: h.resulted_at })),
        routeRole: 'doctor', routeStaffId: op.doctor_id, escalateRole: 'md', escalateAfterMin: 10,
        dedupeKey: `lab.op_result:${ctx.id}:${code}`,
      });
      return;
    }
  }

  if (flag === 'critical') {
    const dir = t.critHigh != null && value >= t.critHigh ? 'high' : 'low';
    await createAlert({
      rule: 'lab.critical', severity: 'critical', category: 'clinical', patientId: ctx.id, sourceEventId: ev.id,
      title: `Dangerously ${dir} ${plain.name.split(' (')[0]} — ${ctx.name}`,
      explanation: `${cap(plain.name)} is ${fmt(value, code)}. The safe range is ${t.low}–${t.high}. ` +
        `The lab released the result just now; the AI flagged it before anyone opened the report. Patient: ${who(ctx)}.`,
      why: plain[dir] || 'This value is outside the safe range.',
      action: `${ctx.doctor_name || 'The treating doctor'} to review the patient now, start treatment and repeat the test.`,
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
    if (rising && vals[2] > t.high && ratio >= 1.5) {
      const hoursSpan = Math.max(1, Math.round((new Date(history[0].resulted_at) - new Date(history[2].resulted_at)) / 3600000));
      const creat = code === 'CREAT';
      await createAlert({
        rule: `lab.trend.${creat ? 'creatinine' : 'troponin'}`, severity: creat ? 'high' : 'critical', category: 'clinical', patientId: ctx.id, sourceEventId: ev.id,
        title: `${creat ? 'Kidneys getting worse' : 'Heart damage increasing'} — ${ctx.name}`,
        explanation: `${cap(plain.name)} has risen in three reports over ${hoursSpan} hours: ${vals.join(' → ')} ${t.unit}` +
          ` (${ratio.toFixed(1)} times the first value; normal is up to ${t.high}). Each report alone could be missed; the AI spotted the trend. Patient: ${who(ctx)}.`,
        why: creat
          ? 'A rise this fast usually means acute kidney injury. Caught early, it can often be reversed by changing fluids or medicines.'
          : 'A rising level means the heart muscle is still being damaged right now. Every hour of delay loses more heart muscle.',
        action: creat
          ? `${ctx.doctor_name || 'The treating doctor'} to review fluids and stop or adjust medicines that harm the kidneys.`
          : `Urgent cardiology review — ${ctx.doctor_name || 'the treating cardiologist'} to assess for the cath lab.`,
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
  if (sbp <= 100) parts.push(`blood pressure low at ${sbp}`);
  if (spo2 <= 93) parts.push(`oxygen level ${spo2}%`);
  if (rr >= 21 || rr <= 11) parts.push(`breathing ${rr} times a minute`);
  if (temp >= 38.1 || temp <= 36) parts.push(`temperature ${temp}°C`);
  await createAlert({
    rule: 'vitals.news2', severity, category: 'clinical', patientId: ctx.id, sourceEventId: ev.id,
    title: `Patient getting worse — ${ctx.name}`,
    explanation: `The early warning score (NEWS2, used in hospitals worldwide) is now ${score}${trail.length > 1 ? `, up from ${trail[0]} (${trail.join(' → ')})` : ' on the first set of vitals recorded'}. ` +
      `Signs: ${parts.join(', ') || 'one vital sign in the danger zone'}. Patient: ${who(ctx)}.`,
    why: severity === 'critical'
      ? 'A score of 7 or more means the patient may become critically ill soon. Acting early prevents cardiac arrests and ICU transfers.'
      : 'A score of 5–6 means the patient is deteriorating and needs a doctor within the hour.',
    action: severity === 'critical'
      ? 'Critical care team to assess now; nurse to check vitals every 15 minutes.'
      : `${ctx.doctor_name || 'The treating doctor'} to review within 1 hour; nurse to check vitals every hour.`,
    evidence: prev.slice(0, 3).reverse().map((p) => ({ label: 'Early warning score', value: String(p.news2), at: p.recorded_at })),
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
      title: `₹${total.toLocaleString('en-IN')} of items used but not billed — ${ctx.name}`,
      explanation: `${ctx.name} was discharged. Pharmacy and stores issued items that are not on the final bill: ` +
        `${unbilled.map((u) => `${u.item} (₹${u.amount.toLocaleString('en-IN')})`).join(', ')}.`,
      why: `The hospital loses ₹${total.toLocaleString('en-IN')} if the bill is closed as it is. Leaks like this add up to lakhs every month.`,
      action: 'Billing desk to add these items before the bill is closed.',
      evidence: unbilled.map((u) => ({ label: u.item, value: `₹${u.amount.toLocaleString('en-IN')}` })),
      routeRole: 'cfo', escalateRole: 'coo', escalateAfterMin: 120, dedupeKey: `rev.unbilled:${ev.entity_id}`,
    });
  }
  if (claimRisk) {
    await createAlert({
      rule: 'rev.claim_risk', severity: 'medium', category: 'revenue', patientId: ev.patient_id, sourceEventId: ev.id,
      title: `Insurance may reject ₹${amount.toLocaleString('en-IN')} — ${ctx.name}`,
      explanation: `The ${insurer || payer} claim for ${ctx.name} is ready to submit, but: ${claimRisk.reason.charAt(0).toLowerCase() + claimRisk.reason.slice(1)}.`,
      why: `Claims with this gap were rejected or short-paid ${claimRisk.history} in the last 90 days. A rejected claim means weeks of delay or lost money.`,
      action: `Insurance desk to ${claimRisk.fix} before submitting.`,
      evidence: [{ label: 'Missing', value: claimRisk.missing }],
      routeRole: 'cfo', dedupeKey: `rev.claim:${ev.entity_id}`,
    });
  }
}


// ---------- Journey checks (staff-run admissions) ----------
// When the treating doctor plans a discharge, the AI looks for anything still open on the patient.
async function onDischargePlanned(ev) {
  const ctx = await patientContext(ev.patient_id);
  if (!ctx?.admission_id) return;
  const [alerts, pending, abnormal] = await Promise.all([
    many(`SELECT title, severity FROM alerts WHERE patient_id=$1 AND category='clinical' AND status IN ('open','acknowledged') ORDER BY created_at DESC LIMIT 5`, [ctx.id]),
    many(`SELECT c.name FROM lab_orders o JOIN test_catalogue c ON c.code=o.test_code WHERE o.admission_id=$1 AND o.status IN ('ordered','collected')`, [ctx.admission_id]),
    many(`SELECT DISTINCT ON (test_code) test_name, value, unit, flag FROM lab_results WHERE admission_id=$1 ORDER BY test_code, resulted_at DESC`, [ctx.admission_id]),
  ]);
  const stillOut = abnormal.filter((r) => r.flag === 'critical' || r.flag === 'high' || r.flag === 'low');
  const issues = [
    ...alerts.map((a) => `open ${a.severity} alert: ${a.title.split(' — ')[0].toLowerCase()}`),
    ...pending.map((p) => `${p.name} result not back yet`),
    ...stillOut.map((r) => `latest ${r.test_name.toLowerCase()} still ${r.flag} (${r.value} ${r.unit})`),
  ];
  if (!issues.length) return;
  await createAlert({
    rule: 'clin.discharge_check', severity: alerts.some((a) => a.severity === 'critical') ? 'critical' : 'high', category: 'clinical', patientId: ctx.id, sourceEventId: ev.id,
    title: `Discharge planned with open issues — ${ctx.name}`,
    explanation: `${ctx.doctor_name || 'The treating doctor'} has planned the discharge of ${who(ctx)}, but ${issues.length === 1 ? 'one thing is' : `${issues.length} things are`} still open: ${issues.join('; ')}.`,
    why: 'Patients who go home with unresolved results or alerts are more likely to come back or come to harm.',
    action: `${ctx.doctor_name || 'The treating doctor'} to review these before the patient leaves, or record why it is safe to go.`,
    evidence: issues.map((i) => ({ label: 'Open', value: i })),
    routeRole: 'doctor', routeStaffId: ctx.doctor_id, escalateRole: 'md', escalateAfterMin: 30,
    dedupeKey: `clin.discharge_check:${ctx.admission_id}`,
  });
}

// When a final bill goes to an insurer or scheme, check the claim file has what payers ask for.
async function onBillFinalised(ev) {
  const { admissionId, amount, payer, insurer } = ev.payload || {};
  if (!['insurance', 'scheme', 'corporate'].includes(payer)) return;
  const summary = await one(`SELECT body FROM clinical_notes WHERE admission_id=$1 AND kind='discharge_summary' ORDER BY id DESC LIMIT 1`, [admissionId]);
  const missing = [];
  if (!summary) missing.push('discharge summary');
  else if (!summary.body?.icd10) missing.push('ICD-10 diagnosis code on the discharge summary');
  if (!insurer) missing.push('name of the insurer or scheme');
  if (!missing.length) return;
  const ctx = await one(`SELECT name FROM patients WHERE id=$1`, [ev.patient_id]);
  await createAlert({
    rule: 'rev.claim_docs', severity: 'medium', category: 'revenue', patientId: ev.patient_id, sourceEventId: ev.id,
    title: `Claim file incomplete — ${ctx.name}, ₹${Number(amount).toLocaleString('en-IN')}`,
    explanation: `The final bill for ${ctx.name} will be claimed from ${insurer || payer}, but the file is missing: ${missing.join(', ')}.`,
    why: 'Insurers and government schemes return claims that lack these, which delays payment by weeks.',
    action: 'Insurance desk to get the missing item from the treating doctor before submitting the claim.',
    evidence: missing.map((m) => ({ label: 'Missing', value: m })),
    routeRole: 'cfo', escalateRole: 'coo', escalateAfterMin: 240, dedupeKey: `rev.claim_docs:${admissionId}`,
  });
}

// ---------- Security rules ----------
async function onDoor(ev) {
  const { zone, zoneLevel, staffId, staffName, result } = ev.payload;
  if (result === 'denied' && staffId) {
    const n = await one(`SELECT count(*)::int AS n FROM door_events WHERE staff_id=$1 AND result='denied' AND at > now() - interval '30 minutes'`, [staffId]);
    if (n.n >= 3) {
      await createAlert({
        rule: 'sec.denied_repeat', severity: 'high', category: 'security', sourceEventId: ev.id,
        title: `Repeated attempts to enter ${zone} — ${staffName}`,
        explanation: `${staffName} tried to open the ${zone} door ${n.n} times in 30 minutes. Their role is not allowed in this area, so the door stayed locked each time.`,
        why: 'Repeated attempts at a restricted door can mean someone is trying to get in where they should not be.',
        action: 'Security to check the camera at that door and speak to the person.',
        routeRole: 'security', escalateRole: 'coo', escalateAfterMin: 15, dedupeKey: `sec.denied:${staffId}`,
      });
    }
  }
  if ((result === 'held_open' || result === 'forced') && zoneLevel === 'critical') {
    await createAlert({
      rule: 'sec.door', severity: 'high', category: 'security', sourceEventId: ev.id,
      title: `${zone} door ${result === 'forced' ? 'forced open' : 'left open'}`,
      explanation: `The ${zone} door was ${result === 'forced' ? 'opened without a valid card' : 'held open for over 60 seconds'}.`,
      why: `${zone} is a high-security area. While the door is open, anyone can walk in unrecorded.`,
      action: 'Security on duty to go to the door, close it and check who went in on camera.',
      routeRole: 'security', escalateRole: 'coo', escalateAfterMin: 10, dedupeKey: `sec.door:${zone}`,
    });
  }
}

// Repeated failed sign-ins for one username: the CIO checks with the account holder (account is not locked automatically).
async function onLoginFailed(ev) {
  const username = ev.payload?.username;
  if (!username) return;
  const n = await one(`SELECT count(*)::int AS n FROM events WHERE type='auth.login_failed' AND payload->>'username'=$1 AND created_at > now() - interval '15 minutes'`, [username]);
  if (n.n < 3) return;
  await createAlert({
    rule: 'sec.login_repeat', severity: 'high', category: 'security', sourceEventId: ev.id,
    title: `Repeated failed sign-ins for “${username}”`,
    explanation: `${n.n} wrong passwords for the username “${username}” in the last 15 minutes.`,
    why: 'Several wrong passwords in a short time can mean someone is guessing a password to get into patient records.',
    action: 'IT to check with the account holder and reset the password or disable the account if it was not them.',
    routeRole: 'cio', escalateRole: 'admin', escalateAfterMin: 30, dedupeKey: `sec.login:${username}`,
  });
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
      title: `Bed ${b.code} not cleaned for ${b.mins} minutes`,
      explanation: `The patient in bed ${b.code} (${b.ward}) left ${b.mins} minutes ago. The bed is still waiting to be cleaned. The target is 45 minutes.`,
      why: 'A bed that is not ready means a new patient waits in Emergency or in a corridor.',
      action: 'Housekeeping to clean the bed and mark it ready.',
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
      title: `Very sick patient waiting ${e.mins} minutes in Emergency`,
      explanation: `${e.name} came to Emergency with ${e.complaint.toLowerCase()} ${e.mins} minutes ago and was marked RED (most urgent), but no doctor has seen them yet.`,
      why: 'Red patients can die within minutes without treatment. They should be seen immediately.',
      action: 'Emergency doctor on duty to see the patient now.',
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
      title: `${c.room} running ${c.mins} minutes late`,
      explanation: `The ${c.procedure.toLowerCase()} in ${c.room} was due to start ${c.mins} minutes ago and has not started.`,
      why: 'Every later operation in this theatre will now start late: patients wait fasting, and surgeons and staff run into overtime.',
      action: 'Theatre coordinator to start the case or move the next cases to a free theatre.',
      routeRole: 'ot', escalateRole: 'coo', escalateAfterMin: 20, dedupeKey: `ops.ot:${c.id}`,
    });
  }
}

// Alerts not acknowledged in time move up to the next person.
export async function escalationScan() {
  const due = await many(
    `UPDATE alerts SET escalated=true WHERE status='open' AND escalated=false AND escalate_at IS NOT NULL AND escalate_at < now()
     RETURNING id, severity, category, title, escalate_role`,
  );
  for (const a of due) {
    broadcast('alert', { id: a.id, severity: a.severity, category: a.category, escalated: true });
    await emitEvent({ type: 'alert.escalated', module: 'AI monitor', summary: `A ${a.severity} ${a.category} alert moved up: nobody responded in time`, entity: 'alert', entityId: a.id, payload: { alertId: a.id, to: a.escalate_role } });
  }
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
    if (ev.type === 'ip.discharge_planned') return onDischargePlanned(ev);
    if (ev.type === 'bill.finalised') return onBillFinalised(ev);
    if (ev.type.startsWith('door.')) return onDoor(ev);
    if (ev.type === 'auth.login_failed') return onLoginFailed(ev);
  });
  const ops = setInterval(() => operationalScan().catch((e) => console.error('[ai] ops scan', e.message)), 60000);
  const esc = setInterval(() => escalationScan().catch((e) => console.error('[ai] escalation', e.message)), 20000);
  return () => { clearInterval(ops); clearInterval(esc); };
}

export async function eventsToday() {
  const r = await one(`SELECT count(*)::int AS n FROM events WHERE created_at > date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`);
  return r.n;
}

