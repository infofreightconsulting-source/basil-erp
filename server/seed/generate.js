// Generates the synthetic demo hospital: ~600 beds, 3 buildings, 50 departments,
// ~2,150 staff, ~95,000 patients, 30 days of detailed activity and 180 days of daily statistics.
// Every record is fictional and marked synthetic.
import bcrypt from 'bcryptjs';
import { bulkInsert } from '../db.js';
import { makeRng } from '../lib/rng.js';
import { istAt, istMidnight, istDow, istDateStr, minutes, hours, days } from '../lib/time.js';
import { LAB_TESTS, LAB_DP, LAB_PLAIN, labFlag, round, news2 } from '../lib/clinical.js';
import {
  BUILDINGS, DEPARTMENTS, WARDS, OT_ROOMS, ROLES, DEMO_USERS, DEMO_PASSWORD, NAME_GROUPS, CITIES,
  INSURERS, SCHEMES, CORPORATES, DIAGNOSES, ER_COMPLAINTS, PROCEDURES, ACCESS_ZONES,
} from './data.js';

const WEEKDAY_FACTOR = [0.3, 1.15, 1.05, 1.0, 1.0, 0.97, 0.85]; // Sun..Sat
const HISTORY_DAYS = 180;
const DETAIL_DAYS = 30;

export async function generate(client, opts = {}) {
  const now = opts.now || new Date();
  const r = makeRng(opts.seed || 20261202);
  const hospitalName = process.env.HOSPITAL_NAME || 'Basil Demo Hospital';
  const hospitalCity = process.env.HOSPITAL_CITY || 'Hyderabad';
  const log = opts.log || console.log;
  const t0 = Date.now();

  const groupWeights = NAME_GROUPS.map((g) => [g, g[0]]);
  let lastGroup = NAME_GROUPS[0];
  const pickName = (g) => {
    const grp = r.weighted(groupWeights);
    lastGroup = grp;
    return `${r.pick(g === 'F' ? grp[3] : grp[2])} ${r.pick(grp[4])}`;
  };
  const phone = () => `9${r.int(100000000, 999999999)}`;

  // ---------- Hospital, buildings, departments, wards, beds ----------
  const totalBeds = WARDS.reduce((s, w) => s + w[6], 0);
  await client.query('INSERT INTO hospital (id, name, city, tagline, beds_total) VALUES (1,$1,$2,$3,$4)', [
    hospitalName, hospitalCity, 'Multi-speciality · Tertiary & quaternary care', totalBeds,
  ]);

  const bId = {};
  BUILDINGS.forEach((b, i) => (bId[b.code] = i + 1));
  await bulkInsert(client, 'buildings', ['id', 'code', 'name', 'floors'], BUILDINGS.map((b, i) => [i + 1, b.code, b.name, b.floors]));

  const dept = {};
  DEPARTMENTS.forEach((d, i) => (dept[d[0]] = { id: i + 1, code: d[0], name: d[1], kind: d[2], building: d[3], opd: d[4], fee: d[5], daily: d[6] }));
  await bulkInsert(client, 'departments', ['id', 'code', 'name', 'kind', 'building_id', 'has_opd', 'opd_fee', 'daily_opd'],
    DEPARTMENTS.map((d, i) => [i + 1, d[0], d[1], d[2], bId[d[3]], d[4], d[5], d[6]]));
  const opdDepts = Object.values(dept).filter((d) => d.opd);

  const wards = WARDS.map((w, i) => ({ id: i + 1, code: w[0], name: w[1], kind: w[2], building: w[3], floor: w[4], dept: w[5], beds: w[6], rate: w[7] }));
  await bulkInsert(client, 'wards', ['id', 'code', 'name', 'kind', 'building_id', 'floor', 'department_id', 'bed_rate'],
    wards.map((w) => [w.id, w.code, w.name, w.kind, bId[w.building], w.floor, w.dept ? dept[w.dept].id : null, w.rate]));

  const beds = [];
  for (const w of wards) for (let n = 1; n <= w.beds; n++) beds.push({ id: beds.length + 1, code: `${w.code}-${String(n).padStart(2, '0')}`, ward: w });

  // ---------- Roles ----------
  await bulkInsert(client, 'roles', ['code', 'name', 'modules'], ROLES.map((x) => [x[0], x[1], x[2]]));

  // ---------- Staff ----------
  const staff = [];
  const doctorsByDept = {};
  const addStaff = (name, gender, role, designation, deptCode, joined) => {
    const id = staff.length + 1;
    staff.push([id, `BH${String(10000 + id)}`, name, gender, role, designation, dept[deptCode].id, phone(), true, joined]);
    if (role === 'doctor') (doctorsByDept[deptCode] ||= []).push(id);
    return id;
  };
  const randJoin = () => new Date(Date.UTC(r.int(2008, 2026), r.int(0, 11), r.int(1, 28)));

  const demoStaff = {};
  for (const [username, name, title, role, gender, dcode] of DEMO_USERS) {
    const staffRole = ['ceo', 'cfo', 'coo', 'cio', 'admin'].includes(role) ? 'admin_staff' : role === 'md' ? 'doctor' : role;
    demoStaff[username] = addStaff(name, gender, staffRole, title, dcode, randJoin());
  }
  for (const d of Object.values(dept)) {
    let count = 0;
    if (d.opd) count = Math.ceil(d.daily / 14) + 2;
    count += { CCM: 22, EMER: 18, ANES: 34, LAB: 10, RAD: 14, NUCM: 4, BB: 3 }[d.code] || 0;
    for (let i = 0; i < count; i++) {
      const g = r.chance(0.42) ? 'F' : 'M';
      const desig = i < Math.max(2, Math.round(count * 0.35)) ? 'Senior Consultant' : i < count * 0.75 ? 'Consultant' : 'Associate Consultant';
      addStaff(`Dr. ${pickName(g)}`, g, 'doctor', `${desig} — ${d.name}`, d.code, randJoin());
    }
  }
  const bulk = [
    ['NURS', 'nurse', 880, ['Staff Nurse', 'Senior Staff Nurse', 'Nurse In-charge', 'Nursing Supervisor'], 0.88],
    ['LAB', 'technician', 85, ['Lab Technician', 'Senior Lab Technician'], 0.5],
    ['RAD', 'technician', 55, ['Radiographer', 'CT/MRI Technologist'], 0.4],
    ['NUCM', 'technician', 10, ['Nuclear Medicine Technologist'], 0.4],
    ['BB', 'technician', 14, ['Blood Bank Technician'], 0.5],
    ['ANES', 'technician', 40, ['OT Technician', 'Anaesthesia Technician'], 0.3],
    ['CSSD', 'technician', 24, ['CSSD Technician'], 0.4],
    ['BIOM', 'technician', 18, ['Biomedical Engineer'], 0.2],
    ['PHAR', 'pharmacist', 58, ['Pharmacist', 'Senior Pharmacist'], 0.5],
    ['HK', 'housekeeping', 210, ['Housekeeping Attendant', 'Housekeeping Supervisor'], 0.6],
    ['LAUN', 'support', 38, ['Linen Attendant'], 0.5],
    ['DIET', 'support', 48, ['Dietician', 'Kitchen Staff'], 0.5],
    ['SEC', 'security', 105, ['Security Guard', 'Security Supervisor'], 0.15],
    ['AMB', 'support', 28, ['Ambulance Driver', 'EMT'], 0.1],
    ['FO', 'reception', 72, ['Front Office Executive', 'Patient Relations Officer'], 0.65],
    ['BILL', 'admin_staff', 64, ['Billing Executive', 'Insurance Coordinator', 'TPA Desk Executive'], 0.55],
    ['FIN', 'admin_staff', 26, ['Accounts Executive', 'Finance Manager'], 0.4],
    ['HR', 'admin_staff', 18, ['HR Executive', 'HR Manager'], 0.6],
    ['IT', 'admin_staff', 22, ['System Engineer', 'Network Engineer', 'HIS Support'], 0.25],
  ];
  for (const [dcode, role, n, desigs, femaleShare] of bulk) {
    for (let i = 0; i < n; i++) {
      const g = r.chance(femaleShare) ? 'F' : 'M';
      addStaff(pickName(g), g, role, r.pick(desigs), dcode, randJoin());
    }
  }
  await bulkInsert(client, 'staff', ['id', 'emp_code', 'name', 'gender', 'role_code', 'designation', 'department_id', 'phone', 'active', 'joined_on'], staff);
  const staffByRole = {};
  for (const s of staff) (staffByRole[s[4]] ||= []).push(s[0]);

  // ---------- Demo users ----------
  const hash = bcrypt.hashSync(DEMO_PASSWORD, 10);
  await bulkInsert(client, 'users', ['staff_id', 'username', 'password_hash', 'role_code', 'display_name', 'title'],
    DEMO_USERS.map(([u, name, title, role]) => [demoStaff[u], u, hash, role, name, title]));
  // Let the demo cardiologist see her own patients in the story.
  const demoDoctor = demoStaff.doctor;
  doctorsByDept.CARD.unshift(demoDoctor, demoDoctor);

  // ---------- Patients ----------
  const patients = [];
  const pools = { adult: [], woman: [], child: [], infant: [] };
  const bloods = [['B+', 32], ['O+', 30], ['A+', 21], ['AB+', 8], ['O-', 3], ['B-', 3], ['A-', 2], ['AB-', 1]];
  const payerMix = [['cash', 46], ['insurance', 30], ['corporate', 9], ['scheme', 15]];
  const makePatient = (createdAt, kind) => {
    const id = patients.length + 1;
    let gender, age;
    if (kind === 'infant') { gender = r.chance(0.5) ? 'F' : 'M'; age = 0; }
    else if (kind === 'child') { gender = r.chance(0.5) ? 'F' : 'M'; age = r.int(1, 14); }
    else if (kind === 'woman') { gender = 'F'; age = r.int(20, 42); }
    else { gender = r.chance(0.47) ? 'F' : 'M'; age = Math.min(92, Math.max(15, Math.round(r.normal(46, 16)))); }
    const dob = new Date(createdAt.getTime() - days(age * 365 + r.int(0, 364)));
    const payer = r.weighted(payerMix);
    const insurer = payer === 'insurance' ? r.pick(INSURERS) : payer === 'scheme' ? r.pick(SCHEMES) : payer === 'corporate' ? r.pick(CORPORATES) : null;
    const name = kind === 'infant' ? `Baby of ${pickName('F')}` : pickName(gender);
    const abha = r.chance(kind === 'infant' ? 0.1 : 0.56) ? `${r.int(10, 99)}-${r.int(1000, 9999)}-${r.int(1000, 9999)}-${r.int(1000, 9999)}` : null;
    patients.push([id, `BSL${String(id).padStart(7, '0')}`, abha, name, gender, dob, phone(), r.weighted(CITIES), r.weighted(bloods), payer, insurer, r.weighted(lastGroup[1]), true, createdAt]);
    if (kind === 'infant') pools.infant.push(id);
    else if (kind === 'child') pools.child.push(id);
    else { pools.adult.push(id); if (gender === 'F' && age >= 20 && age <= 42) pools.woman.push(id); }
    return id;
  };
  const oldest = new Date(Date.UTC(2023, 0, 1)).getTime();
  const recentStart = istMidnight(-DETAIL_DAYS, now).getTime();
  for (let i = 0; i < 85000; i++) {
    const kind = r.weighted([['adult', 84], ['child', 16]]);
    makePatient(new Date(r.float(oldest, recentStart)), kind);
  }
  const pickPatient = (kind = 'adult') => r.pick(pools[kind].length ? pools[kind] : pools.adult);

  // ---------- Counters for daily statistics of the detail window ----------
  const dayStats = {}; // dayOffset -> counters
  const ds = (off) => (dayStats[off] ||= { op: 0, er: 0, adm: 0, dis: 0, surg: 0, delays: 0, opWait: [] });
  const dayOffsetOf = (d) => Math.floor((d.getTime() - istMidnight(0, now).getTime()) / days(1));

  // ---------- Beds and current admissions ----------
  const admissions = [];
  const bedRows = [];
  const ipDeptWeights = opdDepts.filter((d) => DIAGNOSES[d.code]).map((d) => [d.code, d.daily]);
  const pickAdmissionKind = (dcode) => (dcode === 'NEON' ? 'infant' : dcode === 'PAED' || dcode === 'PSUR' ? 'child' : dcode === 'OBGY' ? 'woman' : 'adult');
  const ipPayer = () => r.weighted([['cash', 30], ['insurance', 40], ['corporate', 12], ['scheme', 18]]);
  const losFor = (kind) => ({ icu: r.int(2, 9), nicu: r.int(3, 18), picu: r.int(2, 7), hdu: r.int(1, 4), general: r.int(2, 6), private: r.int(2, 6), er: 0, daycare: 0 })[kind];
  const occProb = { icu: 0.93, nicu: 0.86, picu: 0.83, hdu: 0.9, general: 0.92, private: 0.87, er: 0.62, daycare: 0.55 };
  const currentAdmissions = [];
  let ipSeq = 1;
  const ipNo = (d) => `IP${istDateStr(d).slice(2, 4)}${String(ipSeq++).padStart(6, '0')}`;

  for (const b of beds) {
    const w = b.ward;
    if (r.chance(occProb[w.kind])) {
      const dcode = w.dept && DIAGNOSES[w.dept] ? w.dept : w.kind === 'nicu' ? 'NEON' : w.dept === 'CCM' ? 'CCM' : r.weighted(ipDeptWeights);
      const kind = pickAdmissionKind(dcode);
      const expected = Math.max(1, losFor(w.kind) || 1);
      const admittedAt = w.kind === 'er' ? new Date(now.getTime() - minutes(r.int(20, 600)))
        : w.kind === 'daycare' ? new Date(now.getTime() - minutes(r.int(30, 300)))
        : new Date(now.getTime() - minutes(r.int(60, Math.max(120, expected * 1440))));
      const patientId = kind === 'infant' ? makePatient(new Date(admittedAt.getTime() - hours(r.int(1, 72))), 'infant') : pickPatient(kind);
      const docDept = doctorsByDept[dcode] ? dcode : 'GMED';
      const a = {
        id: admissions.length + 1, ip_no: ipNo(admittedAt), patient_id: patientId, department_id: dept[dcode].id,
        doctor_id: r.pick(doctorsByDept[docDept]), bed_id: b.id, admitted_at: admittedAt, discharged_at: null, status: 'admitted',
        payer: ipPayer(), diagnosis: r.pick(DIAGNOSES[dcode]), expected_los: expected, ward: w, dcode,
      };
      admissions.push(a);
      currentAdmissions.push(a);
      bedRows.push([b.id, b.code, w.id, 'occupied', admittedAt]);
    } else {
      const st = r.weighted([['vacant', 70], ['cleaning', 25], ['blocked', 5]]);
      bedRows.push([b.id, b.code, w.id, st, new Date(now.getTime() - minutes(st === 'cleaning' ? r.int(5, 72) : r.int(30, 900)))]);
    }
  }
  await bulkInsert(client, 'beds', ['id', 'code', 'ward_id', 'status', 'status_since'], bedRows);

  // The demo cardiologist's own patients include two the AI should be watching closely.
  const mine = currentAdmissions.filter((a) => a.doctor_id === demoDoctor && !['er', 'daycare'].includes(a.ward.kind));
  if (mine[0]) { mine[0].diagnosis = 'Acute coronary syndrome — NSTEMI'; mine[0].forceTrend = 'TROP'; mine[0].admitted_at = new Date(now.getTime() - hours(r.int(52, 62))); }
  if (mine[1]) { mine[1].diagnosis = 'Heart failure — decompensated'; mine[1].forceTrend = 'CREAT'; mine[1].admitted_at = new Date(now.getTime() - hours(r.int(60, 80))); }

  // ---------- Discharged admissions (last 30 days) + IP bills ----------
  const bills = [];
  let billSeq = 1;
  const billNo = (d, prefix) => `${prefix}${istDateStr(d).slice(2).replace(/-/g, '')}${String(billSeq++).padStart(6, '0')}`;
  const ipWards = wards.filter((w) => !['er', 'daycare'].includes(w.kind));
  const wardWeights = ipWards.map((w) => [w, w.beds]);
  for (let off = -DETAIL_DAYS; off <= 0; off++) {
    const n = Math.round((off === 0 ? 0.6 : 1) * r.normal(128, 10) * (istDow(off) === 0 ? 0.7 : 1));
    for (let i = 0; i < n; i++) {
      const w = r.weighted(wardWeights);
      const dcode = w.dept && DIAGNOSES[w.dept] ? w.dept : w.kind === 'nicu' ? 'NEON' : r.weighted(ipDeptWeights);
      const kind = pickAdmissionKind(dcode);
      const los = Math.max(1, losFor(w.kind) || 2);
      const dischargedAt = istAt(off, r.int(10, 19), r.int(0, 59), now);
      if (dischargedAt > now) continue;
      const admittedAt = new Date(dischargedAt.getTime() - days(los) - minutes(r.int(0, 600)));
      const patientId = kind === 'infant' ? makePatient(new Date(admittedAt.getTime() - hours(r.int(1, 48))), 'infant') : pickPatient(kind);
      const bed = beds.find((b) => b.ward.id === w.id && r.chance(0.2)) || beds.find((b) => b.ward.id === w.id);
      const a = {
        id: admissions.length + 1, ip_no: ipNo(admittedAt), patient_id: patientId, department_id: dept[dcode].id,
        doctor_id: r.pick(doctorsByDept[doctorsByDept[dcode] ? dcode : 'GMED']), bed_id: bed.id, admitted_at: admittedAt,
        discharged_at: dischargedAt, status: 'discharged', payer: ipPayer(), diagnosis: r.pick(DIAGNOSES[dcode]), expected_los: los, ward: w, dcode,
      };
      admissions.push(a);
      ds(off).dis++;
      const amount = Math.round(los * w.rate * r.float(2.3, 3.1) / 100) * 100;
      bills.push([billNo(dischargedAt, 'IPB'), patientId, a.id, 'ip', a.department_id, amount, a.payer === 'cash' ? amount : Math.round(amount * r.float(0.1, 0.3)), a.payer, dischargedAt]);
    }
  }
  for (const a of admissions) {
    const off = dayOffsetOf(a.admitted_at);
    if (off >= -DETAIL_DAYS) ds(off).adm++;
  }
  log(`[seed] beds ${beds.length}, current inpatients ${currentAdmissions.length}, admissions ${admissions.length}`);

  // ---------- OP visits (last 30 days + today so far) + OP, lab and pharmacy bills ----------
  const visits = [];
  const recentEvents = [];
  for (let off = -DETAIL_DAYS; off <= 0; off++) {
    const dow = istDow(off);
    const season = 1 + 0.04 * Math.sin((off / 30) * Math.PI);
    for (const d of opdDepts) {
      const n = Math.max(0, Math.round(d.daily * WEEKDAY_FACTOR[dow] * season * r.float(0.88, 1.12)));
      let token = 0;
      for (let i = 0; i < n; i++) {
        const minuteOfDay = 8 * 60 + Math.floor(Math.min(0.999, Math.abs(r.normal(0.38, 0.22))) * 11 * 60);
        const at = istAt(off, 0, minuteOfDay, now);
        if (at > now) continue;
        token++;
        const kind = d.code === 'PAED' || d.code === 'PSUR' || d.code === 'NEON' ? 'child' : d.code === 'OBGY' || d.code === 'FERT' ? 'woman' : 'adult';
        const isNew = r.chance(0.11);
        const patientId = isNew ? makePatient(new Date(at.getTime() - minutes(10)), kind) : pickPatient(kind);
        const ageMin = (now.getTime() - at.getTime()) / 60000;
        const status = off < 0 || ageMin > 45 ? (r.chance(0.04) ? 'no_show' : 'done') : ageMin > 22 ? 'in_consult' : 'waiting';
        const doctor = r.pick(doctorsByDept[d.code]);
        visits.push([patientId, d.id, doctor, at, token, status, d.fee]);
        if (status !== 'no_show') {
          ds(off).op++;
          ds(off).opWait.push(Math.max(5, Math.round(r.normal(off < -14 ? 34 : 29, 10))));
          if (status === 'done') {
            const payer = r.chance(0.82) ? 'cash' : patients[patientId - 1][9];
            bills.push([billNo(at, 'OPB'), patientId, null, 'op', d.id, d.fee, d.fee, payer, new Date(at.getTime() + minutes(2))]);
            if (r.chance(0.37)) { const amt = r.int(4, 32) * 100; bills.push([billNo(at, 'LAB'), patientId, null, 'lab', dept.LAB.id, amt, amt, payer, new Date(at.getTime() + minutes(r.int(20, 50)))]); }
            if (r.chance(0.46)) { const amt = r.int(3, 28) * 100; bills.push([billNo(at, 'PHB'), patientId, null, 'pharmacy', dept.PHAR.id, amt, amt, payer, new Date(at.getTime() + minutes(r.int(25, 70)))]); }
            if (r.chance(0.08)) { const amt = r.int(15, 90) * 100; bills.push([billNo(at, 'RAD'), patientId, null, 'radiology', dept.RAD.id, amt, amt, payer, new Date(at.getTime() + minutes(r.int(30, 120)))]); }
          }
        }
        if (now.getTime() - at.getTime() < hours(2)) {
          recentEvents.push(['op.checkin', 'OP', `${patients[patientId - 1][3]} checked in — ${d.name}, token ${token}`, 'patient', patientId, patientId, bId[d.building], {}, at]);
        }
      }
    }
  }

  // ---------- ER visits ----------
  const er = [];
  for (let off = -DETAIL_DAYS; off <= 0; off++) {
    const n = Math.round(r.normal(116, 12));
    for (let i = 0; i < n; i++) {
      const at = istAt(off, 0, r.int(0, 1439), now);
      if (at > now) continue;
      const triage = r.weighted([['red', 12], ['yellow', 38], ['green', 50]]);
      const ageMin = (now - at) / 60000;
      const status = ageMin > 240 ? (r.chance(triage === 'red' ? 0.7 : triage === 'yellow' ? 0.35 : 0.08) ? 'admitted' : 'discharged') : ageMin > 15 ? 'treating' : 'waiting';
      const seen = status === 'waiting' ? null : new Date(at.getTime() + minutes(triage === 'red' ? r.int(0, 4) : triage === 'yellow' ? r.int(5, 25) : r.int(10, 55)));
      const complaint = r.pick(ER_COMPLAINTS);
      const pid = complaint === 'Child with high fever' ? pickPatient('child') : complaint === 'Labour pains' ? pickPatient('woman') : pickPatient('adult');
      er.push([pid, triage, complaint, at, seen, status, /accident|Fall|Poison|Snake|Burns/.test(complaint)]);
      ds(off).er++;
      if (now - at < hours(2)) recentEvents.push(['er.arrival', 'Emergency', `ER arrival — ${complaint} (triage ${triage.toUpperCase()})`, 'patient', pid, pid, bId.A, { triage }, at]);
    }
  }

  // ---------- OT rooms and cases ----------
  await bulkInsert(client, 'ot_rooms', ['id', 'name', 'building_id'], OT_ROOMS.map((o, i) => [i + 1, o[0], bId[o[1]]]));
  const otRoomsByB = { A: [], B: [], C: [] };
  OT_ROOMS.forEach((o, i) => otRoomsByB[o[1]].push(i + 1));
  const procDepts = Object.keys(PROCEDURES);
  const ot = [];
  for (let off = -DETAIL_DAYS; off <= 1; off++) {
    const dow = istDow(off);
    const n = dow === 0 ? r.int(9, 14) : dow === 6 ? r.int(40, 50) : r.int(64, 76);
    for (let i = 0; i < n; i++) {
      const dcode = r.pick(procDepts);
      const room = r.pick(otRoomsByB[dept[dcode].building]);
      const sched = istAt(off, r.int(7, 18), r.pick([0, 15, 30, 45]), now);
      const delayed = r.chance(0.075);
      const start = new Date(sched.getTime() + minutes(delayed ? r.int(35, 110) : r.int(0, 15)));
      const end = new Date(start.getTime() + minutes(r.int(45, 300)));
      let status;
      if (end < now) status = 'done';
      else if (start < now) status = 'in_progress';
      else if (delayed && sched < now) status = 'delayed';
      else status = 'scheduled';
      const kind = dcode === 'PSUR' ? 'child' : dcode === 'OBGY' ? 'woman' : 'adult';
      ot.push([room, pickPatient(kind), r.pick(doctorsByDept[dcode]), r.pick(PROCEDURES[dcode]), sched, status === 'scheduled' || status === 'delayed' ? null : start, status === 'done' ? end : null, status]);
      if (status === 'done' && off < 0) { ds(off).surg++; if (delayed) ds(off).delays++; }
    }
  }

  // ---------- Labs and vitals for current inpatients ----------
  const labs = [];
  const vitalsRows = [];
  const val = (code, mode = 'normal') => {
    const t = LAB_TESTS[code];
    let v;
    if (mode === 'normal') v = r.float(t.normal[0], t.normal[1]);
    else if (mode === 'high') v = t.critHigh != null ? t.high + (t.critHigh - t.high) * r.float(0.1, 0.7) : t.high * r.float(1.1, 1.6);
    else if (mode === 'low') v = t.critLow != null ? t.critLow + (t.low - t.critLow) * r.float(0.3, 0.9) : t.low * r.float(0.7, 0.92);
    else if (mode === 'critHigh') v = t.critHigh * r.float(1.02, 1.2);
    else if (mode === 'critLow') v = t.critLow * r.float(0.85, 0.98);
    return round(v, LAB_DP[code]);
  };
  const addLab = (a, code, value, at) => {
    const t = LAB_TESTS[code];
    labs.push([a.patient_id, a.id, code, t.name, value, t.unit, t.low, t.high, labFlag(code, value), at]);
  };
  let criticalBudget = 2; // a few open critical results so the AI has something to show on first load
  let trendBudget = 5;
  let deteriorationBudget = 2; // patients slowly getting worse — the AI should catch them, not drown staff
  for (const a of currentAdmissions) {
    const stayH = Math.max(2, (now - a.admitted_at) / 3600000);
    const draws = Math.min(5, 1 + Math.floor(stayH / 24));
    const cardiac = a.dcode === 'CARD' || a.dcode === 'CTVS';
    const septic = /sepsis|Septic|pneumonia|cholangitis|neutropenia/i.test(a.diagnosis);
    const renal = a.dcode === 'NEPH' || /kidney|CKD/i.test(a.diagnosis);
    const dengue = /Dengue/i.test(a.diagnosis);
    const tropPeak = r.float(250, 900);
    const trend = a.forceTrend === 'CREAT' || (!renal && trendBudget > 0 && draws >= 3 && r.chance(0.08) ? (trendBudget--, true) : false);
    for (let k = 0; k < draws; k++) {
      const at = new Date(a.admitted_at.getTime() + hours(1 + (k * (stayH - 2)) / Math.max(1, draws - 1 || 1)));
      if (at > now) continue;
      addLab(a, 'HB', val('HB', r.chance(0.18) ? 'low' : 'normal'), at);
      addLab(a, 'WBC', val('WBC', septic ? 'high' : r.chance(0.1) ? 'high' : 'normal'), at);
      addLab(a, 'PLT', dengue ? round(r.float(28, 90), 0) : val('PLT'), at);
      const creatBase = renal ? r.float(2.2, 4.5) : r.float(0.75, 1.1);
      addLab(a, 'CREAT', round(trend ? creatBase * (1 + k * 0.42) : creatBase, 2), at);
      addLab(a, 'NA', val('NA', r.chance(0.08) ? 'low' : 'normal'), at);
      addLab(a, 'K', val('K', renal && r.chance(0.3) ? 'high' : 'normal'), at);
      addLab(a, 'GLU', val('GLU', r.chance(0.22) ? 'high' : 'normal'), at);
      if (a.forceTrend === 'TROP') addLab(a, 'TROP', round(r.float(70, 95) * (1 + k * 0.75), 0), at);
      // Treated heart attacks: troponin peaks early and then falls, which the AI should not flag.
      else if (cardiac) addLab(a, 'TROP', round(/NSTEMI|STEMI/.test(a.diagnosis) ? tropPeak * Math.pow(0.7, k) : r.float(4, 30), 0), at);
      if (septic) addLab(a, 'LACT', val('LACT', r.chance(0.4) ? 'high' : 'normal'), at);
      if (a.dcode === 'GAST' || a.dcode === 'HPB') addLab(a, 'INR', val('INR', r.chance(0.35) ? 'high' : 'normal'), at);
    }
    if (criticalBudget > 0 && r.chance(0.02)) {
      criticalBudget--;
      const at = new Date(now.getTime() - minutes(r.int(8, 70)));
      const code = r.pick(renal ? ['K'] : ['K', 'NA', 'HB', 'GLU']);
      const mode = code === 'K' ? 'critHigh' : code === 'GLU' ? 'critHigh' : 'critLow';
      addLab(a, code, val(code, mode), at);
    }
    // Vitals: ICU every 2 h, wards every 6 h, last 24 h of the stay.
    const icu = ['icu', 'nicu', 'picu', 'hdu'].includes(a.ward.kind);
    const step = icu ? 2 : 6;
    const deteriorating = deteriorationBudget > 0 && r.chance(icu ? 0.04 : 0.01) ? (deteriorationBudget--, true) : false;
    const from = Math.max(a.admitted_at.getTime(), now.getTime() - hours(24));
    const readings = [];
    for (let t = now.getTime() - minutes(r.int(5, 50)); t >= from; t -= hours(step)) readings.unshift(t);
    readings.forEach((t, idx) => {
      const drift = deteriorating ? ((idx + 1) / readings.length) * r.float(0.45, 0.6) : 0;
      const infant = a.ward.kind === 'nicu';
      const v = {
        hr: Math.round(infant ? r.normal(140, 8) : r.normal(84, 9) + drift * 38),
        sbp: Math.round(infant ? r.normal(66, 5) : r.normal(124, 12) - drift * 34),
        dbp: Math.round(infant ? r.normal(40, 4) : r.normal(78, 8) - drift * 16),
        spo2: Math.min(100, Math.round(r.normal(97, 1.2) - drift * 6)),
        rr: Math.round(infant ? r.normal(44, 5) : r.normal(17, 2) + drift * 9),
        temp: round(r.normal(36.9, 0.35) + drift * 1.6, 1),
      };
      const score = infant ? 0 : news2(v);
      vitalsRows.push([a.patient_id, a.id, v.hr, v.sbp, v.dbp, v.spo2, v.rr, v.temp, 'A', score, new Date(t)]);
    });
  }

  // ---------- Patients (now that all are created) and bills ----------
  await bulkInsert(client, 'patients', ['id', 'uhid', 'abha', 'name', 'gender', 'dob', 'phone', 'city', 'blood_group', 'payer', 'insurer', 'language', 'synthetic', 'created_at'], patients);
  // Discharged admissions keep a historical bed; only active stays are unique per bed.
  await bulkInsert(client, 'admissions', ['id', 'ip_no', 'patient_id', 'department_id', 'doctor_id', 'bed_id', 'admitted_at', 'discharged_at', 'status', 'payer', 'diagnosis', 'expected_los'],
    admissions.map((a) => [a.id, a.ip_no, a.patient_id, a.department_id, a.doctor_id, a.bed_id, a.admitted_at, a.discharged_at, a.status, a.payer, a.diagnosis, a.expected_los]));
  await bulkInsert(client, 'op_visits', ['patient_id', 'department_id', 'doctor_id', 'visit_at', 'token_no', 'status', 'fee'], visits);
  await bulkInsert(client, 'er_visits', ['patient_id', 'triage', 'complaint', 'arrived_at', 'seen_at', 'status', 'mlc'], er);
  await bulkInsert(client, 'ot_cases', ['ot_room_id', 'patient_id', 'surgeon_id', 'procedure', 'scheduled_at', 'started_at', 'ended_at', 'status'], ot);
  await bulkInsert(client, 'lab_results', ['patient_id', 'admission_id', 'test_code', 'test_name', 'value', 'unit', 'ref_low', 'ref_high', 'flag', 'resulted_at'], labs);
  await bulkInsert(client, 'vitals', ['patient_id', 'admission_id', 'hr', 'sbp', 'dbp', 'spo2', 'rr', 'temp', 'consciousness', 'news2', 'recorded_at'], vitalsRows);
  log(`[seed] op visits ${visits.length}, er ${er.length}, ot ${ot.length}, labs ${labs.length}, vitals ${vitalsRows.length}`);
  await bulkInsert(client, 'bills', ['bill_no', 'patient_id', 'admission_id', 'category', 'department_id', 'amount', 'paid', 'payer', 'created_at'], bills);
  log(`[seed] patients ${patients.length}, bills ${bills.length}`);

  // ---------- 180 days of daily statistics ----------
  // For the detailed days, revenue and per-department figures are totals of the records generated above,
  // so the graphs agree with the bills and visits underneath them (and with how the live system closes a day).
  const recBills = {};
  for (const b of bills) {
    const k = istDateStr(b[8]);
    const t = (recBills[k] ||= { amount: 0, paid: 0, dept: {} });
    t.amount += b[5]; t.paid += b[6];
    if (b[4]) t.dept[b[4]] = (t.dept[b[4]] || 0) + b[5];
  }
  const recVisits = {};
  for (const v of visits) {
    if (v[5] === 'no_show') continue;
    const k = istDateStr(v[3]);
    const t = (recVisits[k] ||= {});
    t[v[1]] = (t[v[1]] || 0) + 1;
  }
  const daily = [];
  const deptDaily = [];
  const opdTotal = opdDepts.reduce((s, d) => s + d.daily, 0);
  // Departments without a clinic (ICU, pharmacy, laboratory, imaging) earn a share of revenue too. Their
  // share in the modelled history is taken from the detailed days, so older months split the same way.
  const recDays = Object.values(recBills);
  const recTotal = recDays.reduce((s, t) => s + t.amount, 0) || 1;
  const otherShare = {};
  for (const t of recDays) for (const [id, v] of Object.entries(t.dept)) if (!opdDepts.some((d) => d.id === Number(id))) otherShare[id] = (otherShare[id] || 0) + v / recTotal;
  const otherTotal = Object.values(otherShare).reduce((s, x) => s + x, 0);
  for (let off = -HISTORY_DAYS; off <= -1; off++) {
    const dow = istDow(off);
    const trend = 1 + (off + HISTORY_DAYS) * 0.0006;
    const monsoon = off > -110 && off < -50 ? 1.07 : 1;
    const c = dayStats[off];
    const op = c && off >= -DETAIL_DAYS ? c.op : Math.round(opdTotal * WEEKDAY_FACTOR[dow] * trend * monsoon * r.float(0.95, 1.05));
    const occ = round(Math.min(97, r.normal(89.5, 2.2) + (monsoon > 1 ? 2.5 : 0)), 1);
    const occBeds = (occ / 100) * 530;
    const modelled = Math.round(occBeds * r.float(50000, 56000) + op * r.float(2450, 2750));
    const dayKey = istDateStr(istAt(off, 12, 0, now));
    const rec = off >= -DETAIL_DAYS ? recBills[dayKey] : null;
    const revenue = rec ? rec.amount : modelled;
    const claims = Math.round(r.normal(96, 9) * (dow === 0 ? 0.4 : 1));
    const rejRate = Math.max(0.04, 0.105 - (off + HISTORY_DAYS) * 0.00012 + r.normal(0, 0.012));
    daily.push([
      istDateStr(istAt(off, 12, 0, now)), op,
      c && off >= -DETAIL_DAYS ? c.er : Math.round(r.normal(112, 10) * monsoon),
      c && off >= -DETAIL_DAYS ? c.adm : Math.round(r.normal(126, 9) * (dow === 0 ? 0.7 : 1)),
      c && off >= -DETAIL_DAYS ? c.dis : Math.round(r.normal(124, 9) * (dow === 0 ? 0.7 : 1)),
      c && off >= -DETAIL_DAYS ? c.surg : (dow === 0 ? r.int(9, 14) : dow === 6 ? r.int(38, 48) : r.int(58, 72)),
      occ, revenue, rec ? (r.float(0, 1), rec.paid) : Math.round(revenue * r.float(0.86, 0.95)), claims, Math.round(claims * rejRate),
      c && c.opWait.length ? Math.round(c.opWait.reduce((s, x) => s + x, 0) / c.opWait.length) : Math.round(r.normal(36 - (off + HISTORY_DAYS) * 0.02, 3)),
      c && off >= -DETAIL_DAYS ? c.delays : r.int(2, 7),
    ]);
    for (const d of opdDepts) {
      const share = d.daily / opdTotal;
      const mOp = Math.round(op * share * r.float(0.9, 1.1));
      const mRev = Math.round(revenue * (1 - otherTotal) * share * r.float(0.8, 1.2));
      deptDaily.push(rec
        ? [dayKey, d.id, recVisits[dayKey]?.[d.id] || 0, rec.dept[d.id] || 0]
        : [dayKey, d.id, mOp, mRev]);
    }
    // On days with real bills, departments without a clinic (ICU, pharmacy, laboratory, imaging) get their
    // own rows too, so the department figures add up to the day's revenue.
    if (rec) { for (const id of Object.keys(rec.dept)) if (!opdDepts.some((d) => d.id === Number(id))) deptDaily.push([dayKey, Number(id), 0, rec.dept[id]]); }
    else for (const [id, sh] of Object.entries(otherShare)) deptDaily.push([dayKey, Number(id), 0, Math.round(revenue * sh)]);
  }
  await bulkInsert(client, 'daily_stats', ['day', 'op_visits', 'er_visits', 'admissions', 'discharges', 'surgeries', 'occupancy_pct', 'revenue', 'collections', 'claims_submitted', 'claims_rejected', 'avg_op_wait_min', 'ot_delays'], daily);
  await bulkInsert(client, 'dept_daily', ['day', 'department_id', 'op_visits', 'revenue'], deptDaily);

  // ---------- Access control: zones and door events (last 7 days) ----------
  await bulkInsert(client, 'access_zones', ['id', 'code', 'name', 'building_id', 'level', 'roles'], ACCESS_ZONES.map((z, i) => [i + 1, z[0], z[1], bId[z[2]], z[3], z[4]]));
  const doorRows = [];
  for (let k = 0; k < 4200; k++) {
    const zi = r.int(0, ACCESS_ZONES.length - 1);
    const z = ACCESS_ZONES[zi];
    const role = r.pick(z[4]);
    const sid = r.pick(staffByRole[role] || staffByRole.nurse);
    const at = new Date(now.getTime() - minutes(r.int(1, 7 * 1440)));
    const denied = r.chance(0.012);
    doorRows.push([zi + 1, denied ? r.pick(staffByRole.support) : sid, denied ? 'denied' : r.chance(0.003) ? 'held_open' : 'granted', denied ? 'Role not permitted in zone' : null, at]);
  }
  await bulkInsert(client, 'door_events', ['zone_id', 'staff_id', 'result', 'reason', 'at'], doorRows);

  // ---------- Historical AI alerts (last 30 days) — what the AI flagged and what staff did ----------
  // Clinical history is tied to real (synthetic) stays, so the "Done" tab can show the patient's full report.
  const staffName = (id) => staff[id - 1][2];
  const pickOf = (role) => staffName(r.pick(staffByRole[role]));
  const past = admissions.filter((a) => a.status === 'discharged');
  const hist = [];
  const rate = { clinical: [6, 14], operations: [8, 16], revenue: [3, 7], security: [2, 5] };
  const outcomes = {
    clinical: ['Treated; repeat test back in safe range', 'Medication changed by treating doctor', 'Reviewed at bedside; plan updated', 'Shifted to critical care for closer monitoring'],
    operations: ['Done by the team on duty', 'Bed cleaned and released', 'Patient seen by the duty doctor', 'Later cases moved to a free theatre'],
    revenue: ['Items added to the bill before closing', 'Enhancement request sent to the insurer', 'Missing documents attached to the claim'],
    security: ['Checked on camera; staff member spoken to', 'Door closed; entry log checked'],
  };
  const dismissReasons = ['Known condition — already being managed', 'Already handled before the alert', 'Not relevant for this patient', 'Value expected after procedure'];
  const sevFor = { 'lab.critical': 'critical', 'lab.trend.creatinine': 'high', 'vitals.news2': 'high', 'ops.bed_turnaround': 'medium', 'ops.er_wait': 'high', 'ops.ot_delay': 'medium', 'rev.unbilled': 'medium', 'rev.claim_risk': 'medium', 'sec.denied_repeat': 'high', 'sec.door': 'high' };
  const precision = { 'lab.critical': 0.94, 'lab.trend.creatinine': 0.85, 'vitals.news2': 0.87, 'ops.bed_turnaround': 0.91, 'ops.er_wait': 0.96, 'ops.ot_delay': 0.89, 'rev.unbilled': 0.86, 'rev.claim_risk': 0.78, 'sec.denied_repeat': 0.91, 'sec.door': 0.9 };
  const clinicalTemplate = (rule, a, at) => {
    const pn = patients[a.patient_id - 1][3];
    const doc = staffName(a.doctor_id);
    if (rule === 'lab.critical') {
      const [name, v, range, why] = r.pick([
        ['potassium', `${round(r.float(6.1, 6.7), 1)} mmol/L`, '3.5–5.1', LAB_PLAIN.K.high],
        ['sodium', `${r.int(117, 124)} mmol/L`, '135–145', LAB_PLAIN.NA.low],
        ['haemoglobin', `${round(r.float(5.6, 6.8), 1)} g/dL`, '12–16', LAB_PLAIN.HB.low],
        ['blood sugar', `${r.int(410, 520)} mg/dL`, '70–140', LAB_PLAIN.GLU.high],
      ]);
      return { title: `Dangerous ${name} result — ${pn}`, explanation: `${name.charAt(0).toUpperCase() + name.slice(1)} was ${v}. The safe range is ${range}. The AI flagged it as soon as the lab released it. Patient was in ${a.ward.name}, admitted for ${a.diagnosis.split(' ').map((w) => (/^[A-Z0-9-]{2,}$/.test(w) ? w : w.toLowerCase())).join(' ')}.`, why, action: `${doc} to review the patient now, start treatment and repeat the test.`, doc };
    }
    if (rule === 'lab.trend.creatinine') {
      const v0 = round(r.float(0.8, 1.1), 2); const v2 = round(v0 * r.float(1.6, 2.1), 2);
      return { title: `Kidneys getting worse — ${pn}`, explanation: `Creatinine (kidney function) rose in three reports: ${v0} → ${round((v0 + v2) / 2, 2)} → ${v2} mg/dL. Patient was in ${a.ward.name}.`, why: 'A rise this fast usually means acute kidney injury. Caught early, it can often be reversed by changing fluids or medicines.', action: `${doc} to review fluids and stop or adjust medicines that harm the kidneys.`, doc };
    }
    const sc = r.int(5, 7);
    return { title: `Patient getting worse — ${pn}`, explanation: `The early warning score (NEWS2) rose to ${sc}. Signs: heart rate ${r.int(112, 128)}, oxygen level ${r.int(91, 94)}%. Patient was in ${a.ward.name}.`, why: sc >= 7 ? 'A score of 7 or more means the patient may become critically ill soon.' : 'A score of 5–6 means the patient is deteriorating and needs a doctor within the hour.', action: sc >= 7 ? 'Critical care team to assess now.' : `${doc} to review within 1 hour.`, doc, sev: sc >= 7 ? 'critical' : 'high' };
  };
  const otherTemplate = (rule) => {
    if (rule === 'ops.bed_turnaround') { const bed = r.pick(beds); const m = r.int(62, 110); return { title: `Bed ${bed.code} not cleaned for ${m} minutes`, explanation: `The patient in bed ${bed.code} (${bed.ward.name}) left ${m} minutes earlier. The bed was still waiting to be cleaned.`, why: 'A bed that is not ready means a new patient waits in Emergency or in a corridor.', action: 'Housekeeping to clean the bed and mark it ready.', role: 'housekeeping', by: pickOf('housekeeping') }; }
    if (rule === 'ops.er_wait') { const m = r.int(11, 19); return { title: `Very sick patient waiting ${m} minutes in Emergency`, explanation: `A patient with ${r.pick(ER_COMPLAINTS).toLowerCase()} was marked RED (most urgent) but had not been seen by a doctor after ${m} minutes.`, why: 'Red patients can die within minutes without treatment.', action: 'Emergency doctor on duty to see the patient now.', role: 'md', by: staffName(r.pick(doctorsByDept.EMER)) }; }
    if (rule === 'ops.ot_delay') { const room = r.pick(OT_ROOMS)[0]; const m = r.int(35, 95); return { title: `${room} running ${m} minutes late`, explanation: `The ${r.pick(PROCEDURES[r.pick(Object.keys(PROCEDURES))]).toLowerCase()} in ${room} started ${m} minutes late.`, why: 'Every later operation in that theatre starts late.', action: 'OT manager to move the next cases to a free theatre or reschedule them.', role: 'coo', by: pickOf('admin_staff') }; }
    if (rule === 'rev.unbilled') { const amt = r.int(18, 160) * 100; return { title: `₹${amt.toLocaleString('en-IN')} of items used but not billed`, explanation: 'At discharge, pharmacy and store issues did not match the final bill.', why: `The hospital would have lost ₹${amt.toLocaleString('en-IN')} if the bill had closed as it was.`, action: 'Billing desk to add these items before the bill is closed.', role: 'cfo', by: pickOf('admin_staff') }; }
    if (rule === 'rev.claim_risk') { const amt = r.int(80, 420) * 1000; return { title: `Insurance might reject ₹${amt.toLocaleString('en-IN')}`, explanation: `The ${r.pick(INSURERS)} claim was missing ${r.pick(['an enhancement approval', 'the ICD-10 diagnosis code', 'supporting investigation reports'])}.`, why: 'Claims with this gap are often rejected or short-paid.', action: 'Insurance desk to fix the claim before submitting.', role: 'cfo', by: pickOf('admin_staff') }; }
    if (rule === 'sec.denied_repeat') { const z = r.pick(ACCESS_ZONES); return { title: `Repeated attempts to enter ${z[1]}`, explanation: `A staff member without permission tried the ${z[1]} door 3 times in 30 minutes.`, why: 'Repeated attempts at a restricted door can mean someone is trying to get in where they should not be.', action: 'Security to check the camera and speak to the person.', role: 'security', by: pickOf('security') }; }
    const z = r.pick(ACCESS_ZONES.filter((x) => x[3] === 'critical'));
    return { title: `${z[1]} door left open`, explanation: `The ${z[1]} door was held open for over 60 seconds.`, why: 'While the door is open, anyone can walk in unrecorded.', action: 'Security on duty to close it and check the camera.', role: 'security', by: pickOf('security') };
  };
  for (let off = -DETAIL_DAYS; off <= -1; off++) {
    for (const [cat, [lo, hi]] of Object.entries(rate)) {
      const n = r.int(lo, hi);
      for (let i = 0; i < n; i++) {
        let rule, t, patientId = null, at, route, routeStaff = null;
        if (cat === 'clinical') {
          const stays = past.filter((a) => dayOffsetOf(a.admitted_at) <= off && dayOffsetOf(a.discharged_at) >= off && a.ward.kind !== 'nicu');
          const a = stays.length ? r.pick(stays) : r.pick(past);
          rule = r.weighted([['lab.critical', 3], ['lab.trend.creatinine', 3], ['vitals.news2', 4]]);
          t = clinicalTemplate(rule, a, null);
          patientId = a.patient_id; routeStaff = a.doctor_id; route = rule === 'vitals.news2' ? 'nurse' : 'doctor';
          const lo2 = Math.max(a.admitted_at.getTime(), istAt(off, 0, 0, now).getTime());
          const hi2 = Math.min(a.discharged_at.getTime(), istAt(off, 23, 59, now).getTime());
          at = new Date(hi2 > lo2 ? r.float(lo2, hi2) : lo2);
          t.by = t.doc;
        } else {
          rule = cat === 'operations' ? r.weighted([['ops.bed_turnaround', 6], ['ops.er_wait', 2], ['ops.ot_delay', 2]])
            : cat === 'revenue' ? r.weighted([['rev.unbilled', 3], ['rev.claim_risk', 2]])
            : r.weighted([['sec.denied_repeat', 3], ['sec.door', 1]]);
          t = otherTemplate(rule);
          route = t.role;
          at = istAt(off, 0, r.int(0, 1439), now);
        }
        const sev = t.sev || sevFor[rule];
        const useful = r.chance(precision[rule]);
        const ackAt = new Date(at.getTime() + minutes(r.int(2, sev === 'critical' ? 8 : 30)));
        const closedAt = new Date(ackAt.getTime() + minutes(r.int(10, 180)));
        hist.push([rule, sev, cat, t.title, t.explanation, t.why, t.action, '[]', patientId, route, routeStaff,
          useful ? 'resolved' : 'dismissed', useful ? r.pick(outcomes[cat]) : r.pick(dismissReasons),
          at, useful ? ackAt : null, useful ? t.by : null, closedAt, t.by, closedAt, t.by]);
      }
    }
  }
  await bulkInsert(client, 'alerts', ['rule', 'severity', 'category', 'title', 'explanation', 'why', 'action', 'evidence', 'patient_id', 'route_role', 'route_staff_id',
    'status', 'outcome_note', 'created_at', 'ack_at', 'ack_by', 'closed_at', 'closed_by', 'acted_at', 'acted_by'], hist);

  // ---------- A few open revenue and security findings, so Finance and Security see work on first sign-in ----------
  const todayDis = admissions.filter((a) => a.status === 'discharged' && a.discharged_at > istMidnight(0, now)).slice(-6);
  const openFindings = [];
  if (todayDis[0]) {
    const a = todayDis[0];
    const pn = patients[a.patient_id - 1][3];
    openFindings.push(['rev.unbilled', 'medium', 'revenue', `₹13,800 of items used but not billed — ${pn}`,
      `${pn} was discharged. Pharmacy and stores issued items that are not on the final bill: Meropenem 1 g ×4 (₹9,600), Central line kit (₹4,200).`,
      'The hospital loses ₹13,800 if the bill is closed as it is. Leaks like this add up to lakhs every month.',
      'Billing desk to add these items before the bill is closed.',
      JSON.stringify([{ label: 'Meropenem 1 g ×4', value: '₹9,600' }, { label: 'Central line kit', value: '₹4,200' }]), a.patient_id, 'cfo', 'coo', `rev.unbilled:${a.id}`]);
  }
  if (todayDis[1]) {
    const a = todayDis[1];
    const pn = patients[a.patient_id - 1][3];
    const ins = r.pick(INSURERS);
    openFindings.push(['rev.claim_risk', 'medium', 'revenue', `Insurance may reject ₹2,86,400 — ${pn}`,
      `The ${ins} claim for ${pn} is ready to submit, but the pre-approval was only ₹2,10,000 and nobody asked the insurer to increase it.`,
      'Claims with this gap were rejected or short-paid 41% of the time in the last 90 days. A rejected claim means weeks of delay or lost money.',
      'Insurance desk to send an enhancement request to the insurer before submitting.',
      JSON.stringify([{ label: 'Missing', value: 'Enhancement approval' }]), a.patient_id, 'cfo', null, `rev.claim:${a.id}`]);
  }
  openFindings.push(['sec.door', 'high', 'security', 'Narcotics Vault door left open',
    'The Narcotics Vault door was held open for over 60 seconds.',
    'The Narcotics Vault is a high-security area. While the door is open, anyone can walk in unrecorded.',
    'Security on duty to go to the door, close it and check who went in on camera.',
    '[]', null, 'security', 'coo', 'sec.door:Narcotics Vault']);
  await bulkInsert(client, 'alerts', ['rule', 'severity', 'category', 'title', 'explanation', 'why', 'action', 'evidence', 'patient_id', 'route_role', 'escalate_role', 'dedupe_key'], openFindings);

  // ---------- Recent events so the live feed is not empty ----------
  for (const a of admissions.filter((x) => x.status === 'discharged' && now - x.discharged_at < hours(2))) {
    recentEvents.push(['ip.discharge', 'Inpatient', `Discharged ${a.ip_no} from ${a.ward.name}`, 'admission', a.id, a.patient_id, bId[a.ward.building], {}, a.discharged_at]);
  }
  for (const l of labs.filter((x) => now - x[9] < hours(2))) {
    recentEvents.push(['lab.result', 'Laboratory', `${l[3]} resulted: ${l[4]} ${l[5]}`.trim(), 'patient', l[0], l[0], bId.A, { flag: l[8] }, l[9]]);
  }
  recentEvents.sort((x, y) => x[8] - y[8]);
  await bulkInsert(client, 'events', ['type', 'module', 'summary', 'entity', 'entity_id', 'patient_id', 'building_id', 'payload', 'created_at'], recentEvents.slice(-600));

  // ---------- Fix sequences after explicit ids ----------
  for (const t of ['buildings', 'departments', 'wards', 'staff', 'patients', 'beds', 'admissions', 'ot_rooms', 'access_zones']) {
    await client.query(`SELECT setval(pg_get_serial_sequence('${t}','id'), (SELECT COALESCE(MAX(id),1) FROM ${t}))`);
  }
  await client.query(`INSERT INTO app_meta(key,value) VALUES ('seeded_at',$1),('ip_seq',$2),('bill_seq',$3)
    ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [now.toISOString(), String(ipSeq), String(billSeq)]);
  log(`[seed] done in ${((Date.now() - t0) / 1000).toFixed(1)}s — staff ${staff.length}`);
}
