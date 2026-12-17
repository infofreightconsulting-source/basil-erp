// Finance for the CFO: income as it happens, what each patient brings in, bills pending and settled, revenue
// analytics, the full cost of running the hospital, and the pay review (increments and bonuses by performance
// and experience). Income and pay are counted from records; running costs that no module produces
// (electricity, food, contracts) come from the monthly cost ledger.
import { Router } from 'express';
import { one, many, pool } from '../db.js';
import { requireModule, requireAnyModule, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { emitEvent } from '../events.js';
import { istDateStr } from '../lib/time.js';

const TODAY = `(date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;
const MONTH = `(date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;
const STREAM = { op: 'Outpatient', ip: 'Inpatient', lab: 'Laboratory', radiology: 'Radiology', pharmacy: 'Pharmacy', er: 'Emergency', procedure: 'Procedures' };
const PAYER = { cash: 'Self-pay', insurance: 'Insurance', scheme: 'Government scheme', corporate: 'Corporate' };

export const router = Router();
const finance = requireModule('finance');
const fail = (res, code, error) => { res.status(code).json({ error }); return null; };

// ---------- live income ----------
router.get('/live', finance, wrap(async (req, res) => {
  const [today, streams, hours, latest, mtd] = await Promise.all([
    one(`SELECT COALESCE(sum(amount),0)::bigint AS billed, COALESCE(sum(paid),0)::bigint AS collected, count(*)::int AS bills,
                COALESCE(sum(amount) FILTER (WHERE created_at > now() - interval '1 hour'),0)::bigint AS last_hour
           FROM bills WHERE created_at >= ${TODAY}`),
    many(`SELECT category, COALESCE(sum(amount),0)::bigint AS value, count(*)::int AS n FROM bills WHERE created_at >= ${TODAY} GROUP BY category ORDER BY 2 DESC`),
    many(`SELECT h, COALESCE((SELECT sum(amount) FROM bills WHERE created_at >= ${TODAY} AND created_at < ${TODAY} + (h + 1) * interval '1 hour'),0)::bigint AS today,
                 COALESCE((SELECT sum(amount) FROM bills WHERE created_at >= ${TODAY} - interval '1 day' AND created_at < ${TODAY} - interval '1 day' + (h + 1) * interval '1 hour'),0)::bigint AS yesterday
            FROM generate_series(0, 23) h`),
    many(`SELECT b.id, b.bill_no, b.category, b.amount, b.paid, b.payer, b.created_at, p.name, p.id AS patient_id
            FROM bills b JOIN patients p ON p.id=b.patient_id ORDER BY b.id DESC LIMIT 12`),
    one(`SELECT COALESCE(sum(amount) FILTER (WHERE created_at >= ${MONTH}),0)::bigint AS this_month,
                COALESCE(sum(amount) FILTER (WHERE created_at >= ${MONTH} - interval '1 month' AND created_at < now() - interval '1 month'),0)::bigint AS last_month_same_day,
                (SELECT min(created_at) FROM bills) <= ${MONTH} - interval '1 month' AS comparable
           FROM bills WHERE created_at >= ${MONTH} - interval '1 month'`),
  ]);
  const nowH = Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }));
  res.json({
    today, mtd,
    streams: streams.map((s) => ({ label: STREAM[s.category] || s.category, value: Number(s.value), n: s.n })),
    hours: hours.map((x) => ({ hour: `${String(x.h).padStart(2, '0')}:00`, today: x.h <= nowH ? Number(x.today) : null, yesterday: Number(x.yesterday) })),
    latest: latest.map((b) => ({ ...b, stream: STREAM[b.category] || b.category, payerLabel: PAYER[b.payer] || b.payer })),
  });
}));

// ---------- patient-wise contribution ----------
router.get('/patients', finance, wrap(async (req, res) => {
  const days = [30, 90, 180].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const page = Math.max(1, Number(req.query.page) || 1);
  const params = [days];
  const conds = [`b.created_at > now() - ($1::int * interval '1 day')`];
  if (req.query.payer) { params.push(req.query.payer); conds.push(`b.payer=$${params.length}`); }
  const term = String(req.query.q || '').trim();
  if (term) { params.push(`%${term.toLowerCase()}%`); conds.push(`(lower(p.name) LIKE $${params.length} OR lower(p.uhid) LIKE $${params.length})`); }
  const base = `FROM bills b JOIN patients p ON p.id=b.patient_id WHERE ${conds.join(' AND ')} GROUP BY p.id`;
  const [rows, totals, share] = await Promise.all([
    many(`SELECT p.id, p.name, p.uhid, p.payer, p.insurer, sum(b.amount)::bigint AS billed, sum(b.paid)::bigint AS paid, count(*)::int AS bills,
                 count(DISTINCT b.admission_id)::int AS stays, max(b.created_at) AS last_bill,
                 string_agg(DISTINCT b.category, ',') AS streams
            ${base} ORDER BY sum(b.amount) DESC LIMIT 20 OFFSET ${(page - 1) * 20}`, params),
    one(`SELECT count(*)::int AS patients, COALESCE(sum(billed),0)::bigint AS billed, COALESCE(sum(billed - paid),0)::bigint AS pending
           FROM (SELECT sum(b.amount) AS billed, sum(b.paid) AS paid ${base}) x`, params),
    one(`WITH t AS (SELECT sum(b.amount) AS v ${base}), r AS (SELECT v, ntile(10) OVER (ORDER BY v DESC) AS decile FROM t)
         SELECT COALESCE(sum(v) FILTER (WHERE decile=1),0)::bigint AS top10, COALESCE(sum(v),0)::bigint AS total FROM r`, params),
  ]);
  res.json({ rows: rows.map((r) => ({ ...r, payerLabel: r.insurer || PAYER[r.payer] || r.payer, streams: (r.streams || '').split(',').map((s) => STREAM[s] || s) })),
    total: totals.patients, totals, topShare: share.total ? Math.round((Number(share.top10) / Number(share.total)) * 100) : 0, page, size: 20, days });
}));

// ---------- bills: pending and finished ----------
router.get('/bills', finance, wrap(async (req, res) => {
  const state = req.query.state === 'finished' ? 'finished' : 'pending';
  const page = Math.max(1, Number(req.query.page) || 1);
  const params = [];
  const conds = [state === 'pending' ? 'b.paid < b.amount' : 'b.paid >= b.amount'];
  if (req.query.category) { params.push(req.query.category); conds.push(`b.category=$${params.length}`); }
  if (req.query.payer) { params.push(req.query.payer); conds.push(`b.payer=$${params.length}`); }
  if (req.query.age === 'over30') conds.push(`b.created_at < now() - interval '30 days'`);
  if (req.query.age === 'week') conds.push(`b.created_at > now() - interval '7 days'`);
  const term = String(req.query.q || '').trim();
  if (term) { params.push(`%${term.toLowerCase()}%`); conds.push(`(lower(p.name) LIKE $${params.length} OR lower(p.uhid) LIKE $${params.length} OR lower(b.bill_no) LIKE $${params.length})`); }
  const where = `FROM bills b JOIN patients p ON p.id=b.patient_id LEFT JOIN departments d ON d.id=b.department_id WHERE ${conds.join(' AND ')}`;
  const [rows, totals, both] = await Promise.all([
    many(`SELECT b.id, b.bill_no, b.category, b.amount, b.paid, b.payer, b.created_at, p.id AS patient_id, p.name, p.uhid, p.insurer, d.name AS department,
                 (now()::date - b.created_at::date) AS age_days
            ${where} ORDER BY ${state === 'pending' ? '(b.amount - b.paid) DESC' : 'b.created_at DESC'} LIMIT 25 OFFSET ${(page - 1) * 25}`, params),
    one(`SELECT count(*)::int AS n, COALESCE(sum(b.amount),0)::bigint AS billed, COALESCE(sum(b.amount - b.paid),0)::bigint AS due ${where}`, params),
    one(`SELECT count(*) FILTER (WHERE paid < amount)::int AS pending, count(*) FILTER (WHERE paid >= amount)::int AS finished,
                COALESCE(sum(amount - paid) FILTER (WHERE paid < amount),0)::bigint AS pending_value FROM bills`),
  ]);
  res.json({ rows: rows.map((r) => ({ ...r, stream: STREAM[r.category] || r.category, payerLabel: r.insurer || PAYER[r.payer] || r.payer })), total: totals.n, totals, both, page, size: 25, state });
}));

// ---------- revenue analytics ----------
router.get('/analytics', finance, wrap(async (req, res) => {
  const [daily, depts, payers, months, unit] = await Promise.all([
    many(`SELECT to_char(d, 'DD Mon') AS day,
                 COALESCE(sum(b.amount) FILTER (WHERE b.category='ip'),0)::bigint AS ip,
                 COALESCE(sum(b.amount) FILTER (WHERE b.category='op'),0)::bigint AS op,
                 COALESCE(sum(b.amount) FILTER (WHERE b.category IN ('lab','radiology')),0)::bigint AS diagnostics,
                 COALESCE(sum(b.amount) FILTER (WHERE b.category='pharmacy'),0)::bigint AS pharmacy
            FROM generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date - 29, (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day') d
            LEFT JOIN bills b ON (b.created_at AT TIME ZONE 'Asia/Kolkata')::date = d::date
           GROUP BY d ORDER BY d`),
    many(`SELECT d.name AS label, sum(b.amount)::bigint AS value FROM bills b JOIN departments d ON d.id=b.department_id
           WHERE b.created_at > now() - interval '30 days' GROUP BY d.name ORDER BY 2 DESC LIMIT 10`),
    many(`SELECT payer, sum(amount)::bigint AS value, sum(paid)::bigint AS paid FROM bills WHERE created_at > now() - interval '30 days' GROUP BY payer ORDER BY 2 DESC`),
    many(`SELECT to_char(date_trunc('month', created_at AT TIME ZONE 'Asia/Kolkata'), 'Mon YYYY') AS label, sum(amount)::bigint AS value
            FROM bills GROUP BY date_trunc('month', created_at AT TIME ZONE 'Asia/Kolkata') ORDER BY date_trunc('month', created_at AT TIME ZONE 'Asia/Kolkata')`),
    one(`SELECT (SELECT avg(amount) FROM bills WHERE category='op' AND created_at > now() - interval '30 days')::int AS per_op,
                (SELECT avg(amount) FROM bills WHERE category='ip' AND created_at > now() - interval '30 days')::int AS per_ip,
                (SELECT avg(extract(epoch FROM discharged_at - admitted_at)/86400) FROM admissions WHERE discharged_at > now() - interval '30 days')::numeric(4,1) AS alos,
                (SELECT 100.0 * sum(paid) / NULLIF(sum(amount),0) FROM bills WHERE created_at > now() - interval '30 days')::numeric(4,1) AS collection`),
  ]);
  res.json({
    daily: daily.map((r) => ({ day: r.day, ip: Number(r.ip), op: Number(r.op), diagnostics: Number(r.diagnostics), pharmacy: Number(r.pharmacy) })),
    depts: depts.map((r) => ({ label: r.label, value: Number(r.value) })),
    payers: payers.map((r) => ({ label: PAYER[r.payer] || r.payer, value: Number(r.value), collected: Math.round((Number(r.paid) / Number(r.value)) * 100) })),
    months: months.map((r) => ({ label: r.label, value: Number(r.value) })),
    unit: { perOp: unit.per_op, perIp: unit.per_ip, alos: Number(unit.alos), collection: Number(unit.collection) },
  });
}));

// ---------- hospital costs ----------
const WEIGHT = { icu: 3, nicu: 3, picu: 3, hdu: 2, er: 1.6, private: 1.3, general: 1, daycare: 0.8 };

async function costsFor(monthStart) {
  const m = await one(`SELECT $1::date AS start, ($1::date + interval '1 month')::date AS next,
                              LEAST(1.0, extract(epoch FROM (now() - ($1::date AT TIME ZONE 'Asia/Kolkata'))) / extract(epoch FROM (($1::date + interval '1 month') - $1::date)))::float AS part,
                              to_char($1::date, 'FMMonth YYYY') AS label`, [monthStart]);
  const part = Math.max(0.03, Number(m.part));
  const [ledger, salary, equip, stores, purchases, revenue, beds, opVisits] = await Promise.all([
    many(`SELECT category, amount, detail FROM hospital_costs WHERE month=$1 ORDER BY amount DESC`, [m.start]),
    one(`SELECT COALESCE(sum(monthly_pay),0)::bigint AS v, count(*)::int AS n FROM hr_profiles p JOIN staff s ON s.id=p.staff_id AND s.active`),
    many(`SELECT *, (cost * units / life_years / 12)::bigint AS dep_month, (amc_per_year * units / 12)::bigint AS amc_month,
                 date_part('year', age(now(), purchased_on))::int AS age_years FROM equipment_assets ORDER BY cost * units DESC`),
    one(`SELECT COALESCE(sum(l.debit),0)::bigint AS v FROM journal_lines l JOIN journals j ON j.id=l.journal_id WHERE l.account_code='5010' AND j.at >= ($1::date AT TIME ZONE 'Asia/Kolkata') AND j.at < ($2::date AT TIME ZONE 'Asia/Kolkata')`, [m.start, m.next]),
    one(`SELECT COALESCE(sum(amount),0)::bigint AS v, count(*)::int AS n FROM grns WHERE received_at >= ($1::date AT TIME ZONE 'Asia/Kolkata') AND received_at < ($2::date AT TIME ZONE 'Asia/Kolkata')`, [m.start, m.next]),
    one(`SELECT COALESCE(sum(amount),0)::bigint AS v FROM bills WHERE created_at >= ($1::date AT TIME ZONE 'Asia/Kolkata') AND created_at < ($2::date AT TIME ZONE 'Asia/Kolkata')`, [m.start, m.next]),
    many(`SELECT w.kind, count(*)::int AS beds, count(*) FILTER (WHERE b.status='occupied')::int AS occupied, round(avg(w.bed_rate))::int AS tariff
            FROM beds b JOIN wards w ON w.id=b.ward_id GROUP BY w.kind`),
    one(`SELECT count(*)::int AS n FROM op_visits WHERE status='done' AND visit_at >= ($1::date AT TIME ZONE 'Asia/Kolkata') AND visit_at < ($2::date AT TIME ZONE 'Asia/Kolkata')`, [m.start, m.next]),
  ]);
  const dep = equip.reduce((s, e) => s + Number(e.dep_month), 0);
  const amc = equip.reduce((s, e) => s + Number(e.amc_month), 0);
  const lines = [
    { category: 'Salaries and wages', amount: Math.round(Number(salary.v) * part), detail: `${salary.n.toLocaleString('en-IN')} staff, from People`, source: 'People' },
    ...ledger.map((l) => ({ category: l.category, amount: Number(l.amount), detail: l.detail, source: 'Cost ledger' })),
    { category: 'Ward supplies consumed', amount: Number(stores.v), detail: 'Issued from the store to wards', source: 'Stores' },
    { category: 'Equipment depreciation', amount: Math.round(dep * part), detail: `${equip.length} kinds of major equipment, straight line`, source: 'Equipment register' },
    { category: 'Equipment maintenance contracts', amount: Math.round(amc * part), detail: 'Annual maintenance contracts, by month', source: 'Equipment register' },
  ].sort((a, b) => b.amount - a.amount);
  const total = lines.reduce((s, l) => s + l.amount, 0);
  // Cost of a bed-day, ward type by type: costs shared by occupied bed-days, weighted for the care each bed needs.
  const days = Math.max(1, Math.round(part * 30.4));
  const wsum = beds.reduce((s, b) => s + b.occupied * (WEIGHT[b.kind] || 1), 0);
  const ipShare = 0.78; // share of running cost carried by wards (the rest: outpatients, diagnostics, administration)
  const bedCost = beds.map((b) => ({
    kind: b.kind, beds: b.beds, occupied: b.occupied, tariff: b.tariff,
    perDay: wsum ? Math.round((total * ipShare * (WEIGHT[b.kind] || 1)) / (wsum * days)) : 0,
  })).sort((a, b) => b.perDay - a.perDay);
  const occupiedDays = beds.reduce((s, b) => s + b.occupied, 0) * days;
  return {
    month: m.label, part, total, lines, revenue: Number(revenue.v), purchases: { value: Number(purchases.v), n: purchases.n },
    perBedDay: occupiedDays ? Math.round((total * ipShare) / occupiedDays) : 0,
    perOpVisit: opVisits.n ? Math.round((total * 0.12) / opVisits.n) : 0,
    bedCost, equipment: equip.map((e) => ({ code: e.code, name: e.name, department: e.department, units: e.units, cost: Number(e.cost) * e.units, ageYears: e.age_years, lifeYears: e.life_years, depMonth: Number(e.dep_month), amcMonth: Number(e.amc_month) })),
    shares: { ipShare, opShare: 0.12 },
  };
}

router.get('/costs', finance, wrap(async (req, res) => {
  const months = await many(`SELECT DISTINCT month::text AS month, to_char(month, 'FMMonth YYYY') AS label FROM hospital_costs ORDER BY 1 DESC LIMIT 6`);
  const pick = months.find((x) => x.month === req.query.month)?.month || months[0]?.month || `${istDateStr().slice(0, 7)}-01`;
  const c = await costsFor(pick);
  const trend = [];
  for (const mm of [...months].reverse()) {
    const x = await costsFor(mm.month);
    trend.push({ label: mm.label.split(' ')[0].slice(0, 3), cost: x.total, revenue: x.revenue });
  }
  const from = await one(`SELECT to_char(min(created_at) AT TIME ZONE 'Asia/Kolkata', 'DD Mon YYYY') AS d, min(created_at) AS at FROM bills`);
  const partialRevenue = from?.at && new Date(from.at) > new Date(`${pick}T00:00:00+05:30`);
  res.json({ ...c, months, selected: pick, trend, billingFrom: from?.d, partialRevenue });
}));

// ---------- pay review: increments and bonuses ----------
// Performance score, 0–100, from records only: attendance 60, punctuality 20, workload 20.
// Workload: for doctors, outpatients seen against their department's median; for others, shifts worked against rostered.
export const BANDS = [[85, 'Outstanding'], [70, 'Good'], [55, 'Meets expectations'], [0, 'Needs improvement']];
const EXP = [[10, '10+ years'], [5, '5–10 years'], [2, '2–5 years'], [0, 'Under 2 years']];
export const MATRIX = { // increment % by band and experience
  Outstanding: { '10+ years': 9, '5–10 years': 10, '2–5 years': 11, 'Under 2 years': 12 },
  Good: { '10+ years': 6, '5–10 years': 7, '2–5 years': 8, 'Under 2 years': 9 },
  'Meets expectations': { '10+ years': 4, '5–10 years': 5, '2–5 years': 5, 'Under 2 years': 6 },
  'Needs improvement': { '10+ years': 0, '5–10 years': 0, '2–5 years': 0, 'Under 2 years': 0 },
};
export const BONUS = { Outstanding: 1, Good: 0.5, 'Meets expectations': 0.25, 'Needs improvement': 0 }; // months of pay
const pay = requireAnyModule(['pay']);

const REVIEW = `
  WITH att AS (
    SELECT staff_id, count(*) FILTER (WHERE status IN ('present','late'))::float AS worked, count(*) FILTER (WHERE status <> 'off')::float AS due,
           count(*) FILTER (WHERE status='late')::float AS late
      FROM attendance WHERE day > (now() AT TIME ZONE 'Asia/Kolkata')::date - 30 GROUP BY staff_id),
  op AS (SELECT doctor_id, count(*)::float AS seen FROM op_visits WHERE status='done' AND visit_at > now() - interval '30 days' GROUP BY doctor_id),
  med AS (SELECT s.department_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY COALESCE(op.seen,0)) AS m
            FROM staff s LEFT JOIN op ON op.doctor_id=s.id WHERE s.role_code='doctor' GROUP BY s.department_id),
  last AS (SELECT DISTINCT ON (staff_id) staff_id, kind, percent, amount, approved_at FROM salary_changes ORDER BY staff_id, approved_at DESC)
  SELECT s.id, s.emp_code, s.name, s.designation, s.role_code, d.name AS department, s.department_id, s.joined_on::text AS joined_on,
         COALESCE(date_part('year', age(now(), s.joined_on)), 0)::int AS years, p.monthly_pay,
         COALESCE(att.worked / NULLIF(att.due,0), 1) AS att_rate, COALESCE(att.late / NULLIF(att.worked,0), 0) AS late_rate,
         COALESCE(op.seen,0) / GREATEST(med.m, 1) AS workload_ratio,
         COALESCE(op.seen, 0)::int AS seen, (SELECT count(*) FROM salary_changes c WHERE c.staff_id=s.id AND c.cycle=$1)::int AS done_this_cycle,
         last.kind AS last_kind, last.percent AS last_percent, last.amount AS last_amount, last.approved_at AS last_at
    FROM staff s JOIN hr_profiles p ON p.staff_id=s.id LEFT JOIN departments d ON d.id=s.department_id
    LEFT JOIN att ON att.staff_id=s.id LEFT JOIN op ON op.doctor_id=s.id LEFT JOIN med ON med.department_id=s.department_id
    LEFT JOIN last ON last.staff_id=s.id
   WHERE s.active`;

export const CYCLE = () => `${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric' })} review`;
function assess(r) {
  // Attendance counts from 80% (none) to 98% (full); lateness from 20% of shifts (none) to never late (full);
  // workload from 40% of the department median (none) to 120% of it (full) for doctors, shifts worked for everyone else.
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const wl = r.role_code === 'doctor' ? clamp((r.workload_ratio - 0.4) / 0.8) : clamp((r.att_rate - 0.8) / 0.18);
  const score = Math.round(clamp((r.att_rate - 0.8) / 0.18) * 60 + clamp(1 - r.late_rate / 0.2) * 20 + wl * 20);
  const band = BANDS.find(([min]) => score >= min)[1];
  const exp = EXP.find(([min]) => r.years >= min)[1];
  const pct = MATRIX[band][exp];
  return {
    ...r, score, band, exp, pct,
    newPay: Math.round((r.monthly_pay * (1 + pct / 100)) / 100) * 100,
    bonus: Math.round((r.monthly_pay * BONUS[band]) / 100) * 100,
    parts: { attendance: Math.round(Math.min(1, r.att_rate) * 100), punctual: Math.round((1 - r.late_rate) * 100), workload: Math.round(wl * 100) },
  };
}

async function reviewRows(req) {
  const params = [CYCLE()];
  const conds = ['TRUE'];
  if (req.query.department) { params.push(Number(req.query.department)); conds.push(`x.department_id=$${params.length}`); }
  if (req.query.role) { params.push(req.query.role); conds.push(`x.role_code=$${params.length}`); }
  const term = String(req.query.q || '').trim();
  if (term) { params.push(`%${term.toLowerCase()}%`); conds.push(`(lower(x.name) LIKE $${params.length} OR lower(x.emp_code) LIKE $${params.length})`); }
  const rows = (await many(`SELECT * FROM (${REVIEW}) x WHERE ${conds.join(' AND ')} ORDER BY x.name`, params)).map(assess);
  return req.query.band ? rows.filter((r) => r.band === req.query.band) : rows;
}

router.get('/pay', pay, wrap(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const rows = await reviewRows(req);
  const pending = rows.filter((r) => !r.done_this_cycle);
  const sum = (f) => pending.reduce((s, r) => s + f(r), 0);
  const bands = Object.fromEntries(BANDS.map(([, b]) => [b, rows.filter((r) => r.band === b).length]));
  const [departments, history] = await Promise.all([
    many(`SELECT id, name FROM departments ORDER BY name`),
    many(`SELECT c.*, s.name, s.designation FROM salary_changes c JOIN staff s ON s.id=c.staff_id ORDER BY c.approved_at DESC LIMIT 12`),
  ]);
  res.json({
    rows: rows.slice((page - 1) * 25, page * 25), total: rows.length, page, size: 25, cycle: CYCLE(),
    summary: { people: rows.length, pending: pending.length, payroll: rows.reduce((s, r) => s + r.monthly_pay, 0), increase: sum((r) => r.newPay - r.monthly_pay), bonus: sum((r) => r.bonus), bands },
    matrix: MATRIX, bonusRule: BONUS, departments, history,
  });
}));

// Approve the suggested increment (and, if asked, the bonus) for the people in the current filter, or for chosen ones.
router.post('/pay/approve', pay, wrap(async (req, res) => {
  const withBonus = !!req.body?.bonus;
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean) : null;
  const fake = { query: req.body?.filter || {} };
  let rows = (await reviewRows(fake)).filter((r) => !r.done_this_cycle);
  if (ids) rows = rows.filter((r) => ids.includes(r.id));
  if (!rows.length) return fail(res, 409, 'Nobody in this selection is waiting for a decision');
  if (rows.length > 3000) return fail(res, 400, 'Narrow the selection');
  const client = await pool.connect();
  let raised = 0; let bonusTotal = 0;
  try {
    await client.query('BEGIN');
    for (const r of rows) {
      const reason = `${r.band} (score ${r.score}: attendance ${r.parts.attendance}%, on time ${r.parts.punctual}%, workload ${r.parts.workload}%), ${r.exp}`;
      await client.query(`INSERT INTO salary_changes (staff_id, kind, old_pay, new_pay, amount, percent, score, band, experience, reason, approved_by, cycle)
                          VALUES ($1,'increment',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [r.id, r.monthly_pay, r.newPay, r.newPay - r.monthly_pay, r.pct, r.score, r.band, r.years, reason, req.user.name, CYCLE()]);
      if (r.newPay !== r.monthly_pay) await client.query(`UPDATE hr_profiles SET monthly_pay=$2 WHERE staff_id=$1`, [r.id, r.newPay]);
      raised += r.newPay - r.monthly_pay;
      if (withBonus && r.bonus > 0) {
        await client.query(`INSERT INTO salary_changes (staff_id, kind, old_pay, new_pay, amount, score, band, experience, reason, approved_by, cycle)
                            VALUES ($1,'bonus',$2,$2,$3,$4,$5,$6,$7,$8,$9)`, [r.id, r.newPay, r.bonus, r.score, r.band, r.years, `Performance bonus, ${r.band}`, req.user.name, CYCLE()]);
        bonusTotal += r.bonus;
      }
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  await audit(req, 'pay.approve', 'salary_changes', null, { people: rows.length, raised, bonus: bonusTotal, outcome: 'saved' });
  await emitEvent({ type: 'pay.approved', module: 'People', summary: `${req.user.name} approved the ${CYCLE()} for ${rows.length} ${rows.length === 1 ? 'person' : 'people'}: payroll up ₹${raised.toLocaleString('en-IN')} a month${bonusTotal ? `, bonuses ₹${bonusTotal.toLocaleString('en-IN')}` : ''}`,
    entity: 'salary_changes', payload: { people: rows.length, raised, bonus: bonusTotal } });
  res.json({ ok: true, people: rows.length, raised, bonus: bonusTotal });
}));

export default router;
