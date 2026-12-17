// Live simulator: keeps the synthetic hospital moving in real time so every screen is alive during a demo.
// Everything it writes goes through the same event stream a real hospital's activity would.
import { one, many, q } from './db.js';
import { emitEvent } from './events.js';
import { makeRng } from './lib/rng.js';
import { istParts } from './lib/time.js';
import { LAB_TESTS, LAB_DP, labFlag, round, news2, news2RedFlag } from './lib/clinical.js';
import { ER_COMPLAINTS, DIAGNOSES, INSURERS } from './seed/data.js';

const r = makeRng(Date.now() % 100000);
let timer = null;
let running = false;
const state = { deteriorating: new Map(), doorScenario: null, lastDoorScenario: 0, lastRevenueCase: 0 };

const bill = (prefix) => `${prefix}${Date.now().toString(36).toUpperCase()}${r.int(100, 999)}`;
const money = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

async function randomPatient(kind = 'adult') {
  const max = await one('SELECT max(id)::int AS m FROM patients');
  for (let i = 0; i < 5; i++) {
    const p = await one(
      `SELECT id, name, uhid, payer, insurer, date_part('year', age(dob))::int AS age FROM patients WHERE id=$1`, [r.int(1, max.m)],
    );
    if (!p) continue;
    if (kind === 'child' && p.age > 14) continue;
    if (kind === 'adult' && p.age < 15) continue;
    return p;
  }
  return one(`SELECT id, name, uhid, payer, insurer FROM patients ORDER BY random() LIMIT 1`);
}

async function randomInpatient(preferIcu = false) {
  return one(
    `SELECT a.id AS admission_id, a.patient_id, a.diagnosis, a.department_id, p.name, w.kind AS ward_kind, w.building_id, b.code AS bed
       FROM admissions a JOIN patients p ON p.id=a.patient_id JOIN beds b ON b.id=a.bed_id JOIN wards w ON w.id=b.ward_id
      WHERE a.status='admitted' AND a.source <> 'desk' AND w.kind NOT IN ('er','daycare') ${preferIcu ? "AND w.kind IN ('icu','hdu','picu')" : ''}
      ORDER BY random() LIMIT 1`,
  );
}

// ---------- Actions ----------
async function opCheckIn() {
  const d = await one(`SELECT id, name, building_id, opd_fee FROM departments WHERE has_opd ORDER BY random() * (1.0 / GREATEST(daily_opd,1)) LIMIT 1`);
  const kind = /Paediatric|Neonat/.test(d.name) ? 'child' : 'adult';
  const p = await randomPatient(kind);
  const doc = await one(`SELECT id FROM staff WHERE department_id=$1 AND role_code='doctor' ORDER BY random() LIMIT 1`, [d.id]);
  const tok = await one(
    `SELECT COALESCE(max(token_no),0)+1 AS t FROM op_visits WHERE department_id=$1 AND visit_at > date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`, [d.id],
  );
  const v = await one(`INSERT INTO op_visits (patient_id, department_id, doctor_id, visit_at, token_no, status, fee) VALUES ($1,$2,$3,now(),$4,'waiting',$5) RETURNING id`,
    [p.id, d.id, doc.id, tok.t, d.opd_fee]);
  await emitEvent({ type: 'op.checkin', module: 'OP', summary: `${p.name} checked in — ${d.name}, token ${tok.t}`, entity: 'op_visit', entityId: v.id, patientId: p.id, buildingId: d.building_id });
}

async function labResult() {
  const a = await randomInpatient(r.chance(0.4));
  if (!a) return;
  let code = r.pick(['HB', 'WBC', 'PLT', 'CREAT', 'NA', 'K', 'GLU', 'CREAT', 'K']);
  if (/NSTEMI|STEMI|coronary|angina/i.test(a.diagnosis) && r.chance(0.5)) code = 'TROP';
  const t = LAB_TESTS[code];
  const last = await one(`SELECT value FROM lab_results WHERE patient_id=$1 AND test_code=$2 ORDER BY resulted_at DESC LIMIT 1`, [a.patient_id, code]);
  let value;
  const roll = r.next();
  if (roll < 0.004) {
    // Rare critical value
    value = code === 'K' ? r.float(6.1, 6.8) : code === 'NA' ? r.float(118, 124) : code === 'HB' ? r.float(5.6, 6.8) : code === 'GLU' ? r.float(410, 520) : t.normal[1] * 1.3;
  } else if (last && (code === 'CREAT' || code === 'TROP') && Number(last.value) > t.high && r.chance(0.6)) {
    value = Number(last.value) * r.float(1.15, 1.45); // existing rise continues
  } else if (last && r.chance(0.6)) {
    value = Number(last.value) * r.float(0.95, 1.05);
  } else {
    value = r.float(t.normal[0], t.normal[1]);
  }
  value = round(value, LAB_DP[code]);
  const flag = labFlag(code, value);
  const lab = await one(
    `INSERT INTO lab_results (patient_id, admission_id, test_code, test_name, value, unit, ref_low, ref_high, flag, resulted_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now()) RETURNING id`,
    [a.patient_id, a.admission_id, code, t.name, value, t.unit, t.low, t.high, flag],
  );
  await emitEvent({
    type: 'lab.result', module: 'Laboratory', summary: `${t.name} resulted for ${a.name}: ${value} ${t.unit}${flag !== 'normal' ? ` (${flag})` : ''}`,
    entity: 'lab_result', entityId: lab.id, patientId: a.patient_id, buildingId: a.building_id, payload: { labId: lab.id, code, value, flag },
  });
}

async function vitals() {
  // Usually a random patient; sometimes the next reading of a patient who is slowly getting worse.
  let a;
  const det = [...state.deteriorating.values()];
  // A patient who is getting worse is re-measured every few minutes, like a nurse doing closer observations.
  const due = det.filter((x) => Date.now() - (x.lastReading || 0) > 4 * 60000);
  if (due.length && r.chance(0.5)) { a = r.pick(due); a.lastReading = Date.now(); }
  else a = await randomInpatient(r.chance(0.55));
  if (!a) return;
  if (a.ward_kind === 'nicu') return;
  const prev = await one(`SELECT * FROM vitals WHERE admission_id=$1 ORDER BY recorded_at DESC LIMIT 1`, [a.admission_id]);
  const worsening = state.deteriorating.has(a.admission_id);
  const base = prev || { hr: 82, sbp: 124, dbp: 78, spo2: 97, rr: 17, temp: 36.9 };
  const step = worsening ? 1 : 0;
  const v = {
    hr: Math.round(Number(base.hr) + (worsening ? r.int(6, 12) : r.int(-5, 5))),
    sbp: Math.round(Number(base.sbp) - (worsening ? r.int(6, 12) : r.int(-6, 6))),
    dbp: Math.round(Number(base.dbp) - (worsening ? r.int(2, 6) : r.int(-4, 4))),
    spo2: Math.min(100, Math.round(Number(base.spo2) - (worsening ? r.int(1, 2) : r.int(-1, 1)))),
    rr: Math.round(Number(base.rr) + (worsening ? r.int(1, 3) : r.int(-1, 1))),
    temp: round(Number(base.temp) + (worsening ? r.float(0.2, 0.5) : r.float(-0.2, 0.2)) * (step || 1), 1),
  };
  // Keep stable patients inside a believable range.
  if (!worsening) {
    v.hr = Math.min(108, Math.max(58, v.hr)); v.sbp = Math.min(150, Math.max(104, v.sbp)); v.spo2 = Math.max(95, v.spo2);
    v.rr = Math.min(20, Math.max(12, v.rr)); v.temp = Math.min(37.9, Math.max(36.2, v.temp));
  }
  const score = news2(v);
  if (score >= 8 || (worsening && r.chance(0.15))) state.deteriorating.delete(a.admission_id); // treated / transferred
  const row = await one(
    `INSERT INTO vitals (patient_id, admission_id, hr, sbp, dbp, spo2, rr, temp, consciousness, news2, recorded_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'A',$9,now()) RETURNING id`,
    [a.patient_id, a.admission_id, v.hr, v.sbp, v.dbp, v.spo2, v.rr, v.temp, score],
  );
  await emitEvent({
    type: 'vitals.recorded', module: 'Nursing', summary: `Vitals for ${a.name} (${a.bed}): HR ${v.hr}, BP ${v.sbp}/${v.dbp}, SpO₂ ${v.spo2}% — NEWS2 ${score}`,
    entity: 'vitals', entityId: row.id, patientId: a.patient_id, buildingId: a.building_id,
    payload: { news2: score, redFlag: news2RedFlag(v), ...v },
  });
}

async function maybeStartDeterioration() {
  if (state.deteriorating.size >= 2 || !r.chance(0.008)) return;
  const a = await randomInpatient(true);
  if (a) state.deteriorating.set(a.admission_id, a);
}

async function erArrival() {
  const complaint = r.pick(ER_COMPLAINTS);
  const p = await randomPatient(complaint === 'Child with high fever' ? 'child' : 'adult');
  const triage = r.weighted([['red', 12], ['yellow', 38], ['green', 50]]);
  const e = await one(
    `INSERT INTO er_visits (patient_id, triage, complaint, arrived_at, status, mlc) VALUES ($1,$2,$3,now(),'waiting',$4) RETURNING id`,
    [p.id, triage, complaint, /accident|Fall|Poison|Snake|Burns/.test(complaint)],
  );
  await emitEvent({ type: 'er.arrival', module: 'Emergency', summary: `ER arrival — ${complaint} (triage ${triage.toUpperCase()})`, entity: 'er_visit', entityId: e.id, patientId: p.id, buildingId: 1, payload: { triage } });
}

async function discharge() {
  const a = await one(
    `SELECT a.*, p.name, p.insurer, w.bed_rate, w.name AS ward, w.building_id, b.code AS bed
       FROM admissions a JOIN patients p ON p.id=a.patient_id JOIN beds b ON b.id=a.bed_id JOIN wards w ON w.id=b.ward_id
      WHERE a.status='admitted' AND a.source <> 'desk' AND a.discharge_ordered_at IS NULL AND w.kind NOT IN ('er') AND (a.admitted_at + (a.expected_los * interval '1 day')) < now()
      ORDER BY random() LIMIT 1`,
  );
  if (!a) return;
  const losDays = Math.max(1, Math.ceil((Date.now() - new Date(a.admitted_at)) / 86400000));
  const amount = Math.round((losDays * a.bed_rate * r.float(2.3, 3.0)) / 100) * 100;
  await q(`UPDATE admissions SET status='discharged', discharged_at=now() WHERE id=$1`, [a.id]);
  await q(`UPDATE beds SET status='cleaning', status_since=now() WHERE id=$1`, [a.bed_id]);
  await q(`INSERT INTO bills (bill_no, patient_id, admission_id, category, department_id, amount, paid, payer, created_at) VALUES ($1,$2,$3,'ip',$4,$5,$6,$7,now())`,
    [bill('IPB'), a.patient_id, a.id, a.department_id, amount, a.payer === 'cash' ? amount : Math.round(amount * 0.2), a.payer]);

  // Revenue checks the AI runs at every discharge (simulated findings for the demo).
  const payload = { amount, payer: a.payer, insurer: a.insurer };
  const since = Date.now() - state.lastRevenueCase;
  if (since > 6 * 60000 && r.chance(0.35)) {
    state.lastRevenueCase = Date.now();
    if (a.payer === 'insurance' || a.payer === 'scheme' || r.chance(0.4)) {
      payload.claimRisk = r.pick([
        { reason: 'Pre-authorisation approved ₹' + Math.round(amount * 0.7).toLocaleString('en-IN') + ' but the final bill is higher, and no enhancement request was raised', missing: 'Enhancement approval', history: '41% of the time', fix: 'raise an enhancement request with the TPA before discharge' },
        { reason: 'Discharge summary has no ICD-10 diagnosis code and the implant sticker is not attached', missing: 'ICD-10 code, implant sticker', history: '36% of the time', fix: 'add the code and scan the sticker into the file' },
        { reason: 'Investigation reports supporting the diagnosis are not attached to the claim file', missing: 'Supporting reports', history: '29% of the time', fix: 'attach the CT report and cultures' },
      ]);
      payload.insurer = payload.insurer || r.pick(INSURERS);
    } else {
      const items = [['Central line kit', 3850], ['Infusion pump set ×3', 2700], ['Meropenem 1 g ×4', 9600], ['Ultrasound-guided procedure charge', 4500], ['Albumin 20% ×2', 11200], ['Physiotherapy sessions ×4', 3200]];
      payload.unbilled = [r.pick(items), r.pick(items)].filter((x, i, arr) => arr.findIndex((y) => y[0] === x[0]) === i).map(([item, amt]) => ({ item, amount: amt }));
    }
  }
  await emitEvent({ type: 'ip.discharge', module: 'Inpatient', summary: `${a.name} discharged from ${a.ward} — bill ${money(amount)}`, entity: 'admission', entityId: a.id, patientId: a.patient_id, buildingId: a.building_id, payload });
}

async function admit() {
  const bed = await one(
    `SELECT b.id, b.code, w.id AS ward_id, w.name AS ward, w.kind, w.building_id, w.department_id FROM beds b JOIN wards w ON w.id=b.ward_id
      WHERE b.status='vacant' AND w.kind NOT IN ('er','daycare','nicu') ORDER BY random() LIMIT 1`,
  );
  if (!bed) return;
  const dept = bed.department_id
    ? await one('SELECT id, code FROM departments WHERE id=$1', [bed.department_id])
    : await one(`SELECT id, code FROM departments WHERE has_opd AND code = ANY($1) ORDER BY random() LIMIT 1`, [Object.keys(DIAGNOSES)]);
  const code = DIAGNOSES[dept.code] ? dept.code : 'GMED';
  const p = await randomPatient(bed.kind === 'picu' || code === 'PAED' ? 'child' : 'adult');
  const doc = await one(`SELECT id FROM staff WHERE department_id=$1 AND role_code='doctor' ORDER BY random() LIMIT 1`, [dept.id]) ||
    await one(`SELECT id FROM staff WHERE role_code='doctor' ORDER BY random() LIMIT 1`);
  const busy = await one(`SELECT 1 FROM admissions WHERE patient_id=$1 AND status='admitted'`, [p.id]);
  if (busy) return;
  const id = (await one(`SELECT nextval(pg_get_serial_sequence('admissions','id'))::int AS id`)).id;
  const yy = String(istParts().y).slice(2);
  await q(
    `INSERT INTO admissions (id, ip_no, patient_id, department_id, doctor_id, bed_id, admitted_at, status, payer, diagnosis, expected_los)
     VALUES ($1,$2,$3,$4,$5,$6,now(),'admitted',$7,$8,$9)`,
    [id, `IP${yy}${String(id).padStart(6, '0')}`, p.id, dept.id, doc.id, bed.id, p.payer, r.pick(DIAGNOSES[code]), r.int(2, 6)],
  );
  await q(`UPDATE beds SET status='occupied', status_since=now() WHERE id=$1`, [bed.id]);
  await emitEvent({ type: 'ip.admit', module: 'Inpatient', summary: `${p.name} admitted to ${bed.ward}, bed ${bed.code}`, entity: 'admission', entityId: id, patientId: p.id, buildingId: bed.building_id });
}

async function doorEvent() {
  // A scripted case every ~25 minutes: someone repeatedly trying a zone they are not cleared for.
  if (!state.doorScenario && Date.now() - state.lastDoorScenario > 25 * 60000 && r.chance(0.2)) {
    const z = await one(`SELECT * FROM access_zones WHERE level='critical' ORDER BY random() LIMIT 1`);
    const s = await one(`SELECT id, name FROM staff WHERE role_code='support' ORDER BY random() LIMIT 1`);
    state.doorScenario = { zone: z, staff: s, left: 3 };
    state.lastDoorScenario = Date.now();
  }
  let zone, staff, result, reason;
  if (state.doorScenario) {
    ({ zone, staff } = state.doorScenario);
    result = 'denied'; reason = 'Role not permitted in zone';
    if (--state.doorScenario.left <= 0) state.doorScenario = null;
  } else {
    zone = await one(`SELECT * FROM access_zones ORDER BY random() LIMIT 1`);
    staff = await one(`SELECT id, name FROM staff WHERE role_code = ANY($1) AND active ORDER BY random() LIMIT 1`, [zone.roles]);
    result = r.chance(0.004) ? 'held_open' : 'granted';
  }
  await q(`INSERT INTO door_events (zone_id, staff_id, result, reason, at) VALUES ($1,$2,$3,$4,now())`, [zone.id, staff?.id || null, result, reason || null]);
  await emitEvent({
    type: `door.${result}`, module: 'Access control', summary: `${zone.name}: ${result.replace('_', ' ')} — ${staff?.name || 'unknown card'}`,
    entity: 'access_zone', entityId: zone.id, buildingId: zone.building_id,
    payload: { zone: zone.name, zoneLevel: zone.level, staffId: staff?.id, staffName: staff?.name, result },
  });
}

// ---------- Progression of things already in motion ----------
async function progress() {
  const called = await many(`UPDATE op_visits SET status='in_consult' WHERE id IN (
      SELECT id FROM op_visits WHERE status='waiting' AND source <> 'app' AND visit_at < now() - interval '22 minutes' LIMIT 6) RETURNING id, department_id`);
  if (called.length) {
    await emitEvent({ type: 'op.called', module: 'OP', summary: `${called.length} outpatient${called.length === 1 ? '' : 's'} called in for consultation`,
      payload: { visitIds: called.map((v) => v.id), departments: [...new Set(called.map((v) => v.department_id))] } });
  }
  const done = await many(`UPDATE op_visits SET status='done' WHERE id IN (
      SELECT id FROM op_visits WHERE status='in_consult' AND source <> 'app' AND visit_at < now() - interval '40 minutes' LIMIT 6)
      RETURNING id, patient_id, department_id, fee, source`);
  for (const v of done) {
    if (v.source === 'desk') {
      // Paid at the front desk when the visit was booked; nothing more to bill.
      await emitEvent({ type: 'op.completed', module: 'OP', summary: 'Consultation completed', entity: 'op_visit', entityId: v.id, patientId: v.patient_id, payload: { amount: 0, departmentId: v.department_id } });
      continue;
    }
    let total = v.fee;
    await q(`INSERT INTO bills (bill_no, patient_id, category, department_id, amount, paid, payer, created_at) VALUES ($1,$2,'op',$3,$4,$4,'cash',now())`, [bill('OPB'), v.patient_id, v.department_id, v.fee]);
    if (r.chance(0.45)) {
      const amt = r.int(3, 28) * 100;
      total += amt;
      await q(`INSERT INTO bills (bill_no, patient_id, category, department_id, amount, paid, payer, created_at)
               VALUES ($1,$2,'pharmacy',(SELECT id FROM departments WHERE code='PHAR'),$3,$3,'cash',now())`, [bill('PHB'), v.patient_id, amt]);
    }
    const who = await one(`SELECT p.name, d.name AS dept FROM patients p, departments d WHERE p.id=$1 AND d.id=$2`, [v.patient_id, v.department_id]);
    await emitEvent({ type: 'op.completed', module: 'OP', summary: `${who.name}: ${who.dept} consultation completed — billed ${money(total)}`,
      entity: 'op_visit', entityId: v.id, patientId: v.patient_id, payload: { amount: total, departmentId: v.department_id } });
  }

  // ER: doctors see waiting patients (red first) — but not always instantly, which is what the AI watches for.
  await q(`UPDATE er_visits SET seen_at=now(), status='treating' WHERE id IN (
      SELECT id FROM er_visits WHERE status='waiting' AND (
        (triage='red' AND arrived_at < now() - interval '3 minutes' AND random() < 0.8) OR
        (triage='yellow' AND arrived_at < now() - interval '15 minutes') OR
        (triage='green' AND arrived_at < now() - interval '35 minutes')) LIMIT 4)`);
  await q(`UPDATE er_visits SET status = CASE WHEN triage='green' THEN 'discharged' ELSE 'admitted' END WHERE id IN (
      SELECT id FROM er_visits WHERE status='treating' AND seen_at < now() - interval '3 hours' LIMIT 4)`);

  // Housekeeping cleans most beds within 25–55 minutes; a few slip, and the AI notices.
  const cleaned = await many(`UPDATE beds b SET status='vacant', status_since=now() FROM (
      SELECT id, status_since AS since FROM beds WHERE status='cleaning' AND status_since < now() - (interval '1 minute' * (25 + (id % 30)))
      AND (id % 9) <> 0 LIMIT 3) o WHERE b.id=o.id RETURNING b.id, b.code, b.ward_id, round(extract(epoch FROM now() - o.since)/60)::int AS minutes`);
  for (const b of cleaned) {
    const w = await one('SELECT name, building_id FROM wards WHERE id=$1', [b.ward_id]);
    await emitEvent({ type: 'bed.ready', module: 'Housekeeping', summary: `Bed ${b.code} cleaned and ready — ${w.name}`, entity: 'bed', entityId: b.id, buildingId: w.building_id, payload: { minutes: b.minutes } });
  }

  // Operation theatres move through the day's list.
  const started = await many(`UPDATE ot_cases SET status='in_progress', started_at=now() WHERE id IN (
      SELECT id FROM ot_cases WHERE status IN ('scheduled','delayed') AND scheduled_at < now() - interval '5 minutes'
        AND (status='delayed' OR random() < 0.93) LIMIT 2) RETURNING id, procedure, ot_room_id`);
  for (const c of started) {
    const room = await one('SELECT name, building_id FROM ot_rooms WHERE id=$1', [c.ot_room_id]);
    await emitEvent({ type: 'ot.started', module: 'Operation theatre', summary: `${room.name}: ${c.procedure} started`, entity: 'ot_case', entityId: c.id, buildingId: room.building_id });
  }
  await q(`UPDATE ot_cases SET status='delayed' WHERE status='scheduled' AND scheduled_at < now() - interval '20 minutes'`);
  const ended = await many(`UPDATE ot_cases SET status='done', ended_at=now() WHERE id IN (
      SELECT id FROM ot_cases WHERE status='in_progress' AND started_at < now() - (interval '1 minute' * (60 + (id % 180))) LIMIT 2)
      RETURNING id, procedure, ot_room_id`);
  for (const c of ended) {
    const room = await one('SELECT name, building_id FROM ot_rooms WHERE id=$1', [c.ot_room_id]);
    await emitEvent({ type: 'ot.completed', module: 'Operation theatre', summary: `${room.name}: ${c.procedure} completed`, entity: 'ot_case', entityId: c.id, buildingId: room.building_id });
  }
}

async function tick() {
  if (running) return;
  running = true;
  try {
    const h = istParts().h;
    const daytime = h >= 8 && h < 20;
    const action = r.weighted([[opCheckIn, daytime ? 30 : 2], [labResult, 18], [vitals, 20], [doorEvent, 14]]);
    await action();
    // Admissions, discharges and emergency arrivals run at a real hospital's hourly pace (a tick is 4 seconds,
    // so 900 ticks an hour): about 108 admissions and 108 discharges a day, and about 110 emergency arrivals.
    if (r.chance((daytime ? 6 : 3) / 900)) await admit();
    if (r.chance((daytime ? 8 : 1) / 900)) await discharge();
    if (r.chance((daytime ? 5.5 : 3.5) / 900)) await erArrival();
    if (r.chance(0.5)) await (r.chance(0.5) ? vitals() : doorEvent());
    await maybeStartDeterioration();
    await progress();
  } catch (e) {
    console.error('[simulator]', e.message);
  } finally {
    running = false;
  }
}

export function startSimulator(tickMs) {
  stopSimulator();
  timer = setInterval(tick, tickMs);
  console.log(`[simulator] running every ${tickMs} ms`);
}
export function stopSimulator() {
  if (timer) clearInterval(timer);
  timer = null;
}
