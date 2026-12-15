// Ask Basil, part 2: answering. Every answer is read from the hospital's live records at the moment of
// asking, through the same permission rules as the screens (a role that cannot open billing cannot ask
// about bills; alerts use the alerts visibility rule). Answers say where they came from and never guess.
import { one, many } from '../db.js';
import { visibility } from '../routes/alerts.js';
import { liveToday, TODAY } from '../routes/command.js';
import { LAB_TESTS } from '../lib/clinical.js';
import { understand, findPatient, period as periodOf } from './understand.js';

const crore = (n) => { const v = Number(n || 0); return v >= 1e7 ? `₹${(v / 1e7).toFixed(2)} crore` : v >= 1e5 ? `₹${(v / 1e5).toFixed(2)} lakh` : `₹${v.toLocaleString('en-IN')}`; };
const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const num = (n) => Number(n || 0).toLocaleString('en-IN');
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const change = (now, then) => (Number(then) ? Math.round(((now - then) / then) * 1000) / 10 : null);
const signed = (x) => (x == null ? '' : `${x >= 0 ? 'up' : 'down'} ${Math.abs(x)}%`);
const ist = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const timeNow = () => new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const text = (t) => ({ type: 'text', text: t });
const facts = (items) => ({ type: 'facts', items });
const list = (items, title) => ({ type: 'list', title, items });
const table = (columns, rows, title) => ({ type: 'table', columns, rows, title });
const link = (to, label) => ({ type: 'link', to, label });
const source = (s) => ({ type: 'source', text: `${s} · as of ${timeNow()} IST` });
const reply = (blocks, extra = {}) => ({ blocks, ...extra });
const refuse = (what) => reply([text(`Your role doesn't have access to ${what}, so I can't show it. If you need it, ask your administrator.`)], { intent: 'refused' });

// What each role may ask about. These mirror the screens each role can open.
async function access(user) {
  const mods = (await one('SELECT modules FROM roles WHERE code=$1', [user.role]))?.modules || [];
  return {
    mods,
    patients: mods.includes('patients'),
    alerts: mods.includes('alerts'),
    finance: mods.includes('command') && ['ceo', 'cfo', 'coo', 'md', 'admin'].includes(user.role),
    bills: mods.includes('desk') || ['ceo', 'cfo', 'admin'].includes(user.role),
    security: mods.includes('access') || ['cio', 'admin'].includes(user.role),
    stock: mods.includes('pharmacy') || mods.includes('orders') || ['coo', 'admin'].includes(user.role),
  };
}

// ---------- periods from the daily statistics plus today's live figures ----------
async function totals(p) {
  const past = await one(
    `SELECT COALESCE(sum(revenue),0)::bigint AS revenue, COALESCE(sum(collections),0)::bigint AS collections, COALESCE(sum(op_visits),0)::int AS op,
            COALESCE(sum(admissions),0)::int AS admissions, COALESCE(sum(discharges),0)::int AS discharges, COALESCE(sum(er_visits),0)::int AS er,
            COALESCE(sum(surgeries),0)::int AS surgeries, count(*)::int AS days
       FROM daily_stats WHERE day >= $1::date AND day <= $2::date AND day < (now() AT TIME ZONE 'Asia/Kolkata')::date`, [p.from, p.to]);
  const todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const todayIncluded = p.to >= todayIso;
  if (!todayIncluded) return { ...past, todayIncluded: false };
  const l = await liveToday();
  const surg = await one(`SELECT count(*)::int AS n FROM ot_cases WHERE status='done' AND ended_at >= ${TODAY}`);
  return {
    revenue: Number(past.revenue) + Number(l.billed_today), collections: Number(past.collections) + Number(l.collected_today), op: past.op + l.op_today,
    admissions: past.admissions + l.admissions_today, discharges: past.discharges + l.discharges_today, er: past.er + l.er_today, surgeries: past.surgeries + surg.n,
    days: past.days + 1, todayIncluded: true,
  };
}
function previousPeriod(p) {
  const d = (s) => new Date(`${s}T00:00:00`);
  const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const from = d(p.from); const to = d(p.to);
  if (p.key === 'this_month' || p.key === 'last_month') {
    const pf = new Date(from.getFullYear(), from.getMonth() - 1, 1);
    const span = Math.round((to - from) / 86400000);
    return { from: iso(pf), to: iso(new Date(pf.getFullYear(), pf.getMonth(), 1 + span)), label: 'the same days of the month before', key: 'prev' };
  }
  const span = Math.round((to - from) / 86400000) + 1;
  const pt = new Date(from); pt.setDate(pt.getDate() - 1);
  const pf = new Date(pt); pf.setDate(pf.getDate() - span + 1);
  return { from: iso(pf), to: iso(pt), label: span === 1 ? 'the day before' : `the ${span} days before`, key: 'prev' };
}

// ---------- handlers ----------
const SUGGEST = {
  ceo: ['How is revenue this month?', 'Why is revenue up?', 'Bed occupancy now', 'What has been escalated to me?'],
  cfo: ['Revenue today', 'Collections this month', 'Which departments earn the most this month?', 'Bills waiting to be raised'],
  coo: ['How many beds are free?', 'Who is waiting in emergency?', 'Theatres today', 'Low stock medicines'],
  md: ['Critical alerts', 'Patients getting worse', 'ICU beds in use', 'Alerts nobody answered'],
  doctor: ['My alerts', 'Patients under me', 'Latest potassium for my patients', 'Who is waiting in my clinic?'],
  nurse: ['Patients in the ICU', 'Who has a high early warning score?', 'Critical alerts in critical care', 'Free ICU beds'],
  cio: ['Failed sign-ins today', 'My unread notifications', 'Security alerts', 'How many events today?'],
  security: ['Door exceptions today', 'Forced doors this week', 'Security alerts', 'My unread notifications'],
  reception: ['How many beds are free?', 'Admissions today', 'Discharges waiting for billing', 'Who is waiting in cardiology?'],
  admin: ['Failed sign-ins today', 'Open alerts', 'Bed occupancy now', 'Low stock medicines'],
  pharmacist: ['Low stock medicines', 'Stock of enoxaparin', 'Prescriptions waiting', 'Prescriptions with warnings'],
};
export const suggestionsFor = (role) => SUGGEST[role] || ['My unread notifications', 'How many beds are free?'];

const GLOSSARY = [
  [/news ?2|early warning/, 'NEWS2 (National Early Warning Score 2) adds points for pulse, breathing rate, oxygen, blood pressure, temperature and alertness. 0–4 is low risk, 5–6 needs urgent review, 7 or more is an emergency. Basil alerts the team at 5.'],
  [/occupancy/, 'Bed occupancy is occupied inpatient beds divided by all inpatient beds, excluding the emergency bay and day care. Above about 90%, emergency admissions start waiting for beds.'],
  [/average (length of )?stay|alos/, 'Average length of stay is the average number of days between admission and discharge, here for patients discharged in the last 30 days.'],
  [/red triage|triage/, 'Triage sorts emergency patients by urgency. Red means life-threatening and should be seen immediately; yellow is urgent; green can wait.'],
  [/reorder level/, 'The reorder level is the stock quantity at which pharmacy should order more. Basil tells pharmacy and the COO when a medicine falls below it.'],
  [/claim risk/, 'A claim risk is something in a patient’s file that makes an insurer likely to return or cut the claim, such as a missing ICD-10 code or discharge summary.'],
  [/escalat/, 'If nobody acknowledges an alert within its time limit, Basil moves it up to the next person, for example from the treating doctor to the Medical Director.'],
  [/ack/, 'Acknowledging an alert means “I’m on it”: it tells everyone who is handling it. The alert stays open until it is resolved.'],
  [/uhid/, 'The UHID is the patient’s hospital ID, the same across every visit. Basil’s UHIDs start with BSL.'],
  [/abha/, 'ABHA is the 14-digit Ayushman Bharat Health Account number, India’s national health ID.'],
  [/ip number/, 'The IP number identifies one inpatient stay. A patient admitted twice has two IP numbers but one UHID.'],
];

async function help(user) {
  const a = await access(user);
  const can = [
    'numbers you see on your screens — beds, emergency, outpatients, admissions, discharges, theatres' + (a.finance ? ', revenue and collections, and why they changed' : ''),
    a.patients && 'a patient’s status, latest results, vitals and medicines — by name, UHID or IP number',
    a.bills && 'a patient’s bill and payments',
    a.alerts && 'alerts that need you, by department or severity',
    'your notifications',
    a.stock && 'medicine stock',
    a.security && 'door exceptions and failed sign-ins',
    'what terms like NEWS2 or occupancy mean',
  ].filter(Boolean);
  return reply([
    text('I answer from this hospital’s own records, as they are right now, within what your role can see. I don’t use any outside AI service and I don’t guess. You can ask me about:'),
    list(can.map((c) => ({ title: c }))),
  ], { intent: 'help' });
}

async function define(q) {
  const hit = GLOSSARY.find(([re]) => re.test(q.t));
  return reply([text(hit ? hit[1] : 'I don’t have a definition for that term yet.')], { intent: 'define' });
}

async function notifications(user, q) {
  const unread = /\bunread|new\b/.test(q.t);
  const rows = await many(
    `SELECT id, category, priority, title, body, link, updated_at, read_at FROM notifications
      WHERE user_id=$1 AND archived_at IS NULL ${unread ? 'AND read_at IS NULL' : ''}
      ORDER BY CASE WHEN read_at IS NULL AND priority='critical' THEN 0 ELSE 1 END, updated_at DESC LIMIT 8`, [user.uid]);
  const c = await one(`SELECT count(*) FILTER (WHERE read_at IS NULL)::int AS unread, count(*)::int AS total FROM notifications WHERE user_id=$1 AND archived_at IS NULL`, [user.uid]);
  return reply([
    text(c.unread ? `You have ${num(c.unread)} unread ${c.unread === 1 ? 'notification' : 'notifications'}.` : 'You have no unread notifications.'),
    rows.length ? list(rows.map((n) => ({ title: n.title, sub: n.body, meta: `${n.priority} · ${ist(n.updated_at)}${n.read_at ? '' : ' · unread'}`, severity: n.priority === 'info' ? null : n.priority, link: n.link }))) : null,
    link('/notifications', 'Open all notifications'),
  ].filter(Boolean), { intent: 'notifications' });
}

async function alerts(user, q) {
  const a = await access(user);
  if (!a.alerts) return refuse('AI alerts');
  const params = [];
  const cond = [visibility(user, params), `a.status IN ('open','acknowledged')`];
  if (/\bcritical\b/.test(q.t)) cond.push(`a.severity='critical'`);
  else if (/\bhigh\b/.test(q.t)) cond.push(`a.severity IN ('critical','high')`);
  if (/(nobody|no one|unanswered|not answered|escalat|moved up|ignored)/.test(q.t)) cond.push('a.escalated');
  if (/\b(worse|deteriorat|early warning|news)\b/.test(q.t)) cond.push(`a.rule='vitals.news2'`);
  for (const [k, re] of [['clinical', /\b(clinical|patient alerts?)\b/], ['revenue', /\b(revenue|billing|money|claims?)\b/], ['operations', /\b(operations|beds?|theatre|waiting)\b/], ['security', /\bsecurity\b/]]) {
    if (re.test(q.t)) { params.push(k); cond.push(`a.category=$${params.length}`); break; }
  }
  const cc = /\b(icu|critical care)\b/.test(q.t);
  if (q.dept && !cc) { params.push(q.dept.id); cond.push(`EXISTS (SELECT 1 FROM admissions x WHERE x.patient_id=a.patient_id AND x.status='admitted' AND x.department_id=$${params.length})`); }
  if (cc) cond.push(`EXISTS (SELECT 1 FROM admissions x JOIN beds b ON b.id=x.bed_id JOIN wards w ON w.id=b.ward_id WHERE x.patient_id=a.patient_id AND x.status='admitted' AND w.kind IN ('icu','hdu','picu','nicu'))`);
  const where = cond.join(' AND ');
  const total = (await one(`SELECT count(*)::int AS n FROM alerts a WHERE ${where}`, params)).n;
  const rows = await many(`SELECT a.id, a.severity, a.title, a.why, a.status, a.ack_by, a.escalated, a.created_at FROM alerts a WHERE ${where}
    ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, a.created_at DESC LIMIT 6`, params);
  const scope = [q.dept && !cc && `in ${q.dept.name}`, cc && 'in critical care'].filter(Boolean).join(' ');
  return reply([
    text(total ? `${num(total)} open ${total === 1 ? 'alert matches' : 'alerts match'}${scope ? ` ${scope}` : ''}. The most urgent:` : `No open alerts match${scope ? ` ${scope}` : ''}.`),
    rows.length ? list(rows.map((r) => ({ title: r.title, sub: r.why, meta: `${r.severity}${r.status === 'acknowledged' ? ` · being handled by ${r.ack_by}` : r.escalated ? ' · moved up, nobody responded' : ' · not yet acknowledged'} · ${ist(r.created_at)}`, severity: r.severity, link: `/alerts?focus=${r.id}` }))) : null,
    total > rows.length ? link('/alerts', `See all ${num(total)} in AI alerts`) : null,
    source('AI alerts'),
  ].filter(Boolean), { intent: 'alerts' });
}

async function patientCore(id) {
  return one(
    `SELECT p.id, p.name, p.uhid, p.gender, date_part('year', age(p.dob))::int AS age, p.payer, p.insurer,
            a.id AS admission_id, a.ip_no, a.admitted_at, a.diagnosis, a.discharge_ordered_at, a.final_bill_id, w.name AS ward, w.kind AS ward_kind, b.code AS bed,
            d.name AS department, s.name AS doctor
       FROM patients p LEFT JOIN admissions a ON a.patient_id=p.id AND a.status='admitted'
       LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
       LEFT JOIN departments d ON d.id=a.department_id LEFT JOIN staff s ON s.id=a.doctor_id WHERE p.id=$1`, [id]);
}

async function resolvePatient(user, q) {
  const a = await access(user);
  if (!a.patients && !(a.bills && q.topics.includes('bill'))) return { refused: refuse('patient records') };
  let found = [];
  if (q.context?.pick && q.context.patientId) found = [{ id: q.context.patientId }];
  else if (q.context?.patientId && (q.pronoun || !q.raw.match(/[A-Z][a-z]+ [A-Z][a-z]+|BSL\d|IP\d/))) found = [{ id: q.context.patientId }];
  if (!found.length) found = await findPatient(q.raw, q.t, { allowSingle: q.patientish });
  if (!found.length && q.context?.patientId) found = [{ id: q.context.patientId }];
  if (!found.length && q.pronoun) return { clarify: reply([text('Which patient do you mean? Give me a name, UHID or IP number.')], { intent: 'clarify' }) };
  if (!found.length) return { none: true };
  if (found.length > 1) {
    return { clarify: reply([text('I found more than one patient with that name. Which one?'), { type: 'choices', items: found.map((p) => ({ label: `${p.name} · ${p.uhid}${p.admitted ? ' · admitted' : ''}`, patientId: p.id })) }], { intent: 'clarify' }) };
  }
  return { patient: await patientCore(found[0].id) };
}

async function patientSummary(user, q, req) {
  const r = await resolvePatient(user, q);
  if (r.refused || r.clarify) return r.refused || r.clarify;
  if (r.none) return null;
  const p = r.patient;
  const [vit, alertsOpen, pending, latestLabs, meds] = await Promise.all([
    one(`SELECT hr, sbp, dbp, spo2, rr, temp, news2, recorded_at FROM vitals WHERE patient_id=$1 ORDER BY recorded_at DESC LIMIT 1`, [p.id]),
    many(`SELECT a.id, a.severity, a.title, a.status FROM alerts a WHERE a.patient_id=$1 AND a.status IN ('open','acknowledged') ORDER BY a.created_at DESC LIMIT 4`, [p.id]),
    many(`SELECT c.name FROM lab_orders o JOIN test_catalogue c ON c.code=o.test_code WHERE o.patient_id=$1 AND o.status IN ('ordered','collected')`, [p.id]),
    many(`SELECT DISTINCT ON (test_code) test_name, value, unit, flag FROM lab_results WHERE patient_id=$1 AND flag <> 'normal' AND resulted_at > now() - interval '3 days' ORDER BY test_code, resulted_at DESC`, [p.id]),
    many(`SELECT d.name FROM medication_orders m JOIN drugs d ON d.code=m.drug_code WHERE m.patient_id=$1 AND m.status IN ('pending','dispensed')`, [p.id]),
  ]);
  await req.auditView?.(p.id);
  const where = p.admission_id ? `in ${p.ward}, bed ${p.bed}, under ${p.doctor} (${p.department}) since ${ist(p.admitted_at)} for ${p.diagnosis}` : 'not admitted at the moment';
  const blocks = [
    text(`${p.name}, ${p.age} years, ${p.gender === 'F' ? 'female' : 'male'} (${p.uhid}) is ${where}.${p.discharge_ordered_at ? ' The discharge has been planned.' : ''}`),
    facts([
      vit && { label: 'Latest vitals', value: `NEWS2 ${vit.news2} · pulse ${vit.hr} · BP ${vit.sbp}/${vit.dbp} · SpO₂ ${vit.spo2}% · ${ist(vit.recorded_at)}` },
      latestLabs.length && { label: 'Out-of-range results (3 days)', value: latestLabs.map((l) => `${l.test_name} ${Number(l.value)} ${l.unit} (${l.flag})`).join(' · ') },
      pending.length && { label: 'Results awaited', value: pending.map((x) => x.name).join(', ') },
      meds.length && { label: 'Medicines', value: meds.map((m) => m.name).join(', ') },
      { label: 'Open alerts', value: alertsOpen.length ? alertsOpen.map((x) => `${x.title.split(' — ')[0]} (${x.severity}${x.status === 'acknowledged' ? ', being handled' : ''})`).join(' · ') : 'None' },
    ].filter(Boolean)),
    link(`/patients/${p.id}`, 'Open the full record'),
    source('Patient record'),
  ];
  return reply(blocks, { intent: 'patient', context: { patientId: p.id, patientName: p.name } });
}

async function patientLabs(user, q, req) {
  const r = await resolvePatient(user, q);
  if (r.refused || r.clarify) return r.refused || r.clarify;
  if (r.none) return labsAcrossMyPatients(user, q);
  const p = r.patient;
  const params = [p.id];
  let filter = '';
  if (q.tests.length) { params.push(q.tests); filter = `AND test_code = ANY($2)`; }
  const rows = await many(`SELECT test_code, test_name, value, unit, ref_low, ref_high, flag, resulted_at FROM lab_results WHERE patient_id=$1 ${filter} ORDER BY resulted_at DESC LIMIT ${q.tests.length ? 6 : 12}`, params);
  await req.auditView?.(p.id);
  if (!rows.length) return reply([text(`No ${q.tests.length ? q.tests.map((c) => LAB_TESTS[c].name.toLowerCase()).join(' or ') + ' ' : ''}results on record for ${p.name}.`), link(`/patients/${p.id}`, 'Open the record')], { intent: 'labs', context: { patientId: p.id, patientName: p.name } });
  const latest = rows[0];
  const intro = q.tests.length === 1
    ? `${p.name}'s latest ${latest.test_name.toLowerCase()} is ${Number(latest.value)} ${latest.unit} (${ist(latest.resulted_at)}), ${latest.flag === 'normal' ? 'within the normal range' : `${latest.flag} — normal is ${Number(latest.ref_low)}–${Number(latest.ref_high)}`}.${rows.length > 1 ? ` Before that: ${rows.slice(1, 4).map((x) => Number(x.value)).join(', ')}.` : ''}`
    : `${p.name}'s most recent results:`;
  return reply([
    text(intro),
    q.tests.length === 1 ? null : table(['Test', 'Result', 'Normal range', 'Status', 'When'], rows.map((x) => [x.test_name, `${Number(x.value)} ${x.unit}`, `${Number(x.ref_low)}–${Number(x.ref_high)}`, x.flag, ist(x.resulted_at)])),
    link(`/patients/${p.id}`, 'Open the laboratory report'),
    source('Laboratory results'),
  ].filter(Boolean), { intent: 'labs', context: { patientId: p.id, patientName: p.name } });
}

async function labsAcrossMyPatients(user, q) {
  if (!q.tests.length) return null;
  const mine = user.role === 'doctor';
  const rows = await many(
    `SELECT DISTINCT ON (l.patient_id) p.id, p.name, l.value, l.unit, l.flag, l.resulted_at FROM lab_results l JOIN patients p ON p.id=l.patient_id
       JOIN admissions a ON a.patient_id=l.patient_id AND a.status='admitted'
      WHERE l.test_code=$1 ${mine ? 'AND a.doctor_id=$2' : ''} ORDER BY l.patient_id, l.resulted_at DESC`, mine ? [q.tests[0], user.staffId] : [q.tests[0]]);
  const out = rows.filter((r) => r.flag !== 'normal').sort((a, b) => (a.flag === 'critical' ? -1 : 1) - (b.flag === 'critical' ? -1 : 1)).slice(0, 8);
  const name = LAB_TESTS[q.tests[0]].name.toLowerCase();
  return reply([
    text(out.length ? `${out.length} of ${rows.length} ${mine ? 'of your admitted patients' : 'admitted patients'} with a ${name} result have their latest value out of range:` : `All ${rows.length} ${mine ? 'of your admitted patients' : 'admitted patients'} with a ${name} result are within range on their latest test.`),
    out.length ? list(out.map((r) => ({ title: r.name, sub: `${Number(r.value)} ${r.unit} (${r.flag})`, meta: ist(r.resulted_at), severity: r.flag === 'critical' ? 'critical' : 'high', link: `/patients/${r.id}` }))) : null,
    source('Laboratory results'),
  ].filter(Boolean), { intent: 'labs' });
}

async function patientVitals(user, q, req) {
  const r = await resolvePatient(user, q);
  if (r.refused || r.clarify) return r.refused || r.clarify;
  if (r.none) return null;
  const p = r.patient;
  const rows = await many(`SELECT hr, sbp, dbp, spo2, rr, temp, news2, recorded_at FROM vitals WHERE patient_id=$1 ORDER BY recorded_at DESC LIMIT 5`, [p.id]);
  await req.auditView?.(p.id);
  if (!rows.length) return reply([text(`No vitals recorded for ${p.name}.`)], { intent: 'vitals', context: { patientId: p.id, patientName: p.name } });
  const v = rows[0];
  return reply([
    text(`${p.name}'s latest vitals (${ist(v.recorded_at)}): early warning score ${v.news2}${v.news2 >= 7 ? ' — emergency range' : v.news2 >= 5 ? ' — needs urgent review' : ''}.`),
    table(['When', 'NEWS2', 'Pulse', 'BP', 'SpO₂', 'Breathing', 'Temp'], rows.map((x) => [ist(x.recorded_at), x.news2, x.hr, `${x.sbp}/${x.dbp}`, `${x.spo2}%`, x.rr, `${Number(x.temp)}°C`])),
    source('Vitals'),
  ], { intent: 'vitals', context: { patientId: p.id, patientName: p.name } });
}

async function patientMeds(user, q, req) {
  const r = await resolvePatient(user, q);
  if (r.refused || r.clarify) return r.refused || r.clarify;
  if (r.none) return q.topics.includes('stock') ? null : null;
  const p = r.patient;
  const rows = await many(`SELECT d.name, d.strength, m.dose, m.frequency, m.days, m.status, m.override_reason, m.ordered_at FROM medication_orders m JOIN drugs d ON d.code=m.drug_code
    WHERE m.patient_id=$1 ORDER BY (m.status='stopped'), m.ordered_at DESC LIMIT 12`, [p.id]);
  await req.auditView?.(p.id);
  const FREQ = { OD: 'once a day', BD: 'twice a day', TDS: 'three times a day', QID: 'four times a day', HS: 'at bedtime', SOS: 'when needed', STAT: 'once' };
  return reply([
    text(rows.length ? `${p.name}'s medicines:` : `No medicines have been prescribed for ${p.name} in Basil.`),
    rows.length ? list(rows.map((m) => ({ title: `${m.name} ${m.strength}`, sub: `${m.dose}, ${FREQ[m.frequency]}${m.frequency !== 'STAT' ? ` for ${m.days} days` : ''}${m.override_reason ? ` · prescribed despite a warning: “${m.override_reason}”` : ''}`, meta: m.status === 'pending' ? 'waiting for pharmacy' : m.status }))) : null,
    source('Prescriptions'),
  ].filter(Boolean), { intent: 'meds', context: { patientId: p.id, patientName: p.name } });
}

async function patientBill(user, q, req) {
  const a = await access(user);
  if (!a.bills) return refuse('billing');
  const r = await resolvePatient(user, q);
  if (r.refused || r.clarify) return r.refused || r.clarify;
  if (r.none) return null;
  const p = r.patient;
  const bills = await many(`SELECT b.id, b.bill_no, b.category, b.amount, b.paid, b.payer, b.created_at FROM bills b WHERE b.patient_id=$1 ORDER BY b.created_at DESC LIMIT 5`, [p.id]);
  await req.auditView?.(p.id);
  const blocks = [];
  if (p.admission_id && !p.final_bill_id) {
    const { chargesFor } = await import('../billing.js');
    const c = await chargesFor(p.admission_id);
    blocks.push(text(`${p.name} is still admitted, so the final bill hasn't been raised. Charges so far come to ${rupees(c.total)} over ${c.days} ${c.days === 1 ? 'day' : 'days'}.`));
    blocks.push(table(['Item', 'Qty', 'Amount'], c.items.map((i) => [i.label, i.qty, rupees(i.amount)])));
  }
  if (bills.length) {
    const due = bills.reduce((s, b) => s + (b.amount - b.paid), 0);
    if (!blocks.length) blocks.push(text(`${p.name} has ${bills.length} ${bills.length === 1 ? 'bill' : 'bills'} on record. ${due > 0 ? `${rupees(due)} is still to be received${bills[0].payer !== 'cash' ? ' (mostly from the insurer or scheme)' : ''}.` : 'Everything has been paid.'}`));
    blocks.push(table(['Bill', 'Type', 'Amount', 'Paid', 'Date'], bills.map((b) => [b.bill_no, ({ ip: 'Inpatient', op: 'Clinic', lab: 'Laboratory', radiology: 'Imaging', pharmacy: 'Pharmacy', er: 'Emergency' }[b.category] || b.category), rupees(b.amount), rupees(b.paid), ist(b.created_at)])));
  }
  if (!blocks.length) blocks.push(text(`No bills on record for ${p.name}.`));
  if (p.admission_id && a.mods.includes('desk')) blocks.push(link(`/desk?tab=billing&admission=${p.admission_id}`, 'Open in billing'));
  blocks.push(source('Bills and payments'));
  return reply(blocks, { intent: 'bill', context: { patientId: p.id, patientName: p.name } });
}

async function listPatients(user, q) {
  const a = await access(user);
  const t = q.t;
  // Outpatient queue
  if (/\b(waiting|queue|clinic)\b/.test(t) && !/\b(emergency|er|casualty)\b/.test(t)) {
    const params = [];
    let cond = `v.status IN ('waiting','in_consult') AND v.visit_at >= ${TODAY}`;
    if (q.dept) { params.push(q.dept.id); cond += ` AND v.department_id=$${params.length}`; }
    if (/\bmy\b/.test(t) && user.staffId) { params.push(user.staffId); cond += ` AND v.doctor_id=$${params.length}`; }
    const rows = await many(`SELECT v.token_no, v.status, v.visit_at, p.id, p.name, d.name AS dept, s.name AS doctor FROM op_visits v JOIN patients p ON p.id=v.patient_id
      JOIN departments d ON d.id=v.department_id JOIN staff s ON s.id=v.doctor_id WHERE ${cond} ORDER BY v.visit_at LIMIT 12`, params);
    const n = (await one(`SELECT count(*)::int AS n FROM op_visits v WHERE ${cond}`, params)).n;
    return reply([
      text(n ? `${num(n)} ${n === 1 ? 'patient is' : 'patients are'} waiting or with the doctor${q.dept ? ` in ${q.dept.name}` : ''}.` : `Nobody is waiting${q.dept ? ` in ${q.dept.name}` : ''} right now.`),
      rows.length ? list(rows.map((r) => ({ title: a.patients ? r.name : `Token ${r.token_no}`, sub: `${r.dept} · ${r.doctor}`, meta: r.status === 'in_consult' ? 'with the doctor' : `token ${r.token_no} · since ${ist(r.visit_at).split(', ')[1]}`, link: a.patients ? `/patients/${r.id}` : null }))) : null,
      source('Outpatient queue'),
    ].filter(Boolean), { intent: 'queue' });
  }
  if (/\b(emergency|er|casualty)\b/.test(t)) {
    const rows = await many(`SELECT e.triage, e.complaint, e.arrived_at, p.id, p.name FROM er_visits e JOIN patients p ON p.id=e.patient_id WHERE e.status='waiting' ORDER BY CASE e.triage WHEN 'red' THEN 0 WHEN 'yellow' THEN 1 ELSE 2 END, e.arrived_at LIMIT 10`);
    return reply([
      text(rows.length ? `${rows.length} ${rows.length === 1 ? 'patient is' : 'patients are'} waiting in emergency${rows.some((r) => r.triage === 'red') ? `, ${rows.filter((r) => r.triage === 'red').length} of them red-triage` : ''}.` : 'Nobody is waiting in emergency.'),
      rows.length ? list(rows.map((r) => ({ title: a.patients ? r.name : `${r.triage} triage`, sub: r.complaint, meta: `${r.triage} · arrived ${ist(r.arrived_at).split(', ')[1]}`, severity: r.triage === 'red' ? 'critical' : r.triage === 'yellow' ? 'high' : null, link: a.patients ? `/patients/${r.id}` : null }))) : null,
      source('Emergency department'),
    ].filter(Boolean), { intent: 'er' });
  }
  if (!a.patients) return refuse('patient lists');
  const params = [];
  const cond = [`a.status='admitted'`];
  let scope = '';
  if (/\b(under me|my patients|mine)\b/.test(t) && user.staffId) { params.push(user.staffId); cond.push(`a.doctor_id=$${params.length}`); scope = 'under you'; }
  else if (q.doctor && !q.doctor.many) { params.push(q.doctor.id); cond.push(`a.doctor_id=$${params.length}`); scope = `under ${q.doctor.name}`; }
  if (q.ward) { params.push(q.ward.id); cond.push(`b.ward_id=$${params.length}`); scope += ` in ${q.ward.name}`; }
  else if (/\b(icu|critical care|intensive care)\b/.test(t)) { cond.push(`w.kind IN ('icu','hdu','picu','nicu')`); scope += ' in critical care'; }
  else if (q.dept) { params.push(q.dept.id); cond.push(`a.department_id=$${params.length}`); scope += ` in ${q.dept.name}`; }
  if (/\b(high (early )?warning|news|getting worse|deteriorat|sickest)\b/.test(t)) {
    const rows = await many(`SELECT * FROM (SELECT DISTINCT ON (p.id) p.id, p.name, w.name AS ward, b.code AS bed, v.news2, v.recorded_at FROM admissions a JOIN patients p ON p.id=a.patient_id
      JOIN beds b ON b.id=a.bed_id JOIN wards w ON w.id=b.ward_id JOIN vitals v ON v.patient_id=p.id WHERE ${cond.join(' AND ')} ORDER BY p.id, v.recorded_at DESC) x WHERE news2 >= 5 ORDER BY news2 DESC LIMIT 10`, params);
    return reply([
      text(rows.length ? `${rows.length} ${rows.length === 1 ? 'patient has' : 'patients have'} an early warning score of 5 or more${scope ? ` ${scope.trim()}` : ''} on their latest vitals:` : `No patient${scope ? ` ${scope.trim()}` : ''} has an early warning score of 5 or more on their latest vitals.`),
      rows.length ? list(rows.map((r) => ({ title: r.name, sub: `${r.ward}, bed ${r.bed}`, meta: `NEWS2 ${r.news2} · ${ist(r.recorded_at)}`, severity: r.news2 >= 7 ? 'critical' : 'high', link: `/patients/${r.id}` }))) : null,
      source('Vitals'),
    ].filter(Boolean), { intent: 'list' });
  }
  if (/\bdischarge/.test(t)) cond.push('a.discharge_ordered_at IS NOT NULL');
  const where = cond.join(' AND ');
  const n = (await one(`SELECT count(*)::int AS n FROM admissions a LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id WHERE ${where}`, params)).n;
  const rows = await many(`SELECT p.id, p.name, w.name AS ward, b.code AS bed, a.diagnosis, a.admitted_at, s.name AS doctor FROM admissions a JOIN patients p ON p.id=a.patient_id
    LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id JOIN staff s ON s.id=a.doctor_id WHERE ${where} ORDER BY a.admitted_at DESC LIMIT 10`, params);
  return reply([
    text(n ? `${num(n)} ${n === 1 ? 'patient is' : 'patients are'} admitted${scope ? ` ${scope.trim()}` : ''}${/\bdischarge/.test(t) ? ' with the discharge planned' : ''}.${n > rows.length ? ' Most recent first:' : ''}` : `No admitted patients${scope ? ` ${scope.trim()}` : ''}.`),
    rows.length ? list(rows.map((r) => ({ title: r.name, sub: r.diagnosis, meta: `${r.ward ? `${r.ward}, ${r.bed} · ` : ''}${r.doctor}`, link: `/patients/${r.id}` }))) : null,
    source('Admissions'),
  ].filter(Boolean), { intent: 'list' });
}

async function stock(user, q) {
  const a = await access(user);
  if (!a.stock) return refuse('pharmacy stock');
  if (/\b(prescriptions?|waiting to be dispensed|dispens|queue)\b/.test(q.t) && a.mods.includes('pharmacy')) {
    const warn = /\bwarning|overrid/.test(q.t);
    const rows = await many(`SELECT d.name, d.strength, m.quantity, p.name AS patient, m.ordered_at, jsonb_array_length(m.warnings) AS w FROM medication_orders m JOIN drugs d ON d.code=m.drug_code JOIN patients p ON p.id=m.patient_id
      WHERE m.status='pending' ${warn ? 'AND jsonb_array_length(m.warnings) > 0' : ''} ORDER BY (jsonb_array_length(m.warnings) > 0) DESC, m.ordered_at LIMIT 10`);
    return reply([text(rows.length ? `${rows.length} ${warn ? (rows.length === 1 ? 'prescription with an overridden warning is' : 'prescriptions with an overridden warning are') : rows.length === 1 ? 'prescription is' : 'prescriptions are'} waiting to be dispensed:` : warn ? 'No prescriptions with an overridden warning are waiting.' : 'Nothing is waiting to be dispensed.'),
      rows.length ? list(rows.map((r) => ({ title: `${r.name} ${r.strength} ×${r.quantity}`, sub: r.patient, meta: `${r.w ? 'warning overridden · ' : ''}${ist(r.ordered_at)}`, severity: r.w ? 'high' : null, link: '/pharmacy' }))) : null, source('Pharmacy')].filter(Boolean), { intent: 'stock' });
  }
  if (q.drug) {
    const d = await one(`SELECT name, strength, unit, stock, reorder_level, price FROM drugs WHERE code=$1`, [q.drug.code]);
    const used = await one(`SELECT COALESCE(-sum(change),0)::int AS n FROM stock_movements WHERE drug_code=$1 AND change < 0 AND at > now() - interval '7 days'`, [q.drug.code]);
    const daysLeft = used.n ? Math.floor(d.stock / (used.n / 7)) : null;
    return reply([text(`${d.name} ${d.strength}: ${num(d.stock)} ${d.unit}s in stock${d.stock <= d.reorder_level ? ', below the reorder level of ' + num(d.reorder_level) : ` (reorder at ${num(d.reorder_level)})`}.${daysLeft != null ? ` At last week's rate that is about ${daysLeft} days.` : ''}`), source('Pharmacy stock')], { intent: 'stock' });
  }
  const rows = await many(`SELECT name, strength, stock, reorder_level FROM drugs WHERE stock <= reorder_level ORDER BY stock::float / GREATEST(reorder_level,1)`);
  return reply([text(rows.length ? `${rows.length} ${rows.length === 1 ? 'medicine is' : 'medicines are'} at or below the reorder level:` : 'Every medicine is above its reorder level.'),
    rows.length ? list(rows.map((d) => ({ title: `${d.name} ${d.strength}`, sub: `${num(d.stock)} left · reorder at ${num(d.reorder_level)}`, severity: d.stock === 0 ? 'critical' : 'high', link: a.mods.includes('pharmacy') ? '/pharmacy?tab=stock' : null }))) : null, source('Pharmacy stock')].filter(Boolean), { intent: 'stock' });
}

async function securityAnswer(user, q) {
  const a = await access(user);
  if (!a.security) return refuse('security records');
  const p = q.period;
  if (/\b(sign|log)\s?-?in|login|password\b/.test(q.t)) {
    const rows = await many(`SELECT detail->>'username' AS u, count(*)::int AS n, max(at) AS last FROM audit_log WHERE action='auth.login_failed'
      AND at >= ($1::date::timestamp AT TIME ZONE 'Asia/Kolkata') AND at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata') GROUP BY 1 ORDER BY n DESC LIMIT 10`, [p.from, p.to]);
    const total = rows.reduce((s, r) => s + r.n, 0);
    return reply([text(total ? `${total} failed sign-in ${total === 1 ? 'attempt' : 'attempts'} ${p.label}, on ${rows.length} ${rows.length === 1 ? 'username' : 'usernames'}. Accounts are not locked automatically.` : `No failed sign-ins ${p.label}.`),
      rows.length ? list(rows.map((r) => ({ title: r.u || 'unknown', sub: `${r.n} failed`, meta: `last ${ist(r.last)}`, severity: r.n >= 3 ? 'high' : null, link: '/audit' }))) : null, source('Audit trail')].filter(Boolean), { intent: 'security' });
  }
  const type = /\bforced\b/.test(q.t) ? ['forced'] : /\bheld\b/.test(q.t) ? ['held_open'] : /\bdenied|refused\b/.test(q.t) ? ['denied'] : ['denied', 'held_open', 'forced'];
  const rows = await many(`SELECT e.result, e.at, z.name AS zone, s.name AS staff FROM door_events e JOIN access_zones z ON z.id=e.zone_id LEFT JOIN staff s ON s.id=e.staff_id
    WHERE e.result = ANY($3) AND e.at >= ($1::date::timestamp AT TIME ZONE 'Asia/Kolkata') AND e.at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata') ORDER BY e.at DESC LIMIT 8`, [p.from, p.to, type]);
  const n = (await one(`SELECT count(*)::int AS n FROM door_events e WHERE e.result = ANY($3) AND e.at >= ($1::date::timestamp AT TIME ZONE 'Asia/Kolkata') AND e.at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')`, [p.from, p.to, type])).n;
  const LABEL = { denied: 'Entry refused', held_open: 'Door held open', forced: 'Door forced' };
  return reply([text(n ? `${num(n)} door ${n === 1 ? 'exception' : 'exceptions'} ${p.label}. Latest:` : `No door exceptions ${p.label}.`),
    rows.length ? list(rows.map((r) => ({ title: `${LABEL[r.result]} · ${r.zone}`, sub: r.staff || 'Unknown card', meta: ist(r.at), severity: r.result === 'forced' ? 'critical' : 'high', link: '/access' }))) : null, source('Door events')].filter(Boolean), { intent: 'security' });
}

// Dashboard numbers. Finance needs the finance permission; operational counts are open to all staff.
async function metric(user, q) {
  const a = await access(user);
  const t = q.t; const p = q.period;
  const want = (re) => re.test(t);
  const finance = want(/\b(revenue|billed|income|earn\w*|collections?|collected|outstanding|receivables|money)\b/);
  if (finance && !a.finance) return refuse('financial figures');
  const out = [];
  const isToday = p.key === 'today';

  if (want(/\b(occupancy|beds?|icu)\b/) && !finance) {
    if (q.ward || /\bicu|critical care\b/.test(t) || q.dept) {
      const params = [];
      let cond = `w.kind NOT IN ('er','daycare')`;
      let label = 'across the hospital';
      if (q.ward) { params.push(q.ward.id); cond = `w.id=$1`; label = `in ${q.ward.name}`; }
      else if (/\bicu|critical care\b/.test(t)) { cond = `w.kind IN ('icu','hdu','picu','nicu')`; label = 'in critical care (ICU, HDU, PICU, NICU)'; }
      else if (q.dept) { params.push(q.dept.id); cond = `w.department_id=$1`; label = `in ${q.dept.name} wards`; }
      const b = await one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE b.status='occupied')::int AS occ, count(*) FILTER (WHERE b.status='vacant')::int AS free, count(*) FILTER (WHERE b.status='cleaning')::int AS cleaning FROM beds b JOIN wards w ON w.id=b.ward_id WHERE ${cond}`, params);
      out.push(text(b.total ? `${num(b.free)} ${b.free === 1 ? 'bed is' : 'beds are'} free ${label} right now, ${num(b.cleaning)} being cleaned. ${num(b.occ)} of ${num(b.total)} are occupied (${pct(b.occ, b.total)}%).` : `I couldn't find beds ${label}.`));
    } else {
      const l = await liveToday();
      out.push(text(`${num(l.beds_vacant)} beds are free right now and ${num(l.beds_cleaning)} are being cleaned. Occupancy is ${pct(l.beds_occupied, l.beds_total)}% (${num(l.beds_occupied)} of ${num(l.beds_total)} inpatient beds). ICU: ${l.icu_occupied} of ${l.icu_total} in use.`));
    }
    if (a.mods.includes('command')) out.push(link('/command', 'See every bed on the command centre'));
    out.push(source('Bed board'));
    return reply(out, { intent: 'metric' });
  }

  if (want(/\b(theatres?|\bot\b|surger(y|ies)|operations)\b/) && !finance && isToday) {
    const l = await liveToday();
    out.push(text(`Theatres today: ${l.ot_done} of ${l.ot_total} operations done, ${l.ot_running} running now${l.ot_delayed ? `, ${l.ot_delayed} running late` : ''}.`), source('Theatre schedule'));
    return reply(out, { intent: 'metric' });
  }

  if (want(/\baverage stay|alos|length of stay\b/)) {
    const r = await one(`SELECT round(avg(extract(epoch FROM discharged_at - admitted_at) / 86400)::numeric, 1) AS d, count(*)::int AS n FROM admissions WHERE discharged_at > now() - interval '30 days'`);
    out.push(text(`The average stay is ${r.d} days, across ${num(r.n)} patients discharged in the last 30 days.`), source('Admissions'));
    return reply(out, { intent: 'metric' });
  }

  if (want(/\bevents?\b/)) {
    const r = await one(`SELECT count(*)::int AS n FROM events WHERE created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Kolkata') AND created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')`, [p.from, p.to]);
    const top = await many(`SELECT module, count(*)::int AS n FROM events WHERE created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Kolkata') AND created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata') GROUP BY module ORDER BY n DESC LIMIT 5`, [p.from, p.to]);
    out.push(text(`${num(r.n)} events were recorded ${p.label}${top.length ? `, most from ${top.map((x) => `${x.module} (${num(x.n)})`).join(', ')}` : ''}.`), source('Event stream'));
    return reply(out, { intent: 'metric' });
  }

  // Counts and money for a period, compared with the period before.
  const cur = await totals(p);
  // Changes compare complete days only (today is still counting), the same way the home screens do.
  const yesterday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() - 86400000));
  const pc = cur.todayIncluded && !isToday ? { ...p, to: yesterday } : p;
  const comparable = !isToday && pc.to >= pc.from;
  const done = comparable && cur.todayIncluded ? await totals(pc) : cur;
  const prevP = previousPeriod(pc);
  const prev = comparable ? await totals(prevP) : {};
  const KEY = { revenue: 'revenue', collections: 'collections', op: 'op', admissions: 'admissions', discharges: 'discharges', er: 'er', surgeries: 'surgeries' };
  const lines = [];
  const add = (label, key, fmt = num) => {
    const ch = comparable ? change(Number(done[KEY[key]]), Number(prev[KEY[key]])) : null;
    lines.push({ label, value: `${fmt(cur[KEY[key]])}${ch != null ? ` (${signed(ch)} on ${prevP.label}${cur.todayIncluded ? ', complete days' : ''})` : ''}` });
  };
  let picked = false;
  if (finance && want(/\b(revenue|billed|income|earn\w*|money)\b/)) { add(`Revenue ${p.label}`, 'revenue', crore); picked = true; }
  if (finance && want(/\b(collections?|collected)\b/)) { add(`Collected ${p.label}`, 'collections', crore); picked = true; }
  if (finance && want(/\b(outstanding|receivables)\b/)) {
    const o = await one(`SELECT COALESCE(sum(amount - paid),0)::bigint AS v, count(*) FILTER (WHERE amount > paid)::int AS n FROM bills WHERE created_at > now() - interval '30 days'`);
    lines.push({ label: 'Awaiting payment (bills from the last 30 days)', value: `${crore(o.v)} on ${num(o.n)} bills` }); picked = true;
  }
  if (want(/\b(outpatients?|\bop\b|\bopd\b|clinic|consultations?)\b/)) {
    if (q.dept && isToday) {
      const r = await one(`SELECT count(*) FILTER (WHERE status NOT IN ('no_show','booked','cancelled'))::int AS n, count(*) FILTER (WHERE status='waiting')::int AS w FROM op_visits WHERE department_id=$1 AND visit_at >= ${TODAY}`, [q.dept.id]);
      lines.push({ label: `${q.dept.name} outpatients today`, value: `${num(r.n)} (${num(r.w)} waiting)` });
    } else add(`Outpatient visits ${p.label}`, 'op');
    picked = true;
  }
  if (want(/\b(admissions?|admitted)\b/)) { add(`Admissions ${p.label}`, 'admissions'); picked = true; }
  if (want(/\bdischarges?\b|discharged\b/)) { add(`Discharges ${p.label}`, 'discharges'); picked = true; }
  if (want(/\b(emergency|\ber\b|casualty)\b/)) {
    if (isToday) { const l = await liveToday(); lines.push({ label: 'Emergency today', value: `${num(l.er_today)} arrivals, ${num(l.er_waiting)} waiting now${l.er_red_waiting ? ` (${l.er_red_waiting} red-triage)` : ''}` }); }
    else add(`Emergency arrivals ${p.label}`, 'er');
    picked = true;
  }
  if (want(/\bsurger(y|ies)|operations\b/) && !isToday) { add(`Operations done ${p.label}`, 'surgeries'); picked = true; }
  if (!picked) {
    // A general "how are we doing" question: the headline numbers for the period.
    add(`Outpatient visits ${p.label}`, 'op'); add(`Admissions ${p.label}`, 'admissions'); add(`Discharges ${p.label}`, 'discharges');
    if (a.finance) add(`Revenue ${p.label}`, 'revenue', crore);
  }
  out.push(facts(lines));
  const onlyOutstanding = lines.length === 1 && /Awaiting payment/.test(lines[0].label);
  if (onlyOutstanding) { /* a balance, not a period figure */ }
  else if (isToday) out.push(text('Today is still counting until midnight IST.'));
  else if (cur.todayIncluded) out.push(text('Totals include today so far; the change compares complete days only.'));
  out.push(source(finance ? 'Bills and daily statistics' : 'Live hospital records and daily statistics'));
  return reply(out, { intent: 'metric' });
}

// "Why" questions: break the change down by department, so the answer points at what moved.
async function why(user, q) {
  const a = await access(user);
  const t = q.t;
  const finance = /\b(revenue|billed|income|earn\w*|money|collections?)\b/.test(t);
  if (finance && !a.finance) return refuse('financial figures');
  const base = q.period.implicit ? periodOf(' this month ') : q.period;
  const yesterday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() - 86400000));
  const p = { ...base, to: base.to > yesterday ? yesterday : base.to };
  if (p.to < p.from) return reply([text('There are no complete days in that period yet. Ask about yesterday or last month.')], { intent: 'why' });
  const prevP = previousPeriod(p);
  const field = finance ? 'revenue' : 'op_visits';
  const sql = `SELECT d.name, COALESCE(sum(x.${field}),0)::bigint AS v FROM dept_daily x JOIN departments d ON d.id=x.department_id
    WHERE x.day >= $1::date AND x.day <= $2::date GROUP BY d.name`;
  const [nowRows, thenRows] = await Promise.all([many(sql, [p.from, p.to]), many(sql, [prevP.from, prevP.to])]);
  const then = new Map(thenRows.map((r) => [r.name, Number(r.v)]));
  const diffs = nowRows.map((r) => ({ name: r.name, now: Number(r.v), then: then.get(r.name) || 0 })).map((r) => ({ ...r, d: r.now - r.then })).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
  // Headline totals come from the daily statistics, the same figures the home screens show. Anything the
  // department table does not split (for example departments without a clinic) is shown as its own row.
  const tsql = `SELECT COALESCE(sum(${field}),0)::bigint AS v FROM daily_stats WHERE day >= $1::date AND day <= $2::date AND day < (now() AT TIME ZONE 'Asia/Kolkata')::date`;
  const [tn, tt] = await Promise.all([one(tsql, [p.from, p.to]), one(tsql, [prevP.from, prevP.to])]);
  const totalNow = Number(tn.v); const totalThen = Number(tt.v);
  const restNow = totalNow - diffs.reduce((s, r) => s + r.now, 0); const restThen = totalThen - diffs.reduce((s, r) => s + r.then, 0);
  if (Math.abs(restNow) + Math.abs(restThen) > 0) { diffs.push({ name: 'Not itemised by department', now: restNow, then: restThen, d: restNow - restThen }); diffs.sort((x, y) => Math.abs(y.d) - Math.abs(x.d)); }
  if (!totalThen) return reply([text('There is no earlier period to compare with yet.')], { intent: 'why' });
  const fmt = finance ? crore : num;
  const ch = change(totalNow, totalThen);
  const top = diffs.slice(0, 5);
  return reply([
    text(`${finance ? 'Revenue' : 'Outpatient visits'} ${p.label} (complete days) is ${fmt(totalNow)}, ${signed(ch)} on ${prevP.label} (${fmt(totalThen)}). The departments that moved it most:`),
    table(['Department', 'Now', 'Before', 'Change'], top.map((r) => [r.name, fmt(r.now), fmt(r.then), `${r.d >= 0 ? '+' : '−'}${fmt(Math.abs(r.d))}`])),
    text('This shows where the change came from, not the cause behind it. Patient mix, doctor availability and schemes are not in this answer.'),
    source(finance ? 'Department revenue by day' : 'Department visits by day'),
  ], { intent: 'why' });
}

async function search(user, q) {
  const a = await access(user);
  const term = q.raw.replace(/^\s*(find|search( for)?|look ?up|where is|show( me)?)\s+/i, '').trim();
  if (term.length < 2) return reply([text('What should I look for?')], { intent: 'search' });
  const out = [];
  if (a.patients) {
    const rows = await findPatient(term, ` ${term.toLowerCase()} `, { allowSingle: true });
    if (rows.length === 1) return patientSummary(user, { ...q, raw: term, t: ` ${term.toLowerCase()} `, context: { patientId: rows[0].id }, pronoun: true }, q.req);
    if (rows.length) out.push(list(rows.map((r) => ({ title: r.name, sub: r.uhid, meta: r.admitted ? 'admitted' : '', link: `/patients/${r.id}` })), 'Patients'));
  }
  const drugs = q.vocab.drugs.filter((d) => d.name.toLowerCase().includes(term.toLowerCase())).slice(0, 4);
  if (drugs.length && a.stock) out.push(list(drugs.map((d) => ({ title: `${d.name} ${d.strength}`, sub: 'Medicine', link: a.mods.includes('pharmacy') ? '/pharmacy?tab=stock' : null })), 'Medicines'));
  const depts = q.vocab.departments.filter((d) => d.name.toLowerCase().includes(term.toLowerCase())).slice(0, 4);
  if (depts.length) out.push(list(depts.map((d) => ({ title: d.name, sub: d.kind })), 'Departments'));
  return reply(out.length ? [text(`Here is what I found for “${term}”:`), ...out] : [text(`I couldn't find anything called “${term}” that your role can see.`)], { intent: 'search' });
}

async function billingQueue(user) {
  const a = await access(user);
  if (!a.bills) return refuse('billing');
  const rows = await many(`SELECT a.id, p.name, w.name AS ward, b.code AS bed, s.name AS doctor, a.discharge_ordered_at, bl.bill_no, bl.amount, bl.paid, a.payer
      FROM admissions a JOIN patients p ON p.id=a.patient_id JOIN staff s ON s.id=a.doctor_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
      LEFT JOIN bills bl ON bl.id=a.final_bill_id WHERE a.status='admitted' AND a.discharge_ordered_at IS NOT NULL ORDER BY a.discharge_ordered_at LIMIT 12`);
  return reply([
    text(rows.length ? `${rows.length} planned ${rows.length === 1 ? 'discharge is' : 'discharges are'} waiting at the billing desk:` : 'No discharges are waiting for billing.'),
    rows.length ? list(rows.map((r) => ({ title: r.name, sub: `${r.ward || ''}${r.bed ? `, bed ${r.bed}` : ''} · ${r.doctor}`, meta: r.bill_no ? (r.amount - r.paid > 0 && r.payer === 'cash' ? `bill raised · ${rupees(r.amount - r.paid)} due` : 'ready to discharge') : 'final bill not raised yet', severity: r.bill_no ? null : 'medium', link: a.mods.includes('desk') ? `/desk?tab=billing&admission=${r.id}` : null }))) : null,
    source('Billing desk'),
  ].filter(Boolean), { intent: 'billing_queue' });
}

// ---------- routing ----------
export async function ask(user, raw, context, req) {
  const q = await understand(raw, context);
  q.req = req;
  const T = q.topics;
  const run = async (fn) => fn(user, q, req);
  let r = null;
  if (T[0] === 'help' && T.length === 1) r = await help(user);
  else if (T.includes('define')) r = await define(q);
  else if (T.includes('notifications')) r = await notifications(user, q);
  else if (T.includes('security')) r = await securityAnswer(user, q);
  else if (T.includes('why')) r = await why(user, q);
  else if (T.includes('stock') || (q.drug && !q.patientish && !T.includes('meds'))) r = await stock(user, q);
  else if (T.includes('bill') && !/\b(bills? waiting|waiting for (the )?bill\w*|discharges? waiting|to be billed|bills to (be )?raise)/.test(q.t)) r = await patientBill(user, q, req) || (await access(user)).finance && await metric(user, q);
  else if (T.includes('vitals') && !/\b(who|which|patients|anyone|any patient)\b/.test(q.t)) r = await run(patientVitals);
  else if (T.includes('labs')) r = await run(patientLabs);
  else if (T.includes('meds') && (await access(user)).stock && /\b(prescriptions?|dispens)\b/.test(q.t)) r = await stock(user, q);
  else if (T.includes('meds')) r = await run(patientMeds);
  else if (T.includes('alerts')) r = await alerts(user, q);
  if (!r && /\b(bills? waiting|waiting for (the )?bill\w*|discharges? waiting|to be billed|bills to (be )?raise)/.test(q.t)) r = await billingQueue(user);
  if (!r && T.includes('list')) r = await listPatients(user, q);
  if (!r && T.includes('metric')) r = await metric(user, q);
  if (!r && (q.patientish || T.length === 0 || T.includes('search'))) r = await patientSummary(user, q, req).catch(() => null);
  if (!r && T.includes('search')) r = await search(user, q);
  const id = !r && raw.match(/\b(BSL\d{4,}|IP\d{4,})\b/i);
  if (id) r = reply([text(`I couldn’t find a patient with ${/^IP/i.test(id[1]) ? 'IP number' : 'UHID'} ${id[1].toUpperCase()}. Check the number and try again.`)], { intent: 'not_found' });
  if (!r) {
    r = reply([
      text('I couldn’t match that to anything I can look up. I answer from the hospital’s records — numbers, patients, alerts, bills, stock and notifications — and I don’t guess. Try one of these:'),
    ], { intent: 'unknown' });
  }
  return { ...r, suggestions: r.intent === 'unknown' || r.intent === 'help' ? suggestionsFor(user.role) : undefined, intent: r.intent };
}
