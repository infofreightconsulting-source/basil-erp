// Day-to-day records for radiology, stores, people and accounts, created once on start-up (and after a demo
// reset) so every screen opens with a working hospital. Deterministic: the same seed gives the same hospital,
// placed relative to "now". Synthetic people and companies only.
import { one, many, q, pool } from '../db.js';
import { makeRng } from '../lib/rng.js';
import { istDateStr } from '../lib/time.js';
import { RATIO, markAttendance } from './hr.js';
import { TEMPLATES } from './radiology.js';
import { post, postPending, INCOME } from './accounts.js';

const MIN = 60000;

export async function ensureModuleData() {
  await seedHr();
  await seedRadiology();
  await seedStores();
  await seedAccounts();
  await seedCosts();
  await markAttendance();
  await postPending();
}

// ---------- people ----------
const PAY = { doctor: [150000, 360000], nurse: [28000, 46000], technician: [24000, 42000], housekeeping: [14000, 18500], security: [15000, 19500],
  reception: [20000, 32000], pharmacist: [30000, 48000], admin_staff: [26000, 65000], support: [15000, 21000] };
const LEAVE_REASONS = ['Family function in Warangal', 'Child unwell', 'Fever', 'Travelling home for a wedding', 'Personal work', 'Medical appointment', 'Exam at university', 'Festival at home'];

async function seedHr() {
  if (await one('SELECT 1 FROM hr_profiles LIMIT 1')) return;
  const r = makeRng(5150);
  const staff = await many(`SELECT id, role_code, emp_code FROM staff ORDER BY id`);
  const wards = await many(`SELECT w.id, w.kind, count(b.*)::int AS beds FROM wards w JOIN beds b ON b.ward_id=w.id GROUP BY w.id ORDER BY w.id`);
  // Nurses per ward and shift: enough for a 90%-full ward at its ratio, plus a quarter to cover weekly offs and leave.
  const slots = [];
  for (const w of wards) {
    const need = Math.ceil((w.beds * 0.9) / (RATIO[w.kind] || 6));
    for (const shift of ['morning', 'evening', 'night']) {
      const n = Math.ceil(need * (shift === 'night' ? 1.15 : 1.25));
      for (let i = 0; i < n; i++) slots.push([w.id, shift]);
    }
  }
  const nurses = staff.filter((s) => s.role_code === 'nurse' && !s.emp_code.startsWith('DEMO-'));
  const rows = [];
  let k = 0;
  for (const s of staff) {
    let ward = null;
    let shift = 'general';
    if (s.role_code === 'nurse' && !s.emp_code.startsWith('DEMO-')) {
      if (k < slots.length) [ward, shift] = slots[k++];
    } else if (['technician', 'housekeeping', 'security'].includes(s.role_code)) shift = ['morning', 'evening', 'night'][s.id % 3];
    else if (['reception', 'pharmacist'].includes(s.role_code)) shift = ['morning', 'evening'][s.id % 2];
    const [lo, hi] = PAY[s.role_code] || [40000, 120000];
    rows.push([s.id, ward, shift, Math.round(r.int(lo, hi) / 500) * 500, 12 - (s.id % 6), 7 - (s.id % 4), 12 + (s.id % 10)]);
  }
  void nurses;
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    await q(`INSERT INTO hr_profiles (staff_id, ward_id, shift, monthly_pay, cl_left, sl_left, el_left) SELECT * FROM unnest($1::int[], $2::int[], $3::text[], $4::int[], $5::int[], $6::int[], $7::int[])`,
      [0, 1, 2, 3, 4, 5, 6].map((c) => chunk.map((x) => x[c])));
  }
  const today = istDateStr();
  // Approved leave running today: two nurses from each Cardiac Care Unit shift, and a few elsewhere.
  const ccu = await many(`SELECT p.staff_id, p.shift FROM hr_profiles p JOIN wards w ON w.id=p.ward_id WHERE w.name='Cardiac Care Unit' ORDER BY p.staff_id`);
  const onLeave = [];
  for (const shift of ['morning', 'evening', 'night']) onLeave.push(...ccu.filter((x) => x.shift === shift).slice(0, 2).map((x) => x.staff_id));
  const others = await many(`SELECT staff_id FROM hr_profiles WHERE ward_id IS NOT NULL AND staff_id % 97 = 3 LIMIT 10`);
  onLeave.push(...others.map((x) => x.staff_id));
  for (const id of onLeave) {
    const days = r.int(2, 4);
    await q(`INSERT INTO leave_requests (staff_id, kind, from_day, to_day, days, reason, status, created_at, decided_by, decided_at)
             VALUES ($1,$2,$3::date - 1,$3::date - 1 + $4::int - 1,$4,$5,'approved', now() - interval '6 days','Kavitha Reddy', now() - interval '5 days')`,
      [id, r.pick(['casual', 'sick', 'earned']), today, days, r.pick(LEAVE_REASONS)]);
  }
  // Pending requests, several from wards that are already stretched.
  const pend = await many(`SELECT p.staff_id FROM hr_profiles p JOIN staff s ON s.id=p.staff_id WHERE s.role_code IN ('nurse','technician','reception','pharmacist') AND p.staff_id % 53 = 7 ORDER BY p.staff_id LIMIT 9`);
  const ccuPend = ccu.filter((x) => !onLeave.includes(x.staff_id)).slice(0, 2);
  for (const x of [...ccuPend, ...pend]) {
    const start = r.int(1, 9);
    const days = r.int(1, 4);
    await q(`INSERT INTO leave_requests (staff_id, kind, from_day, to_day, days, reason, status, created_at) VALUES ($1,$2,$3::date + $4::int,$3::date + $4::int + $5::int - 1,$5,$6,'pending', now() - ($7::int * interval '1 hour'))`,
      [x.staff_id, r.pick(['casual', 'casual', 'sick', 'earned']), today, start, days, r.pick(LEAVE_REASONS), r.int(1, 40)]);
  }
  // Attendance for the last 30 days.
  await q(`INSERT INTO attendance (staff_id, day, shift, status, in_at)
           SELECT p.staff_id, d::date, p.shift,
                  CASE WHEN (p.staff_id + extract(doy FROM d)::int) % 7 = 0 THEN 'off'
                       WHEN (p.staff_id * 31 + extract(doy FROM d)::int * 17) % 100 < 1 + (p.staff_id * 7) % 9 THEN 'absent'
                       WHEN (p.staff_id * 37 + extract(doy FROM d)::int * 11) % 100 < 2 THEN 'leave'
                       WHEN (p.staff_id * 13 + extract(doy FROM d)::int * 7) % 100 < 1 + (p.staff_id * 11) % 13 THEN 'late' ELSE 'present' END, NULL
             FROM hr_profiles p, generate_series($1::date - 30, $1::date - 1, interval '1 day') d
           ON CONFLICT DO NOTHING`, [today]);
  console.log('[basil] people records ready');
}

// ---------- radiology ----------
async function seedRadiology() {
  if (await one('SELECT 1 FROM imaging_orders LIMIT 1')) return;
  const r = makeRng(7310);
  const cat = await many(`SELECT * FROM imaging_catalogue`);
  const inpatients = await many(`SELECT a.id, a.patient_id, a.doctor_id, p.payer FROM admissions a JOIN patients p ON p.id=a.patient_id WHERE a.status='admitted' ORDER BY a.id LIMIT 400`);
  const outpatients = await many(`SELECT DISTINCT ON (v.patient_id) v.patient_id, v.doctor_id, p.payer FROM op_visits v JOIN patients p ON p.id=v.patient_id
                                   WHERE v.visit_at > now() - interval '12 hours' AND v.source <> 'app' ORDER BY v.patient_id LIMIT 300`);
  const radiologists = ['Dr. Imran Siddiqui', 'Dr. Sowmya Rao', 'Dr. Arvind Kulkarni'];
  const techs = ['Suresh K (radiographer)', 'Madhavi P (radiographer)', 'Ravi Teja (sonographer)'];
  const weight = { 'XR-CHEST': 10, 'XR-ABD': 2, 'XR-KNEE': 3, 'XR-SPINE': 2, 'CT-BRAIN': 4, 'CT-CHEST': 3, 'CT-ABD': 3, CTPA: 1, 'MRI-BRAIN': 2, 'MRI-SPINE': 2, 'MRI-KNEE': 1, 'USG-ABD': 6, 'USG-PELV': 2, 'USG-DOPP': 1, MAMMO: 1 };
  const N = 46;
  for (let i = 0; i < N; i++) {
    const code = r.weighted(Object.entries(weight));
    const c = cat.find((x) => x.code === code);
    const ip = r.chance(0.6);
    const who = ip ? r.pick(inpatients) : r.pick(outpatients);
    if (!who) continue;
    const priority = r.chance(ip ? 0.3 : 0.08) ? 'urgent' : 'routine';
    const ageMin = Math.round(i < 6 ? r.int(4, 30) : r.int(15, 720));
    const tat = priority === 'urgent' ? c.urgent_tat_min : c.tat_min;
    const orderedAt = new Date(Date.now() - ageMin * MIN);
    let status = 'reported';
    if (i < 6) status = 'ordered';
    else if (i < 13) status = 'done';
    else if (ageMin < tat * 0.5 && r.chance(0.4)) status = 'done';
    const performedAt = status === 'ordered' ? null : new Date(orderedAt.getTime() + Math.min(ageMin - 2, r.int(10, 60)) * MIN);
    const reportedAt = status === 'reported' ? new Date(performedAt.getTime() + Math.min(Math.max(1, ageMin - 4 - (performedAt - orderedAt) / MIN), r.int(15, Math.max(20, tat))) * MIN) : null;
    const t = TEMPLATES[code];
    const kind = status !== 'reported' ? null : (t.critical && r.chance(0.06) ? 'critical' : t.abnormal && r.chance(0.28) ? 'abnormal' : 'normal');
    const [findings, impression] = kind ? (t[kind] || t.normal) : [null, null];
    const rooms = { 'X-ray': ['X-ray room 1', 'X-ray room 2'], CT: ['CT scanner 1'], MRI: ['MRI 1.5T'], Ultrasound: ['Ultrasound room 1', 'Ultrasound room 2'], Mammography: ['Mammography room'] }[c.modality];
    const o = await one(
      `INSERT INTO imaging_orders (patient_id, admission_id, code, priority, clinical_note, status, ordered_by, ordering_doctor_id, ordered_at, room, performed_at, performed_by, reported_at, reported_by, findings, impression, critical, price)
       VALUES ($1,$2,$3,$4,$5,$6,0,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,
      [who.patient_id, ip ? who.id : null, code, priority, null, status, who.doctor_id, orderedAt, rooms[i % rooms.length], performedAt, performedAt ? r.pick(techs) : null,
        reportedAt, reportedAt ? r.pick(radiologists) : null, findings, impression, kind === 'critical', c.price]);
    if (!ip) {
      const b = await one(`INSERT INTO bills (bill_no, patient_id, category, department_id, amount, paid, payer, created_at)
        VALUES ($1,$2,'radiology',(SELECT id FROM departments WHERE code='RAD'),$3,$4,$5,$6) RETURNING id`, [`RAD${o.id}`, who.patient_id, c.price, who.payer === 'cash' ? c.price : 0, who.payer, orderedAt]);
      await q(`UPDATE imaging_orders SET bill_id=$2 WHERE id=$1`, [o.id, b.id]);
    }
  }
  // One urgent CT brain waiting for its report, for the radiologist to read in the demo.
  const ward = inpatients[7];
  if (ward) {
    await q(`INSERT INTO imaging_orders (patient_id, admission_id, code, priority, clinical_note, status, ordered_by, ordering_doctor_id, ordered_at, room, performed_at, performed_by, price)
             VALUES ($1,$2,'CT-BRAIN','urgent','Fall in the ward, now drowsy. On enoxaparin.','done',0,$3, now() - interval '24 minutes','CT scanner 1', now() - interval '9 minutes','Suresh K (radiographer)',2800)`,
      [ward.patient_id, ward.id, ward.doctor_id]);
  }
  console.log('[basil] radiology worklist ready');
}

// ---------- stores ----------
async function seedStores() {
  if (await one('SELECT 1 FROM store_movements LIMIT 1')) return;
  const r = makeRng(9420);
  const items = await many(`SELECT * FROM store_items ORDER BY code`);
  const vendors = await many(`SELECT * FROM vendors ORDER BY id`);
  // 14 days of issues, so "used per day" is real.
  for (const it of items) {
    let bal = it.stock;
    for (let d = 14; d >= 1; d--) {
      const used = Math.max(1, Math.round(it.daily_use * r.float(0.75, 1.25)));
      await q(`INSERT INTO store_movements (item_code, change, balance, reason, reference, by_user, at) VALUES ($1,$2,$3,'issued','Daily ward issues',0, now() - ($4::int * interval '1 day'))`, [it.code, -used, bal, d]);
    }
    void bal;
  }
  // Purchase history: received orders (some paid, some due, one overdue, one probable duplicate invoice) and orders awaiting delivery.
  const today = istDateStr();
  let po = 0; let grn = 0;
  const mkPo = async (vendor, ageDays, status, invoice = null, paid = false) => {
    const its = items.filter((i) => i.category === vendor.category).slice(0, 3);
    if (!its.length) return null;
    const lines = its.map((i) => ({ code: i.code, qty: Math.ceil(i.daily_use * r.int(10, 25) / 10) * 10, rate: i.price }));
    const total = lines.reduce((s, l) => s + l.qty * l.rate, 0);
    po++;
    const p = await one(`INSERT INTO purchase_orders (po_no, vendor_id, status, total, created_at, created_by, expected_on) VALUES ($1,$2,$3,$4, now() - ($5::int * interval '1 day'),'Ramesh Goud', $6::date - $5::int + $7::int) RETURNING id`,
      [`PO/${today.slice(2, 4)}/${String(po).padStart(5, '0')}`, vendor.id, status, total, ageDays, today, vendor.lead_days]);
    for (const l of lines) await q(`INSERT INTO po_lines (po_id, item_code, qty, rate) VALUES ($1,$2,$3,$4)`, [p.id, l.code, l.qty, l.rate]);
    if (status === 'received') {
      grn++;
      const recvAge = ageDays - vendor.lead_days;
      const g = await one(`INSERT INTO grns (grn_no, po_id, vendor_id, vendor_invoice, amount, received_at, received_by, due_on, paid)
        VALUES ($1,$2,$3,$4,$5, now() - ($6::int * interval '1 day'),'Ramesh Goud', $7::date - $6::int + $8::int, $9) RETURNING id`,
        [`GRN/${today.slice(2, 4)}/${String(grn).padStart(5, '0')}`, p.id, vendor.id, invoice || `${vendor.name.split(' ')[0].toUpperCase().slice(0, 4)}/${r.int(1000, 9999)}`, total, recvAge, today, vendor.payment_days, paid ? total : 0]);
      if (paid) await q(`INSERT INTO vendor_payments (vendor_id, grn_id, amount, mode, reference, paid_at, paid_by) VALUES ($1,$2,$3,'neft',$4, now() - ($5::int * interval '1 day'),'Prasad Murthy')`,
        [vendor.id, g.id, total, `UTR${r.int(100000000, 999999999)}`, Math.max(0, recvAge - vendor.payment_days + 2)]);
    }
    return p;
  };
  for (const [i, v] of vendors.entries()) {
    await mkPo(v, 70 + i * 3, 'received', null, true);
    await mkPo(v, 40 + i, 'received', null, i % 3 === 0);
    if (i < 5) await mkPo(v, 18 + i, 'received');
  }
  // Overdue: Sri Sai Medical Agencies, received 60 days ago on 45-day terms.
  await mkPo(vendors[1], 63, 'received');
  // A second invoice from Golconda with the same number as an earlier one.
  const g0 = await one(`SELECT g.vendor_invoice FROM grns g JOIN vendors v ON v.id=g.vendor_id WHERE v.name LIKE 'Golconda%' ORDER BY g.id DESC LIMIT 1`);
  await mkPo(vendors[2], 6, 'received', g0?.vendor_invoice);
  for (const v of vendors.slice(3, 5)) await mkPo(v, 1, 'sent');
  // Ward requests waiting at the store.
  const wards = await many(`SELECT id, name FROM wards ORDER BY id`);
  const nurses = ['Sr. Lavanya', 'Sr. Bhavani', 'Br. Naveen', 'Sr. Josephine', 'Sr. Ayesha', 'Sr. Revathi'];
  for (let i = 0; i < 9; i++) {
    const w = wards[(i * 5) % wards.length];
    const ind = await one(`INSERT INTO indents (ward_id, requested_by, status, created_at) VALUES ($1,$2,'requested', now() - ($3::int * interval '1 minute')) RETURNING id`, [w.id, `${r.pick(nurses)}, ${w.name}`, r.int(5, 180)]);
    const picks = [...new Set([0, 1, 2, 3].map(() => r.pick(items).code))].slice(0, r.int(2, 4));
    for (const code of picks) {
      const it = items.find((x) => x.code === code);
      await q(`INSERT INTO indent_lines (indent_id, item_code, qty) VALUES ($1,$2,$3)`, [ind.id, code, Math.max(2, Math.round(it.daily_use / r.int(4, 10)))]);
    }
  }
  console.log('[basil] stores records ready');
}

// ---------- accounts ----------
async function seedAccounts() {
  if (await one('SELECT 1 FROM journals LIMIT 1')) return;
  const first = await one(`SELECT min(created_at) AS at, max(id)::bigint AS max_bill FROM bills`);
  const openAt = new Date(new Date(first.at).getTime() - 86400000);
  const stores = Number((await one(`SELECT COALESCE(sum(initial_stock * price),0)::bigint AS v FROM store_items`)).v);
  const pharmacy = Number((await one(`SELECT COALESCE(sum(stock * price),0)::bigint AS v FROM drugs`)).v);
  const bank = 184000000;
  await post({ at: openAt, kind: 'opening', reference: 'Opening', narration: 'Opening balances brought forward', sourceId: 'opening',
    lines: [{ account: '1000', debit: bank }, { account: '1200', debit: stores }, { account: '1210', debit: pharmacy }, { account: '3000', credit: bank + stores + pharmacy }] });
  // Bills before today's live posting, summarised one journal per day (the detailed bills stay in billing).
  const days = await many(
    `SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS day, category, payer <> 'cash' AS insured, sum(amount)::bigint AS amount, sum(paid)::bigint AS paid
       FROM bills WHERE id <= $1 GROUP BY 1, 2, 3 ORDER BY 1`, [first.max_bill]);
  const byDay = new Map();
  for (const d of days) {
    const k = istDateStr(new Date(d.day.getTime() + 12 * 3600000));
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(d);
  }
  for (const [day, rows] of byDay) {
    const lines = [];
    const income = {};
    for (const x of rows) {
      const acc = INCOME[x.category] || '4050';
      income[acc] = (income[acc] || 0) + Number(x.amount);
      lines.push({ account: '1000', debit: Number(x.paid) }, { account: x.insured ? '1110' : '1100', debit: Number(x.amount) - Number(x.paid) });
    }
    for (const [acc, v] of Object.entries(income)) lines.push({ account: acc, credit: v });
    const merged = Object.values(lines.reduce((m, l) => {
      const key = `${l.account}:${l.debit ? 'd' : 'c'}`;
      m[key] = m[key] || { account: l.account, debit: 0, credit: 0 };
      m[key].debit += l.debit || 0; m[key].credit += l.credit || 0;
      return m;
    }, {}));
    await post({ at: new Date(Math.min(Date.now() - 60000, new Date(`${day}T23:30:00+05:30`).getTime())), kind: 'daily', reference: `Day book ${day}`, narration: `Billing summary for ${day} (collections banked the same day)`, sourceId: `day:${day}`, lines: merged });
  }
  await q(`INSERT INTO app_meta (key, value) VALUES ('acc_bill_wm',$1),('acc_pay_wm',$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`,
    [String(first.max_bill), String((await one(`SELECT COALESCE(max(id),0)::bigint AS m FROM payments`)).m)]);
  // Running costs: last month's salaries (paid on the 1st), utilities and maintenance, and history of stores consumed.
  const salary = Number((await one(`SELECT COALESCE(sum(monthly_pay),0)::bigint AS v FROM hr_profiles`)).v);
  const monthStart = new Date(`${istDateStr().slice(0, 7)}-01T10:00:00+05:30`);
  const prevLabel = new Date(monthStart.getTime() - 86400000).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
  await post({ at: monthStart, kind: 'salary', reference: `Payroll ${prevLabel}`, narration: `Salaries for ${prevLabel}, paid by bank transfer`, sourceId: 'salary:prev',
    lines: [{ account: '5000', debit: salary }, { account: '1000', credit: salary }] });
  for (const [k, acc, amt, label] of [['util', '5020', 4180000, 'Electricity and water'], ['rm', '5030', 960000, 'Biomedical equipment maintenance (AMC)']]) {
    await post({ at: new Date(monthStart.getTime() + 4 * 86400000), kind: 'expense', reference: label, narration: `${label}, ${prevLabel}`, sourceId: `exp:${k}`, lines: [{ account: acc, debit: amt }, { account: '1000', credit: amt }] });
  }
  const used = Number((await one(`SELECT COALESCE(sum(-m.change * s.price),0)::bigint AS v FROM store_movements m JOIN store_items s ON s.code=m.item_code WHERE m.reason='issued' AND m.reference='Daily ward issues'`)).v);
  await post({ at: new Date(Date.now() - 86400000), kind: 'issue', reference: 'Ward issues', narration: 'Supplies issued to wards, last 14 days', sourceId: 'issue:history',
    lines: [{ account: '5010', debit: used }, { account: '1200', credit: used }] });
  console.log('[basil] accounts ready');
}

export { pool };

// ---------- monthly running costs (six months) ----------
const COSTS = [
  ['Medicines and drugs purchased', 320000000, 'From pharmacy distributors'],
  ['Consultant professional fees', 196000000, 'Visiting and fee-share consultants'],
  ['Implants and surgical consumables', 108000000, 'Stents, orthopaedic implants, OT consumables'],
  ['Laboratory reagents', 21500000, 'Chemistry, haematology, microbiology'],
  ['Electricity', 11800000, 'About 1.45 million units at ₹8.1'],
  ['Patient food and kitchen', 6300000, 'Diet for inpatients, three meals and two snacks a day'],
  ['Housekeeping contract', 4200000, 'Cleaning and patient transport staff'],
  ['Medical gases', 3800000, 'Oxygen top-up, nitrous oxide, medical air'],
  ['IT, software and connectivity', 2800000, 'Licences, internet, data centre'],
  ['Security contract', 2400000, 'Guards across four buildings'],
  ['Repairs and civil maintenance', 1800000, 'Buildings, lifts, plumbing'],
  ['Laundry and linen', 1600000, 'Outsourced laundry'],
  ['Staff canteen subsidy', 1400000, 'Subsidised meals for staff on duty'],
  ['Insurance premiums', 1200000, 'Property, liability and equipment'],
  ['Diesel for generators', 900000, 'Back-up power'],
  ['Biomedical waste disposal', 700000, 'Authorised common treatment facility'],
  ['Water', 600000, 'Municipal supply and tankers'],
];
async function seedCosts() {
  if (await one('SELECT 1 FROM hospital_costs LIMIT 1')) return;
  const r = makeRng(6602);
  const now = new Date();
  const ist = istDateStr(now);
  const y = Number(ist.slice(0, 4)); const m = Number(ist.slice(5, 7));
  const day = Number(ist.slice(8, 10));
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  for (let k = 5; k >= 0; k--) {
    const d = new Date(Date.UTC(y, m - 1 - k, 1));
    const month = d.toISOString().slice(0, 10);
    const part = k === 0 ? day / daysIn : 1;
    const season = 1 + (k === 0 ? 0 : -0.012 * k); // costs creep up month by month
    for (const [cat, base, detail] of COSTS) {
      const amt = Math.round((base * season * r.float(0.95, 1.05) * part) / 1000) * 1000;
      await q(`INSERT INTO hospital_costs (month, category, amount, detail) VALUES ($1,$2,$3,$4)`, [month, cat, amt, k === 0 ? `${detail} (to date)` : detail]);
    }
  }
  console.log('[basil] running costs ready');
}
