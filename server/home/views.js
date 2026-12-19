// What each role sees first after signing in. Every figure comes from the hospital's own records;
// nothing here is a target, forecast or estimate (Basil holds no budgets yet, so comparisons are
// with last month). Each view is a list of typed blocks the client renders the same way:
//   kpis  {items:[{label, value, format, note, tone}]}
//   bars  {title, items:[{label, value}], format, note}
//   trend {title, points:[{label, value, partial}], format, note}
//   list  {title, items:[{title, sub, meta, severity, link}], empty, more}
//   alerts {title, items:[alert rows], empty, more}  (with Acknowledge, for roles that act on alerts)
import { one, many } from '../db.js';
import { visibility } from '../routes/alerts.js';
import { liveToday, TODAY } from '../routes/command.js';
import { dateTime } from '../lib/time.js';
import { RICH_VIEWS } from './rich.js';

const RICH = new Set(Object.keys(RICH_VIEWS));

const T = `(now() AT TIME ZONE 'Asia/Kolkata')::date`;
const M = `date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date`;
const PAYER = { cash: 'Self-pay', insurance: 'Private insurance', scheme: 'Government schemes', corporate: 'Corporate' };
const CRITICAL_CARE = `('icu','hdu','picu','nicu')`;
const SEV_ORDER = `CASE a.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END`;
const pctChange = (now, then) => (Number(then) ? Math.round(((Number(now) - Number(then)) / Number(then)) * 1000) / 10 : null);
const vsNote = (change, what) => (change == null ? `No ${what} to compare with` : `${change >= 0 ? '+' : '−'}${Math.abs(change)}% on the same days of ${what}`);

// ---------- shared figures ----------
async function monthToDate() {
  return one(`
    SELECT (${T} - ${M})::int AS days, to_char(${M} - interval '1 month', 'FMMonth') AS prev_month, to_char(${M}, 'FMMonth') AS month,
      (SELECT COALESCE(sum(revenue),0) FROM daily_stats WHERE day >= ${M} AND day < ${T})::bigint AS revenue,
      (SELECT COALESCE(sum(revenue),0) FROM daily_stats WHERE day >= (${M} - interval '1 month')::date AND day < (${M} - interval '1 month')::date + (${T} - ${M}))::bigint AS prev_revenue,
      (SELECT COALESCE(sum(op_visits),0) FROM daily_stats WHERE day >= ${M} AND day < ${T})::int AS op,
      (SELECT COALESCE(sum(op_visits),0) FROM daily_stats WHERE day >= (${M} - interval '1 month')::date AND day < (${M} - interval '1 month')::date + (${T} - ${M}))::int AS prev_op,
      (SELECT COALESCE(sum(admissions),0) FROM daily_stats WHERE day >= ${M} AND day < ${T})::int AS admissions,
      (SELECT COALESCE(sum(admissions),0) FROM daily_stats WHERE day >= (${M} - interval '1 month')::date AND day < (${M} - interval '1 month')::date + (${T} - ${M}))::int AS prev_admissions`);
}
const periodNote = (m) => (m.days ? `1–${m.days} ${m.month}, against the same ${m.days} days of ${m.prev_month}` : `The month started today; complete days appear from tomorrow`);

async function monthlyRevenue(live) {
  const rows = await many(`
    SELECT to_char(date_trunc('month', day), 'Mon') AS label, date_trunc('month', day)::date = ${M} AS current, sum(revenue)::bigint AS value
      FROM daily_stats WHERE day >= (${M} - interval '5 months')::date GROUP BY date_trunc('month', day) ORDER BY date_trunc('month', day)`);
  const pts = rows.map((r) => ({ label: r.label, value: Number(r.value), partial: r.current }));
  const cur = pts.find((p) => p.partial);
  if (cur) cur.value += Number(live.billed_today);
  else pts.push({ label: 'This month', value: Number(live.billed_today), partial: true });
  return pts;
}

async function deptRevenueMtd(limit = 8) {
  return (await many(`
    SELECT d.name AS label, COALESCE(sum(b.amount),0)::bigint AS value FROM bills b JOIN departments d ON d.id=b.department_id
     WHERE b.created_at >= (${M}::timestamp AT TIME ZONE 'Asia/Kolkata') GROUP BY d.name ORDER BY value DESC LIMIT ${limit}`))
    .map((r) => ({ label: r.label, value: Number(r.value) }));
}

async function payerMixMtd() {
  return (await many(`
    SELECT payer, COALESCE(sum(amount),0)::bigint AS value FROM bills
     WHERE created_at >= (${M}::timestamp AT TIME ZONE 'Asia/Kolkata') GROUP BY payer ORDER BY value DESC`))
    .map((r) => ({ label: PAYER[r.payer] || r.payer, value: Number(r.value) }));
}

async function billingMtd() {
  return one(`SELECT COALESCE(sum(amount),0)::bigint AS billed, COALESCE(sum(paid),0)::bigint AS paid
                FROM bills WHERE created_at >= (${M}::timestamp AT TIME ZONE 'Asia/Kolkata')`);
}

async function alertList(user, where, limit = 5, order = `${SEV_ORDER}, a.created_at DESC`) {
  const params = [];
  const vis = visibility(user, params);
  const rows = await many(`
    SELECT a.id, a.rule, a.severity, a.category, a.title, a.explanation, a.why, a.action, a.patient_id, a.status, a.escalated,
           a.created_at, a.ack_at, a.ack_by, p.name AS patient_name
      FROM alerts a LEFT JOIN patients p ON p.id=a.patient_id
     WHERE ${vis} AND ${where} ORDER BY ${order} LIMIT ${limit}`, params);
  const cParams = [];
  const total = (await one(`SELECT count(*)::int AS n FROM alerts a WHERE ${visibility(user, cParams)} AND ${where}`, cParams)).n;
  return { rows, total };
}
const asItems = (rows) => rows.map((a) => ({
  title: a.title, sub: a.why, severity: a.severity,
  meta: `${a.status === 'acknowledged' ? `Being handled by ${a.ack_by}` : a.escalated ? 'Moved up: nobody responded in time' : 'Not yet acknowledged'}`,
  at: a.created_at, link: `/alerts?focus=${a.id}`,
}));

// ---------- the views ----------
async function ceo(user) {
  const [live, m, depts, payers, bill, alos, esc] = await Promise.all([
    liveToday(), monthToDate(), deptRevenueMtd(), payerMixMtd(), billingMtd(),
    one(`SELECT round(avg(extract(epoch FROM discharged_at - admitted_at) / 86400)::numeric, 1) AS d FROM admissions WHERE discharged_at > now() - interval '30 days'`),
    alertList(user, `a.status IN ('open','acknowledged') AND a.escalated`, 4),
  ]);
  const occ = Math.round((live.beds_occupied / live.beds_total) * 1000) / 10;
  return [
    { type: 'kpis', items: [
      { label: `Revenue, ${m.month.slice(0, 3)}`, value: m.revenue, format: 'money', note: vsNote(pctChange(m.revenue, m.prev_revenue), m.prev_month), delta: pctChange(m.revenue, m.prev_revenue), deltaLabel: `vs ${m.prev_month.slice(0, 3)}`, tone: pctChange(m.revenue, m.prev_revenue) < -5 ? 'bad' : '' },
      { label: 'Bed occupancy', value: occ, format: 'pct', note: `${live.inpatients} inpatients · ${live.beds_vacant} beds free` },
      { label: `Admissions, ${m.month.slice(0, 3)}`, value: m.admissions, format: 'num', note: vsNote(pctChange(m.admissions, m.prev_admissions), m.prev_month), delta: pctChange(m.admissions, m.prev_admissions), deltaLabel: `vs ${m.prev_month.slice(0, 3)}` },
      { label: `Outpatients, ${m.month.slice(0, 3)}`, value: m.op, format: 'num', note: vsNote(pctChange(m.op, m.prev_op), m.prev_month), delta: pctChange(m.op, m.prev_op), deltaLabel: `vs ${m.prev_month.slice(0, 3)}` },
      { label: 'Average stay', value: alos?.d ?? 0, format: 'days', note: 'Patients discharged in the last 30 days' },
      { label: `Collected, ${m.month.slice(0, 3)}`, value: bill.billed ? Math.round((bill.paid / bill.billed) * 1000) / 10 : 0, format: 'pct', note: 'Of the amount billed this month; insurers pay the rest later' },
    ] },
    { type: 'trend', title: 'Revenue by month', points: await monthlyRevenue(live), format: 'money', note: `The last bar is ${m.month} so far.` },
    { type: 'bars', title: `Revenue by department, ${m.month}`, items: depts, format: 'money', note: 'Bills raised this month, including today.' },
    { type: 'bars', title: `Who is paying, ${m.month}`, items: payers, format: 'money', share: true },
    { type: 'list', title: 'Escalated to leadership', items: asItems(esc.rows), more: esc.total > esc.rows.length ? { to: '/alerts', label: `All ${esc.total} escalated items` } : null,
      empty: 'Nothing has been escalated. Patient and operational alerts are being handled by the teams they were sent to.' },
    { type: 'note', text: periodNote(m) + '. Basil does not hold budgets or targets yet, so figures are compared with last month.' },
  ];
}

async function cfo(user) {
  const [live, m, depts, payers, bill, owed, revAlerts] = await Promise.all([
    liveToday(), monthToDate(), deptRevenueMtd(), payerMixMtd(), billingMtd(),
    one(`SELECT COALESCE(sum(amount - paid),0)::bigint AS v, count(*) FILTER (WHERE amount > paid)::int AS n FROM bills WHERE created_at > now() - interval '30 days'`),
    alertList(user, `a.category='revenue' AND a.status IN ('open','acknowledged')`, 5),
  ]);
  const unbilled = await one(`SELECT count(*)::int AS n FROM alerts WHERE rule='rev.unbilled' AND status IN ('open','acknowledged')`);
  const claims = await one(`SELECT count(*)::int AS n FROM alerts WHERE rule='rev.claim_risk' AND status IN ('open','acknowledged')`);
  return [
    { type: 'kpis', items: [
      { label: 'Billed today', value: live.billed_today, format: 'money', note: `Collected today: ₹${Number(live.collected_today).toLocaleString('en-IN')}` },
      { label: `Revenue, ${m.month.slice(0, 3)}`, value: m.revenue, format: 'money', note: vsNote(pctChange(m.revenue, m.prev_revenue), m.prev_month), delta: pctChange(m.revenue, m.prev_revenue), deltaLabel: `vs ${m.prev_month.slice(0, 3)}`, tone: pctChange(m.revenue, m.prev_revenue) < -5 ? 'bad' : '' },
      { label: `Collected, ${m.month.slice(0, 3)}`, value: bill.billed ? Math.round((bill.paid / bill.billed) * 1000) / 10 : 0, format: 'pct', note: `₹${Number(bill.paid).toLocaleString('en-IN')} of ₹${Number(bill.billed).toLocaleString('en-IN')} billed` },
      { label: 'Awaiting payment', value: owed.v, format: 'money', note: `${owed.n} bills from the last 30 days, mostly insurer and scheme cases` },
      { label: 'Used, not billed', value: unbilled.n, format: 'num', note: 'Open AI findings', tone: unbilled.n ? 'warn' : '' },
      { label: 'Claims at risk', value: claims.n, format: 'num', note: 'Open AI findings', tone: claims.n ? 'warn' : '' },
    ] },
    { type: 'alerts', title: 'Money at risk', items: revAlerts.rows, more: revAlerts.total > revAlerts.rows.length ? { to: '/alerts?category=revenue', label: `All ${revAlerts.total}` } : null,
      empty: 'No unbilled items or claim risks are open.' },
    { type: 'bars', title: `Revenue by department, ${m.month}`, items: depts, format: 'money' },
    { type: 'bars', title: `Who is paying, ${m.month}`, items: payers, format: 'money', share: true },
    { type: 'trend', title: 'Revenue by month', points: await monthlyRevenue(live), format: 'money', note: `The last bar is ${m.month} so far.` },
  ];
}

async function coo(user) {
  const [live, wards, ops, er] = await Promise.all([
    liveToday(),
    many(`SELECT w.name AS label, round(100.0 * count(*) FILTER (WHERE b.status='occupied') / count(*))::int AS value
            FROM wards w JOIN beds b ON b.ward_id=w.id WHERE w.kind NOT IN ('er','daycare') GROUP BY w.id ORDER BY value DESC, w.name LIMIT 8`),
    alertList(user, `a.category='operations' AND a.status IN ('open','acknowledged')`, 5),
    one(`SELECT COALESCE(round(avg(extract(epoch FROM now()-arrived_at)/60)),0)::int AS wait FROM er_visits WHERE status='waiting'`),
  ]);
  const occ = Math.round((live.beds_occupied / live.beds_total) * 1000) / 10;
  return [
    { type: 'kpis', items: [
      { label: 'Beds free now', value: live.beds_vacant, format: 'num', note: `${live.beds_cleaning} being cleaned · ${occ}% occupied`, tone: live.beds_vacant < 20 ? 'warn' : '' },
      { label: 'Emergency waiting', value: live.er_waiting, format: 'num', note: live.er_red_waiting ? `${live.er_red_waiting} red-triage · average wait ${er.wait} min` : `Average wait ${er.wait} min`, tone: live.er_red_waiting ? 'bad' : '' },
      { label: 'Outpatients waiting', value: live.op_waiting, format: 'num', note: `Average wait ${live.op_wait_min} min · ${live.op_today} registered today` },
      { label: 'Theatres today', value: `${live.ot_done}/${live.ot_total}`, format: 'text', note: `${live.ot_running} running${live.ot_delayed ? ` · ${live.ot_delayed} running late` : ''}`, tone: live.ot_delayed ? 'warn' : '' },
      { label: 'Discharges today', value: live.discharges_today, format: 'num', note: `${live.admissions_today} admissions today` },
      { label: 'Operations alerts open', value: ops.total, format: 'num', note: 'Beds, theatres and waiting times' },
    ] },
    { type: 'alerts', title: 'Operations alerts', items: ops.rows, more: ops.total > ops.rows.length ? { to: '/alerts?category=operations', label: `All ${ops.total}` } : null, empty: 'No operations alerts are open.' },
    { type: 'bars', title: 'Fullest wards', items: wards.map((w) => ({ label: w.label, value: Number(w.value) })), format: 'pct', max: 100 },
  ];
}

async function md(user) {
  const [live, crit, esc, byDept, news] = await Promise.all([
    liveToday(),
    alertList(user, `a.category='clinical' AND a.status IN ('open','acknowledged') AND a.severity IN ('critical','high')`, 5),
    alertList(user, `a.category='clinical' AND a.status='open' AND a.escalated`, 4),
    many(`SELECT d.name AS label, count(*)::int AS value FROM alerts a
            JOIN admissions adm ON adm.patient_id=a.patient_id AND adm.status='admitted' JOIN departments d ON d.id=adm.department_id
           WHERE a.category='clinical' AND a.status IN ('open','acknowledged') GROUP BY d.name ORDER BY value DESC LIMIT 8`),
    one(`SELECT count(DISTINCT patient_id)::int AS n FROM alerts WHERE rule='vitals.news2' AND status IN ('open','acknowledged')`),
  ]);
  const counts = await one(`SELECT count(*) FILTER (WHERE severity='critical')::int AS critical, count(*) FILTER (WHERE severity='high')::int AS high
                              FROM alerts WHERE category='clinical' AND status IN ('open','acknowledged')`);
  return [
    { type: 'kpis', items: [
      { label: 'Critical alerts', value: counts.critical, format: 'num', note: 'Open or being handled', tone: counts.critical ? 'bad' : '' },
      { label: 'High-priority alerts', value: counts.high, format: 'num', note: 'Open or being handled' },
      { label: 'Not answered in time', value: esc.total, format: 'num', note: 'Moved up because nobody responded', tone: esc.total ? 'bad' : '' },
      { label: 'Patients getting worse', value: news.n, format: 'num', note: 'Early-warning score alerts' },
      { label: 'ICU beds in use', value: `${live.icu_occupied}/${live.icu_total}`, format: 'text', note: `${Math.round((live.icu_occupied / live.icu_total) * 100)}% of critical-care beds` },
      { label: 'Red-triage waiting', value: live.er_red_waiting, format: 'num', note: `${live.er_today} emergency arrivals today`, tone: live.er_red_waiting ? 'bad' : '' },
    ] },
    { type: 'alerts', title: 'Patients who need attention', items: crit.rows, more: crit.total > crit.rows.length ? { to: '/alerts?category=clinical', label: `All ${crit.total}` } : null, empty: 'No critical or high-priority patient alerts are open.' },
    { type: 'list', title: 'Not answered in time', items: asItems(esc.rows), empty: 'Every patient alert has been answered in time.' },
    { type: 'bars', title: 'Open patient alerts by department', items: byDept.map((r) => ({ label: r.label, value: r.value })), format: 'num' },
  ];
}

async function doctor(user) {
  const sid = user.staffId;
  const [mine, clinic, alerts, abnormal] = await Promise.all([
    many(`SELECT p.id, p.name, b.code AS bed, w.name AS ward, a.diagnosis, a.admitted_at FROM admissions a
            JOIN patients p ON p.id=a.patient_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
           WHERE a.status='admitted' AND a.doctor_id=$1 ORDER BY a.admitted_at DESC LIMIT 12`, [sid]),
    many(`SELECT v.token_no, v.status, v.visit_at, p.id, p.name FROM op_visits v JOIN patients p ON p.id=v.patient_id
           WHERE v.doctor_id=$1 AND v.visit_at >= ${TODAY} AND v.status NOT IN ('booked','cancelled') ORDER BY v.visit_at`, [sid]),
    alertList(user, `a.status IN ('open','acknowledged')`, 5),
    one(`SELECT count(*)::int AS n FROM lab_results l JOIN admissions a ON a.patient_id=l.patient_id AND a.status='admitted'
          WHERE a.doctor_id=$1 AND l.flag IN ('high','low','critical') AND l.resulted_at >= ${TODAY}`, [sid]).catch(() => ({ n: null })),
  ]);
  const inpatients = (await one(`SELECT count(*)::int AS n FROM admissions WHERE status='admitted' AND doctor_id=$1`, [sid])).n;
  const waiting = clinic.filter((v) => v.status === 'waiting');
  return [
    { type: 'kpis', items: [
      { label: 'My inpatients', value: inpatients, format: 'num' },
      { label: 'My clinic today', value: clinic.filter((v) => v.status !== 'no_show').length, format: 'num', note: `${waiting.length} waiting · ${clinic.filter((v) => v.status === 'done').length} seen` },
      { label: 'My open alerts', value: alerts.total, format: 'num', tone: alerts.rows.some((a) => a.severity === 'critical' && a.status === 'open') ? 'bad' : '' },
      ...(abnormal.n == null ? [] : [{ label: 'Abnormal results today', value: abnormal.n, format: 'num', note: 'For my admitted patients' }]),
    ] },
    { type: 'alerts', title: 'My alerts', items: alerts.rows, more: alerts.total > alerts.rows.length ? { to: '/alerts', label: `All ${alerts.total}` } : null, empty: 'None of your patients has an open alert.' },
    { type: 'list', title: 'My admitted patients', items: mine.map((p) => ({ title: p.name, sub: p.diagnosis, meta: `${p.ward || 'No bed'}${p.bed ? `, bed ${p.bed}` : ''} · admitted ${dateTime(p.admitted_at).slice(0, 6)}`, link: `/patients/${p.id}` })),
      more: inpatients > mine.length ? { to: '/patients', label: `All ${inpatients}` } : null, empty: 'You have no admitted patients.' },
    { type: 'list', title: 'My clinic queue', items: clinic.filter((v) => v.status === 'waiting' || v.status === 'in_consult').slice(0, 10).map((v) => ({
      title: `Token ${v.token_no} · ${v.name}`, meta: v.status === 'in_consult' ? 'With you now' : `Waiting since ${dateTime(v.visit_at).split(', ')[1]}`, link: `/patients/${v.id}` })),
      empty: 'Nobody is waiting for you.' },
  ];
}

async function nurse(user) {
  const [live, alerts, sickest, cleaning, cc] = await Promise.all([
    liveToday(),
    alertList(user, `a.category='clinical' AND a.status IN ('open','acknowledged') AND a.severity IN ('critical','high')
                     AND EXISTS (SELECT 1 FROM admissions x JOIN beds b ON b.id=x.bed_id JOIN wards w ON w.id=b.ward_id
                                  WHERE x.patient_id=a.patient_id AND x.status='admitted' AND w.kind IN ${CRITICAL_CARE})`, 5),
    many(`SELECT DISTINCT ON (p.id) p.id, p.name, b.code AS bed, w.name AS ward, v.news2, v.recorded_at
            FROM admissions a JOIN patients p ON p.id=a.patient_id JOIN beds b ON b.id=a.bed_id JOIN wards w ON w.id=b.ward_id
            JOIN vitals v ON v.patient_id=p.id
           WHERE a.status='admitted' AND w.kind IN ${CRITICAL_CARE} AND v.news2 IS NOT NULL
           ORDER BY p.id, v.recorded_at DESC`),
    many(`SELECT b.code, w.name AS ward FROM beds b JOIN wards w ON w.id=b.ward_id WHERE b.status='cleaning' AND w.kind IN ${CRITICAL_CARE} ORDER BY w.name, b.code LIMIT 8`),
    one(`SELECT count(*) FILTER (WHERE b.status='occupied')::int AS occupied, count(*)::int AS total, count(*) FILTER (WHERE b.status='vacant')::int AS free
           FROM beds b JOIN wards w ON w.id=b.ward_id WHERE w.kind IN ${CRITICAL_CARE}`),
  ]);
  const top = sickest.sort((a, b) => b.news2 - a.news2).slice(0, 8);
  const worse = sickest.filter((p) => p.news2 >= 5).length;
  void live;
  return [
    { type: 'kpis', items: [
      { label: 'Critical-care patients', value: cc.occupied, format: 'num', note: `${cc.total} beds in ICU, HDU, PICU and NICU` },
      { label: 'Critical-care beds free', value: cc.free, format: 'num', note: `${cleaning.length} being cleaned`, tone: cc.free < 3 ? 'warn' : '' },
      { label: 'Early warning 5+', value: worse, format: 'num', note: 'From the latest vitals', tone: worse ? 'bad' : '' },
      { label: 'Open alerts in critical care', value: alerts.total, format: 'num' },
    ] },
    { type: 'alerts', title: 'Critical care alerts', items: alerts.rows, more: alerts.total > alerts.rows.length ? { to: '/alerts', label: `All ${alerts.total}` } : null, empty: 'No critical or high alerts in critical care.' },
    { type: 'list', title: 'Highest early-warning scores', items: top.map((p) => ({ title: p.name, meta: `${p.ward}, bed ${p.bed}`, sub: `NEWS2 ${p.news2} at ${dateTime(p.recorded_at).split(', ')[1]}`, severity: p.news2 >= 7 ? 'critical' : p.news2 >= 5 ? 'high' : null, link: `/patients/${p.id}` })), empty: 'No vitals recorded yet.' },
    { type: 'list', title: 'Beds about to free up', items: cleaning.map((b) => ({ title: `${b.ward}, bed ${b.code}`, meta: 'Being cleaned' })), empty: 'No critical-care bed is being cleaned.' },
  ];
}

async function cio(user) {
  const [failed, users, signins, evs, nfail, sec, last] = await Promise.all([
    many(`SELECT detail->>'username' AS username, count(*)::int AS n, max(at) AS last FROM audit_log
           WHERE action='auth.login_failed' AND at >= ${TODAY} GROUP BY 1 ORDER BY n DESC, last DESC LIMIT 8`),
    one(`SELECT count(*) FILTER (WHERE active)::int AS active, count(*)::int AS total FROM users`),
    one(`SELECT count(*)::int AS n, count(DISTINCT entity_id)::int AS people FROM audit_log WHERE action='auth.login' AND at >= ${TODAY}`),
    one(`SELECT count(*)::int AS n FROM events WHERE created_at >= ${TODAY}`),
    one(`SELECT count(*)::int AS n FROM notification_failures WHERE at > now() - interval '7 days'`),
    alertList(user, `a.category='security' AND a.status IN ('open','acknowledged')`, 4),
    one(`SELECT max(created_at) AS at FROM events`),
  ]);
  const totalFailed = failed.reduce((s, f) => s + f.n, 0);
  const lagSec = last?.at ? Math.round((Date.now() - new Date(last.at).getTime()) / 1000) : null;
  return [
    { type: 'kpis', items: [
      { label: 'Failed sign-ins today', value: totalFailed, format: 'num', note: `${failed.length} different usernames`, tone: failed.some((f) => f.n >= 3) ? 'warn' : '' },
      { label: 'Sign-ins today', value: signins.n, format: 'num', note: `${signins.people} people` },
      { label: 'Active accounts', value: users.active, format: 'num', note: `${users.total} accounts in total` },
      { label: 'Events recorded today', value: evs.n, format: 'num', note: lagSec == null ? 'No events yet' : `Last one ${lagSec < 60 ? `${lagSec} s` : `${Math.round(lagSec / 60)} min`} ago` },
      { label: 'Notification failures', value: nfail.n, format: 'num', note: 'Last 7 days, after all retries', tone: nfail.n ? 'warn' : '' },
      { label: 'Security alerts open', value: sec.total, format: 'num' },
    ] },
    { type: 'list', title: 'Failed sign-ins today', items: failed.map((f) => ({ title: f.username || 'Unknown', sub: `${f.n} failed ${f.n === 1 ? 'attempt' : 'attempts'}`, meta: `Last at ${dateTime(f.last).split(', ')[1]}`, severity: f.n >= 3 ? 'high' : null, link: '/audit' })), empty: 'No failed sign-ins today.' },
    { type: 'alerts', title: 'Security alerts', items: sec.rows, more: sec.total > sec.rows.length ? { to: '/alerts?category=security', label: `All ${sec.total}` } : null, empty: 'No security alerts are open.' },
  ];
}

async function security(user) {
  const [counts, recent, byZone, sec] = await Promise.all([
    one(`SELECT count(*) FILTER (WHERE result <> 'granted')::int AS exceptions, count(*) FILTER (WHERE result='denied')::int AS denied,
                count(*) FILTER (WHERE result='held_open')::int AS held, count(*) FILTER (WHERE result='forced')::int AS forced, count(*)::int AS total
           FROM door_events WHERE at >= ${TODAY}`),
    many(`SELECT e.result, e.at, e.reason, z.name AS zone, s.name AS staff FROM door_events e JOIN access_zones z ON z.id=e.zone_id LEFT JOIN staff s ON s.id=e.staff_id
           WHERE e.result <> 'granted' ORDER BY e.at DESC LIMIT 8`),
    many(`SELECT z.name AS label, count(*)::int AS value FROM door_events e JOIN access_zones z ON z.id=e.zone_id
           WHERE e.result <> 'granted' AND e.at >= ${TODAY} GROUP BY z.name ORDER BY value DESC LIMIT 8`),
    alertList(user, `a.category='security' AND a.status IN ('open','acknowledged')`, 5),
  ]);
  const LABEL = { denied: 'Entry refused', held_open: 'Door held open', forced: 'Door forced open' };
  return [
    { type: 'kpis', items: [
      { label: 'Exceptions today', value: counts.exceptions, format: 'num', note: `Out of ${counts.total} door events`, tone: counts.exceptions ? 'warn' : '' },
      { label: 'Entries refused', value: counts.denied, format: 'num' },
      { label: 'Doors held open', value: counts.held, format: 'num' },
      { label: 'Doors forced', value: counts.forced, format: 'num', tone: counts.forced ? 'bad' : '' },
    ] },
    { type: 'alerts', title: 'Security alerts', items: sec.rows, more: sec.total > sec.rows.length ? { to: '/alerts', label: `All ${sec.total}` } : null, empty: 'No security alerts are open.' },
    { type: 'list', title: 'Latest door exceptions', items: recent.map((e) => ({ title: `${LABEL[e.result]} · ${e.zone}`, sub: e.staff || 'Unknown card', meta: dateTime(e.at), severity: e.result === 'forced' ? 'critical' : e.result === 'denied' ? 'high' : 'medium', link: '/access' })), empty: 'No door exceptions recorded.' },
    { type: 'bars', title: 'Exceptions by zone today', items: byZone, format: 'num' },
  ];
}

async function reception() {
  const [live, adm, dis, queue, planned] = await Promise.all([
    liveToday(),
    many(`SELECT p.id, p.name, a.admitted_at, w.name AS ward, b.code AS bed, d.name AS dept FROM admissions a JOIN patients p ON p.id=a.patient_id
            JOIN departments d ON d.id=a.department_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
           WHERE a.admitted_at >= ${TODAY} ORDER BY a.admitted_at DESC LIMIT 8`),
    many(`SELECT p.id, p.name, a.discharged_at, d.name AS dept FROM admissions a JOIN patients p ON p.id=a.patient_id JOIN departments d ON d.id=a.department_id
           WHERE a.discharged_at >= ${TODAY} ORDER BY a.discharged_at DESC LIMIT 8`),
    many(`SELECT d.name AS label, count(*)::int AS value FROM op_visits v JOIN departments d ON d.id=v.department_id
           WHERE v.status='waiting' GROUP BY d.name ORDER BY value DESC LIMIT 8`),
    many(`SELECT a.id, p.name, w.name AS ward, b.code AS bed, s.name AS doctor, a.discharge_ordered_at, a.final_bill_id FROM admissions a
            JOIN patients p ON p.id=a.patient_id JOIN staff s ON s.id=a.doctor_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
           WHERE a.status='admitted' AND a.discharge_ordered_at IS NOT NULL ORDER BY a.discharge_ordered_at LIMIT 8`),
  ]);
  return [
    { type: 'kpis', items: [
      { label: 'Admissions today', value: live.admissions_today, format: 'num' },
      { label: 'Discharges today', value: live.discharges_today, format: 'num' },
      { label: 'Outpatients registered', value: live.op_today, format: 'num', note: 'Today' },
      { label: 'Outpatients waiting', value: live.op_waiting, format: 'num', note: `Average wait ${live.op_wait_min} min` },
      { label: 'Beds free', value: live.beds_vacant, format: 'num', note: `${live.beds_cleaning} being cleaned` },
    ] },
    { type: 'actions', items: [{ to: '/desk?tab=register', label: 'Register a patient', primary: true }, { to: '/desk?tab=admit', label: 'Admit a patient' }, { to: '/desk?tab=billing', label: 'Billing and discharge' }] },
    { type: 'search' },
    { type: 'list', title: 'Discharges waiting for billing', items: planned.map((a) => ({ title: a.name, sub: `${a.ward || ''}${a.bed ? `, bed ${a.bed}` : ''} · ${a.doctor}`, meta: a.final_bill_id ? 'Bill raised' : 'Raise the final bill', at: a.discharge_ordered_at, severity: a.final_bill_id ? null : 'medium', link: `/desk?tab=billing&admission=${a.id}` })),
      empty: 'No discharges are waiting. They appear here when a doctor plans one.' },
    { type: 'list', title: "Today's admissions", items: adm.map((a) => ({ title: a.name, sub: a.dept, meta: `${a.ward ? `${a.ward}, bed ${a.bed} · ` : ''}${dateTime(a.admitted_at).split(', ')[1]}`, link: `/patients/${a.id}` })), empty: 'No admissions yet today.' },
    { type: 'list', title: "Today's discharges", items: dis.map((a) => ({ title: a.name, sub: a.dept, meta: dateTime(a.discharged_at).split(', ')[1], link: `/patients/${a.id}` })), empty: 'No discharges yet today.' },
    { type: 'bars', title: 'Outpatients waiting by department', items: queue, format: 'num' },
  ];
}

async function admin(user) {
  const [live, users, signins, failed, recent, ops, nfail] = await Promise.all([
    liveToday(),
    one(`SELECT count(*) FILTER (WHERE active)::int AS active, count(*)::int AS total FROM users`),
    one(`SELECT count(*)::int AS n FROM audit_log WHERE action='auth.login' AND at >= ${TODAY}`),
    one(`SELECT count(*)::int AS n FROM audit_log WHERE action='auth.login_failed' AND at >= ${TODAY}`),
    many(`SELECT at, username, action, entity, entity_id FROM audit_log WHERE action NOT IN ('auth.login','patient.view') ORDER BY id DESC LIMIT 8`),
    alertList(user, `a.category='operations' AND a.status IN ('open','acknowledged')`, 4),
    one(`SELECT count(*)::int AS n FROM notification_failures WHERE at > now() - interval '7 days'`),
  ]);
  return [
    { type: 'kpis', items: [
      { label: 'Active accounts', value: users.active, format: 'num', note: `${users.total} in total` },
      { label: 'Sign-ins today', value: signins.n, format: 'num' },
      { label: 'Failed sign-ins today', value: failed.n, format: 'num', tone: failed.n >= 3 ? 'warn' : '' },
      { label: 'Open alerts, all teams', value: live.alerts_open, format: 'num', note: `${live.alerts_critical} critical` },
      { label: 'Events recorded today', value: live.events_today, format: 'num' },
      { label: 'Notification failures', value: nfail.n, format: 'num', note: 'Last 7 days', tone: nfail.n ? 'warn' : '' },
    ] },
    { type: 'list', title: 'Recent actions in the audit trail', items: recent.map((r) => ({ title: r.action.replace(/[._]/g, ' '), sub: r.username || 'System', meta: dateTime(r.at), link: '/audit' })), empty: 'Nothing recorded yet.', more: { to: '/audit', label: 'Open the audit trail' } },
    { type: 'alerts', title: 'Operations alerts', items: ops.rows, more: ops.total > ops.rows.length ? { to: '/alerts?category=operations', label: `All ${ops.total}` } : null, empty: 'No operations alerts are open.' },
  ];
}


async function pharmacist() {
  const [queue, low, today, flagged] = await Promise.all([
    many(`SELECT m.id, d.name, d.strength, m.quantity, m.ordered_at, p.name AS patient, w.name AS ward, b.code AS bed, jsonb_array_length(m.warnings) AS warns
            FROM medication_orders m JOIN drugs d ON d.code=m.drug_code JOIN patients p ON p.id=m.patient_id
            LEFT JOIN admissions a ON a.id=m.admission_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
           WHERE m.status='pending' ORDER BY (jsonb_array_length(m.warnings) > 0) DESC, m.ordered_at LIMIT 8`),
    many(`SELECT name, strength, stock, reorder_level FROM drugs WHERE stock <= reorder_level ORDER BY stock::float / GREATEST(reorder_level,1), name LIMIT 8`),
    one(`SELECT count(*)::int AS n, COALESCE(sum(dispensed_qty * unit_price),0)::bigint AS value FROM medication_orders WHERE dispensed_at >= ${TODAY}`),
    one(`SELECT count(*)::int AS n FROM medication_orders WHERE status='pending' AND jsonb_array_length(warnings) > 0`),
  ]);
  const pending = (await one(`SELECT count(*)::int AS n FROM medication_orders WHERE status='pending'`)).n;
  return [
    { type: 'kpis', items: [
      { label: 'Waiting to be dispensed', value: pending, format: 'num', tone: pending > 20 ? 'warn' : '' },
      { label: 'Warning overridden', value: flagged.n, format: 'num', note: 'Check these first', tone: flagged.n ? 'warn' : '' },
      { label: 'Dispensed today', value: today.n, format: 'num', note: `Worth ₹${Number(today.value).toLocaleString('en-IN')}` },
      { label: 'Below reorder level', value: low.length, format: 'num', tone: low.length ? 'bad' : '' },
    ] },
    { type: 'actions', items: [{ to: '/pharmacy', label: 'Open the dispensing queue', primary: true }, { to: '/pharmacy?tab=stock', label: 'Stock' }] },
    { type: 'list', title: 'Next to dispense', items: queue.map((q) => ({ title: `${q.name} ${q.strength} ×${q.quantity}`, sub: `${q.patient}${q.ward ? ` · ${q.ward}, bed ${q.bed}` : ''}`, meta: q.warns ? 'Warning overridden' : '', at: q.ordered_at, severity: q.warns ? 'high' : null, link: '/pharmacy' })),
      more: pending > queue.length ? { to: '/pharmacy', label: `All ${pending}` } : null, empty: 'Nothing waiting. New prescriptions appear here as doctors write them.' },
    { type: 'list', title: 'Running low', items: low.map((d) => ({ title: `${d.name} ${d.strength}`, sub: `${d.stock} left · reorder at ${d.reorder_level}`, severity: d.stock === 0 ? 'critical' : 'high', link: '/pharmacy?tab=stock' })), empty: 'Every medicine is above its reorder level.' },
  ];
}

async function radiologist() {
  const [w, urgent, today] = await Promise.all([
    one(`SELECT count(*) FILTER (WHERE status='done')::int AS to_report, count(*) FILTER (WHERE status='ordered')::int AS to_scan FROM imaging_orders WHERE status IN ('ordered','done')`),
    many(`SELECT o.id, c.name, o.status, o.ordered_at, p.name AS patient, w.name AS ward, b.code AS bed FROM imaging_orders o JOIN imaging_catalogue c ON c.code=o.code JOIN patients p ON p.id=o.patient_id
            LEFT JOIN admissions a ON a.id=o.admission_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
           WHERE o.status IN ('ordered','done') ORDER BY (o.priority='urgent') DESC, o.ordered_at LIMIT 8`),
    one(`SELECT count(*) FILTER (WHERE status='reported')::int AS reported, count(*) FILTER (WHERE critical)::int AS critical FROM imaging_orders WHERE ordered_at >= ${TODAY}`),
  ]);
  return [
    { type: 'kpis', items: [
      { label: 'Waiting for your report', value: w.to_report, format: 'num', tone: w.to_report > 8 ? 'warn' : '' },
      { label: 'Waiting to be scanned', value: w.to_scan, format: 'num' },
      { label: 'Reported today', value: today.reported, format: 'num' },
      { label: 'Critical findings today', value: today.critical, format: 'num', tone: today.critical ? 'bad' : '' },
    ] },
    { type: 'actions', items: [{ to: '/radiology', label: 'Open the reporting list', primary: true }, { to: '/radiology?tab=scan', label: 'Scans waiting' }] },
    { type: 'list', title: 'Next in the queue', items: urgent.map((o) => ({ title: o.name, sub: `${o.patient}${o.ward ? ` · ${o.ward}, bed ${o.bed}` : ' · outpatient'}`, meta: o.status === 'done' ? 'To report' : 'To scan', at: o.ordered_at, link: '/radiology' })), empty: 'Nothing waiting.' },
  ];
}

async function storesView() {
  const [risk, waiting, orders] = await Promise.all([
    many(`SELECT name, stock, unit FROM store_items WHERE stock <= reorder_level ORDER BY stock::float / GREATEST(reorder_level,1) LIMIT 8`),
    one(`SELECT count(*)::int AS n FROM indents WHERE status='requested'`),
    one(`SELECT count(*)::int AS n, COALESCE(sum(total),0)::bigint AS v FROM purchase_orders WHERE status='sent'`),
  ]);
  return [
    { type: 'kpis', items: [
      { label: 'Ward requests waiting', value: waiting.n, format: 'num', tone: waiting.n > 8 ? 'warn' : '' },
      { label: 'Below reorder level', value: risk.length, format: 'num', tone: risk.length ? 'bad' : '' },
      { label: 'Orders on the way', value: orders.n, format: 'num', note: `Worth ₹${Number(orders.v).toLocaleString('en-IN')}` },
    ] },
    { type: 'actions', items: [{ to: '/stores', label: 'Issue ward requests', primary: true }, { to: '/stores?tab=stock', label: 'Stock and suggested orders' }] },
    { type: 'list', title: 'Running low', items: risk.map((x) => ({ title: x.name, sub: `${x.stock} ${x.unit}s left`, severity: 'high', link: '/stores?tab=stock' })), empty: 'Everything is above its reorder level.' },
  ];
}

async function hrView() {
  const [t, pend] = await Promise.all([
    one(`SELECT count(*) FILTER (WHERE status IN ('present','late'))::int AS present, count(*) FILTER (WHERE status='absent')::int AS absent, count(*) FILTER (WHERE status='leave')::int AS on_leave FROM attendance WHERE day=${T}`),
    many(`SELECT l.id, s.name, l.days, l.from_day, l.kind FROM leave_requests l JOIN staff s ON s.id=l.staff_id WHERE l.status='pending' ORDER BY l.from_day LIMIT 8`),
  ]);
  return [
    { type: 'kpis', items: [
      { label: 'On duty today', value: t.present, format: 'num' },
      { label: 'Absent', value: t.absent, format: 'num', tone: t.absent ? 'warn' : '' },
      { label: 'On leave', value: t.on_leave, format: 'num' },
      { label: 'Leave requests waiting', value: pend.length, format: 'num' },
    ] },
    { type: 'actions', items: [{ to: '/people', label: 'Nurses on duty by ward', primary: true }, { to: '/people?tab=leave', label: 'Leave requests' }] },
    { type: 'list', title: 'Leave to decide', items: pend.map((l) => ({ title: l.name, sub: `${l.kind} leave, ${l.days} ${l.days === 1 ? 'day' : 'days'}`, link: '/people?tab=leave' })), empty: 'No leave requests waiting.' },
  ];
}

async function accountsView() {
  const [due, dues] = await Promise.all([
    one(`SELECT COALESCE(sum(amount-paid),0)::bigint AS total, COALESCE(sum(amount-paid) FILTER (WHERE due_on < ${T}),0)::bigint AS overdue FROM grns WHERE paid < amount`),
    many(`SELECT g.grn_no, g.amount - g.paid AS due, to_char(g.due_on, 'DD Mon') AS due_s, g.due_on < ${T} AS late, v.name FROM grns g JOIN vendors v ON v.id=g.vendor_id WHERE g.paid < g.amount ORDER BY g.due_on LIMIT 8`),
  ]);
  const ins = await one(`SELECT COALESCE(sum(amount-paid),0)::bigint AS v FROM bills WHERE payer <> 'cash' AND paid < amount`);
  return [
    { type: 'kpis', items: [
      { label: 'Owed to vendors', value: Number(due.total), format: 'money' },
      { label: 'Overdue to vendors', value: Number(due.overdue), format: 'money', tone: Number(due.overdue) ? 'bad' : '' },
      { label: 'Owed by insurers', value: Number(ins.v), format: 'money' },
    ] },
    { type: 'actions', items: [{ to: '/accounts?tab=payables', label: 'Vendor bills to pay', primary: true }, { to: '/accounts', label: 'Overview' }, { to: '/accounts?tab=ledger', label: 'Ledger' }] },
    { type: 'list', title: 'Vendor bills by due date', items: dues.map((g) => ({ title: g.name, sub: `${g.grn_no} · ₹${Number(g.due).toLocaleString('en-IN')}`, meta: g.late ? `Overdue since ${g.due_s}` : `Due ${g.due_s}`, severity: g.late ? 'high' : null, link: '/accounts?tab=payables' })), empty: 'Every vendor bill is paid.' },
  ];
}

const VIEWS = { ceo, cfo, coo, md, doctor, nurse, cio, security, reception, admin, pharmacist, radiologist, stores: storesView, hr: hrView, accounts: accountsView };
const TITLES = {
  ceo: 'How the hospital is doing', cfo: 'Money in, money at risk', coo: 'How the hospital is running right now', md: 'Patient safety right now',
  doctor: 'Your patients today', nurse: 'Critical care right now', cio: 'Systems and sign-in security', security: 'Doors and restricted areas today',
  reception: 'Front office today', admin: 'System administration', pharmacist: 'Pharmacy today',
  radiologist: 'Radiology today', stores: 'Stores today', hr: 'People today', accounts: 'Accounts today',
  housekeeping: 'Beds today', technician: 'Laboratory today', ot: 'Theatres today', guard: 'Your shift',
};

export async function homeFor(user) {
  const fn = RICH_VIEWS[user.role] || VIEWS[user.role];
  if (!fn) return { title: 'Welcome', blocks: [] };
  const blocks = await fn(user);
  return { title: TITLES[user.role], blocks, layout: RICH.has(user.role) ? 3 : 2 };
}
