// Richer home screens for each role (the 13-role dashboard proposal), built only from the hospital's records.
// Block types are drawn by client/src/components/Blocks.jsx: kpis (tiles with an icon), gauge, line, donut, table,
// now (a "right now" list), measures, steps (rules-based "where to look first"), plus list / alerts / bars / actions.
// Targets are the same visible defaults as the COO screen (server/modules/ops.js TARGETS).
import { one, many } from '../db.js';
import { liveToday } from '../routes/command.js';
import { TARGETS } from '../modules/ops.js';
import { dateTime } from '../lib/time.js';

const D = `(now() AT TIME ZONE 'Asia/Kolkata')::date`;
const TS = (d) => `((${d})::timestamp AT TIME ZONE 'Asia/Kolkata')`;
const TODAY = TS(D);
const CC = `('icu','hdu','picu','nicu')`;
const SEV = `CASE a.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END`;
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const hm = (d) => dateTime(d).split(', ')[1];
const ch = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);

// A count (or sum) per IST day for the last n days, today last, with empty days as zero.
async function daily(n, from, ts, where = 'TRUE', agg = 'count(*)') {
  const rows = await many(`
    SELECT to_char(g.d, 'DD Mon') AS label, g.d = ${D} AS today, COALESCE(x.v, 0)::float AS value
      FROM generate_series(${D} - ${n - 1}, ${D}, interval '1 day') g(d)
      LEFT JOIN (SELECT (${ts} AT TIME ZONE 'Asia/Kolkata')::date AS d, ${agg} AS v FROM ${from}
                  WHERE ${ts} >= ${TS(`${D} - ${n - 1}`)} AND ${where} GROUP BY 1) x ON x.d = g.d::date
     ORDER BY g.d`);
  return rows.map((r) => ({ label: r.today ? 'Today' : r.label, value: Math.round(r.value * 10) / 10 }));
}

async function alertsFor(user, where, limit = 5) {
  const rows = await many(`SELECT a.id, a.rule, a.severity, a.category, a.title, a.explanation, a.why, a.action, a.patient_id, a.status, a.created_at,
                                  a.ack_at, a.ack_by, a.escalated, p.name AS patient_name
                             FROM alerts a LEFT JOIN patients p ON p.id=a.patient_id WHERE ${where} ORDER BY ${SEV}, a.created_at DESC LIMIT ${limit}`);
  const total = (await one(`SELECT count(*)::int AS n FROM alerts a WHERE ${where}`)).n;
  return { rows, total };
}

// ---------- Medical director: clinical quality and safety ----------
async function md(user) {
  const [live, sev, esc, byDept, ack, news, readmit, los, alertDays, mortality] = await Promise.all([
    liveToday(),
    one(`SELECT count(*) FILTER (WHERE severity='critical')::int AS critical, count(*) FILTER (WHERE severity='high')::int AS high,
                count(*) FILTER (WHERE severity='medium')::int AS medium, count(*) FILTER (WHERE severity NOT IN ('critical','high','medium'))::int AS low
           FROM alerts WHERE category='clinical' AND status IN ('open','acknowledged')`),
    alertsFor(user, `a.category='clinical' AND a.status='open' AND a.escalated`, 4),
    many(`SELECT d.name, count(DISTINCT adm.id)::int AS inpatients,
                 count(DISTINCT a.id) FILTER (WHERE a.status IN ('open','acknowledged'))::int AS alerts,
                 count(DISTINCT a.patient_id) FILTER (WHERE a.rule='vitals.news2' AND a.status IN ('open','acknowledged'))::int AS worse
            FROM admissions adm JOIN departments d ON d.id=adm.department_id
            LEFT JOIN alerts a ON a.patient_id=adm.patient_id AND a.category='clinical'
           WHERE adm.status='admitted' GROUP BY d.name ORDER BY alerts DESC, inpatients DESC LIMIT 12`),
    one(`SELECT round(avg(extract(epoch FROM ack_at - created_at)/60) FILTER (WHERE ack_at IS NOT NULL))::int AS mins,
                count(*) FILTER (WHERE NOT escalated)::float / nullif(count(*),0) AS in_time
           FROM alerts WHERE category='clinical' AND created_at >= now() - interval '7 days' AND created_at < now() - interval '15 minutes'`),
    one(`SELECT count(DISTINCT patient_id)::int AS n FROM alerts WHERE rule='vitals.news2' AND status IN ('open','acknowledged')`),
    one(`SELECT count(*) FILTER (WHERE EXISTS (SELECT 1 FROM admissions b WHERE b.patient_id=a.patient_id AND b.admitted_at > a.discharged_at AND b.admitted_at <= a.discharged_at + interval '30 days'))::float
                / nullif(count(*),0) AS rate, count(*)::int AS n
           FROM admissions a WHERE a.discharged_at >= now() - interval '60 days' AND a.discharged_at < now() - interval '30 days'`),
    one(`SELECT round(avg(extract(epoch FROM discharged_at - admitted_at)/86400)::numeric, 1)::float AS days FROM admissions WHERE discharged_at >= now() - interval '30 days'`),
    daily(14, 'alerts', 'created_at', `category='clinical' AND severity IN ('critical','high')`),
    one(`SELECT count(*)::int AS n FROM events WHERE type='patient.died' AND created_at >= now() - interval '30 days'`),
  ]);
  const crit = await alertsFor(user, `a.category='clinical' AND a.status IN ('open','acknowledged') AND a.severity IN ('critical','high')`, 5);
  const ccPct = pct(live.icu_occupied, live.icu_total);
  const inTime = ack.in_time == null ? null : Math.round(ack.in_time * 1000) / 10;
  const steps = [];
  if (esc.total) steps.push({ text: `${esc.total} patient alert${esc.total > 1 ? 's were' : ' was'} not answered in time and moved up. Check who is covering those wards.`, link: '/alerts?category=clinical' });
  if (news.n) steps.push({ text: `${news.n} patient${news.n > 1 ? 's have' : ' has'} an early-warning score alert open. Make sure each has a senior review.`, link: '/alerts?category=clinical' });
  if (ccPct >= 95) steps.push({ text: `Critical care is ${ccPct}% full. Review who can step down so a deteriorating patient can be moved up.`, link: '/patients?scope=inpatients' });
  if (live.er_red_waiting) steps.push({ text: `${live.er_red_waiting} red-triage patient${live.er_red_waiting > 1 ? 's are' : ' is'} waiting in emergency.`, link: '/command' });
  const top = byDept[0];
  if (top?.alerts >= 3) steps.push({ text: `${top.name} has the most open patient alerts (${top.alerts}). A quick look with the unit head may help.`, link: '/alerts?category=clinical' });
  return [
    { type: 'kpis', items: [
      { icon: 'Siren', label: 'Critical alerts', value: sev.critical, tone: sev.critical ? 'bad' : '', note: 'Open or being handled', link: '/alerts?category=clinical' },
      { icon: 'TriangleAlert', label: 'High-priority alerts', value: sev.high, note: 'Open or being handled' },
      { icon: 'TimerOff', label: 'Not answered in time', value: esc.total, tone: esc.total ? 'bad' : '', note: 'Moved up to a senior' },
      { icon: 'HeartPulse', label: 'Patients getting worse', value: news.n, note: 'Early-warning alerts' },
      { icon: 'BedDouble', label: 'Critical care beds', value: `${live.icu_occupied}/${live.icu_total}`, note: `${ccPct}% in use` },
      { icon: 'Ambulance', label: 'Red triage waiting', value: live.er_red_waiting, tone: live.er_red_waiting ? 'bad' : '', note: `${live.er_today} emergency arrivals today` },
    ] },
    { type: 'alerts', title: 'Patients who need attention', span: 2, items: crit.rows, more: crit.total > crit.rows.length ? { to: '/alerts?category=clinical', label: `All ${crit.total}` } : null, empty: 'No critical or high-priority patient alerts are open.' },
    { type: 'donut', title: 'Open patient alerts', items: [{ label: 'Critical', value: sev.critical, color: 'red' }, { label: 'High', value: sev.high, color: 'amber' }, { label: 'Medium', value: sev.medium, color: 'blue' }, { label: 'Low', value: sev.low, color: 'grey' }], centerLabel: 'open', more: { to: '/alerts?category=clinical', label: 'All' } },
    { type: 'line', title: 'Critical and high alerts, last 14 days', series: { a: { label: 'Alerts raised', points: alertDays, color: 'red' } } },
    { type: 'table', title: 'Departments: inpatients and alerts', note: 'Admitted patients now, with their open patient alerts and early-warning alerts.', span: 1,
      cols: [{ label: 'Department' }, { label: 'Inpatients', right: true }, { label: 'Open alerts', right: true }, { label: 'Getting worse', right: true }],
      rows: byDept.map((r) => ({ cells: [r.name, r.inpatients, r.alerts, r.worse], tone: [null, null, r.alerts >= 3 ? 'warn' : null, r.worse ? 'bad' : null] })) },
    { type: 'measures', title: 'Quality measures', note: 'Answer time and in-time share are for patient alerts in the last 7 days. Readmission counts discharges 30–60 days ago that came back within 30 days. Infection surveillance needs a lab culture feed, which is not connected yet.',
      items: [
        { icon: 'Timer', label: 'Average time to answer an alert', value: ack.mins == null ? null : `${ack.mins} min`, sub: 'last 7 days' },
        { icon: 'ShieldCheck', label: 'Alerts answered in time', value: inTime == null ? null : `${inTime}%`, bad: inTime != null && inTime < 80, sub: 'not moved up' },
        { icon: 'RotateCcw', label: 'Back within 30 days', value: readmit.rate == null ? null : `${Math.round(readmit.rate * 1000) / 10}%`, sub: `${readmit.n} discharges` },
        { icon: 'CalendarDays', label: 'Average length of stay', value: los.days == null ? null : `${los.days} days`, sub: 'last 30 days' },
      ] },
    { type: 'steps', items: steps.slice(0, 5) },
    { type: 'list', title: 'Not answered in time', items: esc.rows.map((a) => ({ title: a.title, sub: a.patient_name, at: a.created_at, severity: a.severity, link: a.patient_id ? `/patients/${a.patient_id}` : '/alerts' })), empty: 'Every patient alert has been answered in time.' },
  ];
}

// ---------- Doctor (consultant): worklist, results, clinic ----------
async function doctor(user) {
  const sid = user.staffId;
  const [mine, clinic, alerts, abnormal, visits14, scans, wards] = await Promise.all([
    many(`SELECT p.id, p.name, b.code AS bed, w.name AS ward, a.diagnosis, a.admitted_at, a.discharge_ordered_at,
                 (SELECT news2 FROM vitals v WHERE v.patient_id=p.id AND v.news2 IS NOT NULL ORDER BY recorded_at DESC LIMIT 1) AS news2,
                 (SELECT count(*) FROM alerts x WHERE x.patient_id=p.id AND x.status IN ('open','acknowledged'))::int AS alerts
            FROM admissions a JOIN patients p ON p.id=a.patient_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
           WHERE a.status='admitted' AND a.doctor_id=$1 ORDER BY a.admitted_at DESC`, [sid]),
    many(`SELECT v.token_no, v.status, v.visit_at, v.reason, v.late_minutes, p.id, p.name FROM op_visits v JOIN patients p ON p.id=v.patient_id
           WHERE v.doctor_id=$1 AND v.visit_at >= ${TODAY} AND v.status NOT IN ('cancelled') ORDER BY v.visit_at`, [sid]),
    alertsFor(user, `a.status IN ('open','acknowledged') AND (a.route_staff_id=${Number(sid) || 0} OR a.patient_id IN (SELECT patient_id FROM admissions WHERE status='admitted' AND doctor_id=${Number(sid) || 0}))`, 5),
    many(`SELECT l.test_name, l.value, l.unit, l.flag, l.resulted_at, p.id, p.name FROM lab_results l JOIN admissions a ON a.patient_id=l.patient_id AND a.status='admitted'
           JOIN patients p ON p.id=l.patient_id WHERE a.doctor_id=$1 AND l.flag IN ('high','low','critical') AND l.resulted_at >= now() - interval '24 hours'
           ORDER BY (l.flag='critical') DESC, l.resulted_at DESC LIMIT 8`, [sid]),
    daily(14, 'op_visits', 'visit_at', `doctor_id=${Number(sid) || 0} AND status NOT IN ('cancelled','booked','no_show')`),
    many(`SELECT c.name, o.status, o.critical, o.impression, o.reported_at, p.id, p.name AS patient FROM imaging_orders o JOIN imaging_catalogue c ON c.code=o.code JOIN patients p ON p.id=o.patient_id
           WHERE o.ordering_doctor_id=$1 AND o.ordered_at >= now() - interval '48 hours' ORDER BY o.critical DESC, o.reported_at DESC NULLS LAST LIMIT 6`, [sid]),
    many(`SELECT COALESCE(w.kind,'none') AS kind, count(*)::int AS n FROM admissions a LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id WHERE a.status='admitted' AND a.doctor_id=$1 GROUP BY 1`, [sid]),
  ]);
  const waiting = clinic.filter((v) => v.status === 'waiting' || v.status === 'booked');
  const seen = clinic.filter((v) => v.status === 'done').length;
  const sick = mine.filter((p) => p.news2 >= 5);
  const disc = mine.filter((p) => p.discharge_ordered_at);
  const cc = wards.filter((w) => ['icu', 'hdu', 'picu', 'nicu'].includes(w.kind)).reduce((n, w) => n + w.n, 0);
  const steps = [];
  const critLab = abnormal.filter((l) => l.flag === 'critical');
  const critAlert = alerts.rows.find((a) => a.severity === 'critical' && a.status === 'open');
  if (critAlert) steps.push({ text: `Critical alert not yet acknowledged: ${critAlert.title}.`, link: critAlert.patient_id ? `/patients/${critAlert.patient_id}` : '/alerts' });
  if (critLab.length) steps.push({ text: `${critLab.length} critical lab result${critLab.length > 1 ? 's' : ''} for your patients in the last day, starting with ${critLab[0].name} (${critLab[0].test_name}).`, link: `/patients/${critLab[0].id}` });
  const other = abnormal.length - critLab.length;
  if (other) steps.push({ text: `${other} abnormal result${other > 1 ? 's' : ''} for your inpatients in the last day. Review on the round.`, link: `/patients/${abnormal.find((l) => l.flag !== 'critical').id}` });
  if (sick.length) steps.push({ text: `${sick.length} of your inpatients ${sick.length > 1 ? 'have' : 'has'} an early-warning score of 5 or more: ${sick.slice(0, 3).map((p) => p.name).join(', ')}.`, link: `/patients/${sick[0].id}` });
  const critScan = scans.filter((s) => s.critical);
  if (critScan.length) steps.push({ text: `A scan you ordered has a critical finding: ${critScan[0].name} for ${critScan[0].patient}.`, link: `/patients/${critScan[0].id}` });
  if (waiting.length) steps.push({ text: `${waiting.length} patient${waiting.length > 1 ? 's are' : ' is'} waiting or booked for your clinic today.`, link: '/clinic' });
  if (disc.length) steps.push({ text: `${disc.length} discharge${disc.length > 1 ? 's' : ''} planned; the summary and medicines go out once you sign.`, link: `/patients/${disc[0].id}` });
  return [
    { type: 'kpis', items: [
      { icon: 'BedDouble', label: 'My inpatients', value: mine.length, note: `${cc} in critical care`, link: '/patients?scope=inpatients' },
      { icon: 'HeartPulse', label: 'Early warning 5+', value: sick.length, tone: sick.length ? 'bad' : '', note: 'Latest vitals' },
      { icon: 'Stethoscope', label: 'Clinic today', value: clinic.length, note: `${seen} seen · ${waiting.length} to come`, link: '/clinic' },
      { icon: 'FlaskConical', label: 'Abnormal results', value: abnormal.length, tone: critLab.length ? 'bad' : '', note: `${critLab.length} critical · last 24 h` },
      { icon: 'ScanLine', label: 'My scans, 48 h', value: scans.length, note: `${scans.filter((s) => s.status === 'reported').length} reported`, tone: critScan.length ? 'bad' : '' },
      { icon: 'Bell', label: 'My open alerts', value: alerts.total, tone: alerts.rows.some((a) => a.severity === 'critical') ? 'bad' : '' },
    ] },
    { type: 'table', title: 'My inpatients', span: 2, note: 'Highest early-warning score first, from the latest vitals.',
      cols: [{ label: 'Patient' }, { label: 'Ward and bed' }, { label: 'Diagnosis' }, { label: 'Early warning', right: true }, { label: 'Alerts', right: true }],
      rows: mine.sort((a, b) => (b.news2 ?? -1) - (a.news2 ?? -1)).slice(0, 14).map((p) => ({ link: `/patients/${p.id}`, cells: [p.name, `${p.ward || 'No bed'}${p.bed ? `, ${p.bed}` : ''}`, p.diagnosis || '—', p.news2 ?? '—', p.alerts], tone: [null, null, null, p.news2 >= 7 ? 'bad' : p.news2 >= 5 ? 'warn' : null, p.alerts ? 'warn' : null] })),
      empty: 'You have no admitted patients.' },
    { type: 'steps', items: steps.slice(0, 5) },
    { type: 'alerts', title: 'My alerts', items: alerts.rows, more: alerts.total > alerts.rows.length ? { to: '/alerts', label: `All ${alerts.total}` } : null, empty: 'None of your patients has an open alert.' },
    { type: 'list', title: 'Abnormal results, last 24 hours', items: abnormal.map((l) => ({ title: `${l.test_name} ${l.value}${l.unit ? ` ${l.unit}` : ''}`, sub: l.name, at: l.resulted_at, severity: l.flag === 'critical' ? 'critical' : 'high', link: `/patients/${l.id}` })), empty: 'No abnormal results for your patients.' },
    { type: 'line', title: 'My outpatients, last 14 days', series: { v: { label: 'Seen', points: visits14 } } },
    { type: 'list', title: 'My clinic queue', items: clinic.filter((v) => v.status === 'waiting' || v.status === 'in_consult' || v.status === 'booked').slice(0, 8).map((v) => ({
      title: `Token ${v.token_no} · ${v.name}`, sub: v.reason || '', meta: v.status === 'in_consult' ? 'With you now' : v.status === 'booked' ? (v.late_minutes ? `Running ${v.late_minutes} min late` : 'Booked') : `Waiting since ${hm(v.visit_at)}`, link: `/patients/${v.id}` })), more: { to: '/clinic', label: 'Open clinic' }, empty: 'Nobody is waiting for you.' },
    { type: 'list', title: 'Scans I ordered, 48 hours', items: scans.map((s) => ({ title: s.name, sub: `${s.patient}${s.impression ? ` · ${s.impression}` : ''}`, meta: s.status === 'reported' ? 'Reported' : 'Waiting', severity: s.critical ? 'critical' : null, link: `/patients/${s.id}` })), empty: 'No scans ordered in the last 48 hours.' },
  ];
}

// ---------- Nurse in charge (critical care) ----------
async function nurse(user) {
  const [wards, sickest, alerts, overdue, meds, staff, cleaning] = await Promise.all([
    many(`SELECT w.id, w.name, count(b.id)::int AS beds, count(b.id) FILTER (WHERE b.status='occupied')::int AS occupied, count(b.id) FILTER (WHERE b.status='vacant')::int AS free,
                 (SELECT count(*) FROM hr_profiles h JOIN attendance t ON t.staff_id=h.staff_id AND t.day=${D} JOIN staff s ON s.id=h.staff_id
                   WHERE h.ward_id=w.id AND s.role_code='nurse' AND t.status IN ('present','late'))::int AS nurses
            FROM wards w JOIN beds b ON b.ward_id=w.id WHERE w.kind IN ${CC} GROUP BY w.id ORDER BY w.name`),
    many(`SELECT * FROM (SELECT DISTINCT ON (p.id) p.id, p.name, b.code AS bed, w.name AS ward, v.news2, v.recorded_at
            FROM admissions a JOIN patients p ON p.id=a.patient_id JOIN beds b ON b.id=a.bed_id JOIN wards w ON w.id=b.ward_id JOIN vitals v ON v.patient_id=p.id
           WHERE a.status='admitted' AND w.kind IN ${CC} AND v.news2 IS NOT NULL ORDER BY p.id, v.recorded_at DESC) x ORDER BY news2 DESC, recorded_at LIMIT 8`),
    alertsFor(user, `a.category='clinical' AND a.status IN ('open','acknowledged') AND a.severity IN ('critical','high') AND EXISTS (SELECT 1 FROM admissions x JOIN beds b ON b.id=x.bed_id JOIN wards w ON w.id=b.ward_id WHERE x.patient_id=a.patient_id AND x.status='admitted' AND w.kind IN ${CC})`, 5),
    many(`SELECT p.id, p.name, w.name AS ward, b.code AS bed, (SELECT max(recorded_at) FROM vitals v WHERE v.patient_id=p.id) AS last
            FROM admissions a JOIN patients p ON p.id=a.patient_id JOIN beds b ON b.id=a.bed_id JOIN wards w ON w.id=b.ward_id
           WHERE a.status='admitted' AND w.kind IN ${CC} AND COALESCE((SELECT max(recorded_at) FROM vitals v WHERE v.patient_id=p.id), 'epoch') < now() - interval '2 hours'
           ORDER BY last NULLS FIRST LIMIT 8`),
    one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE jsonb_array_length(m.warnings) > 0)::int AS warned FROM medication_orders m
            JOIN admissions a ON a.id=m.admission_id JOIN beds b ON b.id=a.bed_id JOIN wards w ON w.id=b.ward_id WHERE m.status='pending' AND w.kind IN ${CC}`),
    one(`SELECT count(*) FILTER (WHERE t.status IN ('present','late'))::int AS on, count(*) FILTER (WHERE t.status='late')::int AS late,
                count(*) FILTER (WHERE t.status='absent')::int AS absent, count(*) FILTER (WHERE t.status='leave')::int AS leave
           FROM hr_profiles h JOIN attendance t ON t.staff_id=h.staff_id AND t.day=${D} JOIN staff s ON s.id=h.staff_id JOIN wards w ON w.id=h.ward_id
          WHERE s.role_code='nurse' AND w.kind IN ${CC} AND t.status <> 'off'`),
    one(`SELECT count(*)::int AS n FROM beds b JOIN wards w ON w.id=b.ward_id WHERE b.status='cleaning' AND w.kind IN ${CC}`),
  ]);
  const occ = wards.reduce((n, w) => n + w.occupied, 0);
  const beds = wards.reduce((n, w) => n + w.beds, 0);
  const free = wards.reduce((n, w) => n + w.free, 0);
  const worse = sickest.filter((p) => p.news2 >= 5).length;
  const thin = wards.filter((w) => w.occupied && w.nurses / w.occupied < 0.5);
  const steps = [];
  const top = sickest[0];
  if (top && top.news2 >= 7) steps.push({ text: `${top.name} (${top.ward}, bed ${top.bed}) has an early-warning score of ${top.news2}. See them first.`, link: `/patients/${top.id}` });
  if (overdue.length) steps.push({ text: `${overdue.length} critical-care patient${overdue.length > 1 ? 's have' : ' has'} no vitals in the last 2 hours.`, link: `/patients/${overdue[0].id}` });
  if (meds.warned) steps.push({ text: `${meds.warned} medicine order${meds.warned > 1 ? 's' : ''} for critical care carry an overridden warning. Check before giving.`, link: '/pharmacy' });
  if (thin.length) steps.push({ text: `Fewest nurses for the patients: ${thin.slice(0, 2).map((w) => `${w.name} (${w.nurses} on duty for ${w.occupied})`).join('; ')}. Ask for float cover.`, link: '/people' });
  if (free <= 2) steps.push({ text: `Only ${free} critical-care bed${free === 1 ? '' : 's'} free${cleaning.n ? `, ${cleaning.n} being cleaned` : ''}. Plan step-downs.`, link: '/patients?scope=inpatients' });
  return [
    { type: 'kpis', items: [
      { icon: 'BedDouble', label: 'Critical-care patients', value: occ, note: `${beds} beds · ${pct(occ, beds)}% full` },
      { icon: 'BedSingle', label: 'Beds free', value: free, tone: free < 3 ? 'warn' : '', note: `${cleaning.n} being cleaned` },
      { icon: 'HeartPulse', label: 'Early warning 5+', value: worse, tone: worse ? 'bad' : '', note: 'Latest vitals' },
      { icon: 'Timer', label: 'Vitals overdue', value: overdue.length, tone: overdue.length ? 'warn' : '', note: 'None in 2 hours' },
      { icon: 'Pill', label: 'Medicines pending', value: meds.n, note: `${meds.warned} with a warning`, tone: meds.warned ? 'warn' : '' },
      { icon: 'Users', label: 'Nurses on duty', value: staff.on, note: `${staff.absent} absent · ${staff.leave} on leave` },
    ] },
    { type: 'table', title: 'Critical care by unit', span: 2, note: 'Nurses are those rostered to the unit and present today (all shifts).',
      cols: [{ label: 'Unit' }, { label: 'Beds', right: true }, { label: 'Patients', right: true }, { label: 'Free', right: true }, { label: 'Nurses today', right: true }, { label: 'Occupancy', bar: true }],
      rows: wards.map((w) => ({ cells: [w.name, w.beds, w.occupied, w.free, w.nurses, pct(w.occupied, w.beds)], tone: [null, null, null, w.free === 0 ? 'bad' : null, w.occupied && w.nurses / w.occupied < 0.5 ? 'warn' : null] })) },
    { type: 'steps', items: steps.slice(0, 5) },
    { type: 'list', title: 'Highest early-warning scores', items: sickest.map((p) => ({ title: p.name, meta: `${p.ward}, bed ${p.bed}`, sub: `Score ${p.news2} at ${hm(p.recorded_at)}`, severity: p.news2 >= 7 ? 'critical' : p.news2 >= 5 ? 'high' : null, link: `/patients/${p.id}` })), empty: 'No vitals recorded yet.' },
    { type: 'alerts', title: 'Critical care alerts', items: alerts.rows, more: alerts.total > alerts.rows.length ? { to: '/alerts', label: `All ${alerts.total}` } : null, empty: 'No critical or high alerts in critical care.' },
    { type: 'donut', title: 'Critical-care nurses today', items: [{ label: 'On time', value: staff.on - staff.late, color: 'green' }, { label: 'Late', value: staff.late, color: 'amber' }, { label: 'Absent', value: staff.absent, color: 'red' }, { label: 'On leave', value: staff.leave, color: 'grey' }], center: staff.on, centerLabel: 'on duty' },
    { type: 'list', title: 'Vitals overdue', items: overdue.map((p) => ({ title: p.name, meta: `${p.ward}, bed ${p.bed}`, sub: p.last ? `Last at ${hm(p.last)}` : 'No vitals yet', severity: 'high', link: `/patients/${p.id}` })), empty: 'Every critical-care patient has vitals in the last 2 hours.' },
  ];
}

// ---------- CIO: systems, integrations and sign-in security ----------
async function cio(user) {
  const [failedToday, signins, users, evs, modules, nfail, sec, signDays, evHours, last] = await Promise.all([
    many(`SELECT detail->>'username' AS username, count(*)::int AS n, max(at) AS last FROM audit_log WHERE action='auth.login_failed' AND at >= ${TODAY} GROUP BY 1 ORDER BY n DESC LIMIT 8`),
    one(`SELECT count(*)::int AS n, count(DISTINCT user_id)::int AS people FROM audit_log WHERE action='auth.login' AND at >= ${TODAY}`),
    one(`SELECT count(*) FILTER (WHERE active)::int AS active, count(*)::int AS total, count(*) FILTER (WHERE active AND (last_login IS NULL OR last_login < now() - interval '60 days'))::int AS dormant FROM users`),
    one(`SELECT count(*)::int AS n FROM events WHERE created_at >= ${TODAY}`),
    many(`SELECT module, count(*) FILTER (WHERE created_at >= now() - interval '1 hour')::int AS hour, count(*)::int AS today, max(created_at) AS last
            FROM events WHERE created_at >= ${TODAY} GROUP BY module ORDER BY last DESC`),
    one(`SELECT count(*)::int AS n FROM notification_failures WHERE at > now() - interval '7 days'`),
    alertsFor(user, `a.category='security' AND a.status IN ('open','acknowledged')`, 4),
    daily(14, 'audit_log', 'at', `action='auth.login_failed'`),
    many(`SELECT to_char(g.h, 'HH24:00') AS label, COALESCE(x.n, 0)::int AS value FROM generate_series(date_trunc('hour', (now() AT TIME ZONE 'Asia/Kolkata')) - interval '11 hours', date_trunc('hour', (now() AT TIME ZONE 'Asia/Kolkata')), interval '1 hour') g(h)
            LEFT JOIN (SELECT date_trunc('hour', created_at AT TIME ZONE 'Asia/Kolkata') AS h, count(*) AS n FROM events WHERE created_at >= now() - interval '12 hours' GROUP BY 1) x ON x.h=g.h ORDER BY g.h`),
    one(`SELECT max(created_at) AS at FROM events`),
  ]);
  const totalFailed = failedToday.reduce((n, f) => n + f.n, 0);
  const lag = last?.at ? Math.round((Date.now() - new Date(last.at).getTime()) / 1000) : null;
  const quiet = modules.filter((m) => (Date.now() - new Date(m.last).getTime()) / 60000 > 30);
  const evPts = evHours;
  const steps = [];
  const repeat = failedToday.filter((f) => f.n >= 3);
  if (repeat.length) steps.push({ text: `${repeat.length} username${repeat.length > 1 ? 's have' : ' has'} 3 or more failed sign-ins today (${repeat.slice(0, 3).map((f) => f.username).join(', ')}). Check for guessing.`, link: '/audit' });
  if (nfail.n) steps.push({ text: `${nfail.n} notification${nfail.n > 1 ? 's' : ''} failed after every retry in the last 7 days. Check the messaging gateway.`, link: '/audit' });
  if (quiet.length) steps.push({ text: `${quiet.map((m) => m.module).slice(0, 3).join(', ')} ${quiet.length > 1 ? 'have' : 'has'} sent nothing for over 30 minutes today.`, link: '/audit' });
  if (users.dormant) steps.push({ text: `${users.dormant} active account${users.dormant > 1 ? 's have' : ' has'} not signed in for 60 days. Review and disable.`, link: '/users' });
  if (sec.total) steps.push({ text: `${sec.total} security alert${sec.total > 1 ? 's are' : ' is'} open.`, link: '/alerts?category=security' });
  return [
    { type: 'kpis', items: [
      { icon: 'Activity', label: 'Events today', value: evs.n, note: lag == null ? 'None yet' : `Last ${lag < 60 ? `${lag} s` : `${Math.round(lag / 60)} min`} ago` },
      { icon: 'Plug', label: 'Systems sending', value: modules.length, note: `${quiet.length} quiet for 30 min`, tone: quiet.length ? 'warn' : '' },
      { icon: 'LogIn', label: 'Sign-ins today', value: signins.n, note: `${signins.people} people` },
      { icon: 'ShieldAlert', label: 'Failed sign-ins', value: totalFailed, tone: repeat.length ? 'warn' : '', note: `${failedToday.length} usernames` },
      { icon: 'MailWarning', label: 'Notification failures', value: nfail.n, tone: nfail.n ? 'warn' : '', note: 'Last 7 days' },
      { icon: 'UserX', label: 'Dormant accounts', value: users.dormant, note: `${users.active} active of ${users.total}` },
    ] },
    { type: 'table', title: 'Integration health', span: 2, note: 'Every module writes to the event stream. "Quiet" means nothing received for 30 minutes. Uptime and disaster-recovery checks need the hosting monitor, which is not connected yet.',
      cols: [{ label: 'System' }, { label: 'Last hour', right: true }, { label: 'Today', right: true }, { label: 'Last received', right: true }],
      rows: modules.map((m) => { const mins = Math.round((Date.now() - new Date(m.last).getTime()) / 60000); return { cells: [m.module, m.hour, m.today, mins < 1 ? 'Just now' : `${mins} min ago`], tone: [null, null, null, mins > 30 ? 'warn' : null] }; }) },
    { type: 'steps', items: steps.slice(0, 5) },
    { type: 'line', title: 'Activity, last 12 hours', series: { e: { label: 'Events per hour', points: evPts } } },
    { type: 'line', title: 'Failed sign-ins, last 14 days', series: { f: { label: 'Failed sign-ins', points: signDays, color: 'red' } } },
    { type: 'list', title: 'Failed sign-ins today', items: failedToday.map((f) => ({ title: f.username || 'Unknown', sub: `${f.n} failed ${f.n === 1 ? 'attempt' : 'attempts'}`, meta: `Last at ${hm(f.last)}`, severity: f.n >= 3 ? 'high' : null, link: '/audit' })), empty: 'No failed sign-ins today.' },
    { type: 'alerts', title: 'Security alerts', items: sec.rows, more: sec.total > sec.rows.length ? { to: '/alerts?category=security', label: `All ${sec.total}` } : null, empty: 'No security alerts are open.' },
  ];
}

// ---------- Security supervisor: doors, restricted areas, incidents ----------
async function security(user) {
  const [counts, prev, recent, byZone, sec, days, people] = await Promise.all([
    one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE result='denied')::int AS denied, count(*) FILTER (WHERE result='held_open')::int AS held,
                count(*) FILTER (WHERE result='forced')::int AS forced, count(*) FILTER (WHERE result='granted')::int AS granted FROM door_events WHERE at >= ${TODAY}`),
    one(`SELECT count(*) FILTER (WHERE result <> 'granted')::int AS n FROM door_events WHERE at >= ${TODAY} - interval '1 day' AND at < now() - interval '1 day'`),
    many(`SELECT e.result, e.at, e.reason, z.name AS zone, s.name AS staff FROM door_events e JOIN access_zones z ON z.id=e.zone_id LEFT JOIN staff s ON s.id=e.staff_id
           WHERE e.result <> 'granted' ORDER BY e.at DESC LIMIT 8`),
    many(`SELECT z.name, z.level, count(*)::int AS total, count(*) FILTER (WHERE e.result <> 'granted')::int AS exc, count(*) FILTER (WHERE e.result='forced')::int AS forced, max(e.at) FILTER (WHERE e.result <> 'granted') AS last
            FROM door_events e JOIN access_zones z ON z.id=e.zone_id WHERE e.at >= ${TODAY} GROUP BY z.id ORDER BY exc DESC, total DESC LIMIT 12`),
    alertsFor(user, `a.category='security' AND a.status IN ('open','acknowledged')`, 5),
    daily(14, 'door_events', 'at', `result <> 'granted'`),
    many(`SELECT s.name, count(*)::int AS n FROM door_events e JOIN staff s ON s.id=e.staff_id WHERE e.result='denied' AND e.at >= now() - interval '7 days' GROUP BY s.name HAVING count(*) >= 2 ORDER BY n DESC LIMIT 5`),
  ]);
  const exc = counts.denied + counts.held + counts.forced;
  const LABEL = { denied: 'Entry refused', held_open: 'Door held open', forced: 'Door forced open' };
  const steps = [];
  if (counts.forced) steps.push({ text: `${counts.forced} door${counts.forced > 1 ? 's were' : ' was'} forced open today. Send a guard and review the camera for each.`, link: '/access' });
  if (people.length) steps.push({ text: `${people.length} staff member${people.length > 1 ? 's were' : ' was'} refused entry 2 or more times this week (${people.slice(0, 2).map((p) => p.name).join(', ')}). Check their access or speak to them.`, link: '/access' });
  const hot = byZone.find((z) => z.exc >= 3);
  if (hot) steps.push({ text: `${hot.name} has the most exceptions today (${hot.exc}).`, link: '/access' });
  if (counts.held) steps.push({ text: `${counts.held} door${counts.held > 1 ? 's were' : ' was'} held open. Remind staff on those floors.`, link: '/access' });
  if (sec.total) steps.push({ text: `${sec.total} security alert${sec.total > 1 ? 's are' : ' is'} open.`, link: '/alerts?category=security' });
  return [
    { type: 'kpis', items: [
      { icon: 'DoorOpen', label: 'Door events today', value: counts.total, note: `${counts.granted} normal entries` },
      { icon: 'ShieldAlert', label: 'Exceptions today', value: exc, tone: exc ? 'warn' : '', change: ch(exc, prev.n), goodUp: false, vs: 'vs yesterday' },
      { icon: 'Ban', label: 'Entries refused', value: counts.denied },
      { icon: 'DoorClosed', label: 'Doors held open', value: counts.held },
      { icon: 'Siren', label: 'Doors forced', value: counts.forced, tone: counts.forced ? 'bad' : '' },
      { icon: 'Bell', label: 'Security alerts open', value: sec.total, tone: sec.total ? 'warn' : '', link: '/alerts?category=security' },
    ] },
    { type: 'alerts', title: 'Security alerts', span: 2, items: sec.rows, more: sec.total > sec.rows.length ? { to: '/alerts?category=security', label: `All ${sec.total}` } : null, empty: 'No security alerts are open.' },
    { type: 'donut', title: 'Exceptions today', items: [{ label: 'Entry refused', value: counts.denied, color: 'amber' }, { label: 'Held open', value: counts.held, color: 'blue' }, { label: 'Forced', value: counts.forced, color: 'red' }], centerLabel: 'exceptions' },
    { type: 'table', title: 'Zones today', span: 2, cols: [{ label: 'Zone' }, { label: 'Level' }, { label: 'Entries', right: true }, { label: 'Exceptions', right: true }, { label: 'Forced', right: true }, { label: 'Last exception', right: true }],
      rows: byZone.map((z) => ({ cells: [z.name, z.level, z.total, z.exc, z.forced, z.last ? hm(z.last) : '—'], tone: [null, null, null, z.exc >= 3 ? 'warn' : null, z.forced ? 'bad' : null] })), empty: 'No door events today.' },
    { type: 'steps', items: steps.slice(0, 5) },
    { type: 'line', title: 'Exceptions, last 14 days', series: { x: { label: 'Exceptions', points: days, color: 'amber' } } },
    { type: 'list', title: 'Latest door exceptions', items: recent.map((e) => ({ title: `${LABEL[e.result]} · ${e.zone}`, sub: e.staff || 'Unknown card', meta: dateTime(e.at), severity: e.result === 'forced' ? 'critical' : e.result === 'denied' ? 'high' : 'medium', link: '/access' })), empty: 'No door exceptions recorded.' },
    { type: 'list', title: 'Refused twice or more, 7 days', items: people.map((p) => ({ title: p.name, sub: `${p.n} refusals`, severity: 'medium', link: '/access' })), empty: 'Nobody was refused more than once this week.' },
  ];
}

// ---------- Front office: registration, tokens, waiting ----------
async function reception() {
  const [live, queue, sources, hours, planned, adm] = await Promise.all([
    liveToday(),
    many(`SELECT d.name, count(*) FILTER (WHERE v.status='waiting')::int AS waiting, count(*) FILTER (WHERE v.status='booked')::int AS booked,
                 count(*) FILTER (WHERE v.status='done')::int AS done, round(avg(extract(epoch FROM now() - v.visit_at)/60) FILTER (WHERE v.status='waiting'))::int AS wait,
                 count(DISTINCT v.doctor_id) FILTER (WHERE v.status IN ('waiting','in_consult'))::int AS doctors
            FROM op_visits v JOIN departments d ON d.id=v.department_id WHERE v.visit_at >= ${TODAY} AND v.status <> 'cancelled' GROUP BY d.name ORDER BY waiting DESC, booked DESC LIMIT 14`),
    many(`SELECT CASE WHEN source='app' THEN 'app' ELSE 'desk' END AS s, count(*)::int AS n FROM op_visits WHERE visit_at >= ${TODAY} AND status <> 'cancelled' GROUP BY 1`),
    many(`SELECT to_char(g.h, 'HH24:00') AS label, COALESCE(x.n,0)::int AS value
            FROM generate_series(date_trunc('day', (now() AT TIME ZONE 'Asia/Kolkata')) + interval '7 hours', date_trunc('hour', (now() AT TIME ZONE 'Asia/Kolkata')), interval '1 hour') g(h)
            LEFT JOIN (SELECT date_trunc('hour', visit_at AT TIME ZONE 'Asia/Kolkata') AS h, count(*) AS n FROM op_visits WHERE visit_at >= ${TODAY} AND status <> 'cancelled' GROUP BY 1) x ON x.h=g.h ORDER BY g.h`),
    many(`SELECT a.id, p.name, w.name AS ward, b.code AS bed, s.name AS doctor, a.discharge_ordered_at, a.final_bill_id FROM admissions a
            JOIN patients p ON p.id=a.patient_id JOIN staff s ON s.id=a.doctor_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
           WHERE a.status='admitted' AND a.discharge_ordered_at IS NOT NULL ORDER BY a.discharge_ordered_at LIMIT 8`),
    many(`SELECT p.id, p.name, a.admitted_at, w.name AS ward, b.code AS bed, d.name AS dept FROM admissions a JOIN patients p ON p.id=a.patient_id
            JOIN departments d ON d.id=a.department_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
           WHERE a.admitted_at >= ${TODAY} ORDER BY a.admitted_at DESC LIMIT 6`),
  ]);
  const app = sources.find((s) => s.s === 'app')?.n || 0;
  const desk = sources.find((s) => s.s === 'desk')?.n || 0;
  const late = await one(`SELECT count(*)::int AS n FROM op_visits WHERE visit_at >= ${TODAY} AND status='booked' AND late_minutes IS NOT NULL`);
  const longWait = queue.filter((q) => q.wait > TARGETS.opWait);
  const steps = [];
  if (longWait.length) steps.push({ text: `${longWait.slice(0, 3).map((q) => `${q.name} (${q.wait} min)`).join(', ')} ${longWait.length > 1 ? 'are' : 'is'} over the ${TARGETS.opWait}-minute wait. Tell the clinic coordinator.`, link: '/desk?tab=app' });
  const noBill = planned.filter((a) => !a.final_bill_id);
  if (noBill.length) steps.push({ text: `${noBill.length} planned discharge${noBill.length > 1 ? 's need' : ' needs'} a final bill.`, link: '/desk?tab=billing' });
  if (late.n) steps.push({ text: `${late.n} app patient${late.n > 1 ? 's said they are' : ' said they are'} running late. Their tokens are held for 30 minutes.`, link: '/desk?tab=app' });
  if (live.beds_vacant < 20) steps.push({ text: `Only ${live.beds_vacant} beds free. Check with the bed manager before promising an admission.`, link: '/desk?tab=admit' });
  return [
    { type: 'kpis', items: [
      { icon: 'UserPlus', label: 'Outpatients today', value: live.op_today, note: `${app} booked in the app` },
      { icon: 'Clock', label: 'Waiting now', value: live.op_waiting, note: `Average ${live.op_wait_min} min`, tone: live.op_wait_min > TARGETS.opWait ? 'warn' : '' },
      { icon: 'CalendarCheck', label: 'App tokens to arrive', value: queue.reduce((n, q) => n + q.booked, 0), note: `${late.n} running late` },
      { icon: 'LogIn', label: 'Admissions today', value: live.admissions_today },
      { icon: 'LogOut', label: 'Discharges today', value: live.discharges_today, note: `${planned.length} planned` },
      { icon: 'BedDouble', label: 'Beds free', value: live.beds_vacant, note: `${live.beds_cleaning} being cleaned`, tone: live.beds_vacant < 20 ? 'warn' : '' },
    ] },
    { type: 'actions', items: [{ to: '/desk?tab=register', label: 'Register a patient', primary: true }, { to: '/desk?tab=app', label: 'App bookings' }, { to: '/desk?tab=admit', label: 'Admit a patient' }, { to: '/desk?tab=billing', label: 'Billing and discharge' }] },
    { type: 'search' },
    { type: 'table', title: 'Outpatient queues by department', span: 2, note: `Waiting time is from registration for those still waiting. Amber when over ${TARGETS.opWait} minutes.`,
      cols: [{ label: 'Department' }, { label: 'Waiting', right: true }, { label: 'Average wait', right: true }, { label: 'App, to arrive', right: true }, { label: 'Seen', right: true }, { label: 'Doctors in clinic', right: true }],
      rows: queue.map((q) => ({ cells: [q.name, q.waiting, q.wait == null ? '—' : `${q.wait} min`, q.booked, q.done, q.doctors], tone: [null, null, q.wait > TARGETS.opWait ? 'warn' : null] })), empty: 'No outpatients yet today.' },
    { type: 'steps', items: steps.slice(0, 5) },
    { type: 'line', title: 'Registrations by hour, today', series: { r: { label: 'Registrations', points: hours } } },
    { type: 'donut', title: 'How patients came today', items: [{ label: 'Booked in the app', value: app, color: 'blue' }, { label: 'At the desk', value: desk, color: 'grey' }], centerLabel: 'outpatients' },
    { type: 'list', title: 'Discharges waiting for billing', items: planned.map((a) => ({ title: a.name, sub: `${a.ward || ''}${a.bed ? `, bed ${a.bed}` : ''} · ${a.doctor}`, meta: a.final_bill_id ? 'Bill raised' : 'Raise the final bill', at: a.discharge_ordered_at, severity: a.final_bill_id ? null : 'medium', link: `/desk?tab=billing&admission=${a.id}` })), empty: 'No discharges are waiting.' },
    { type: 'list', title: "Today's admissions", items: adm.map((a) => ({ title: a.name, sub: a.dept, meta: `${a.ward ? `${a.ward}, bed ${a.bed} · ` : ''}${hm(a.admitted_at)}`, link: `/patients/${a.id}` })), empty: 'No admissions yet today.' },
  ];
}

// ---------- System administrator: access, approvals, audit ----------
async function admin(user) {
  const [users, byRole, signins, failed, recent, changes, signDays, nfail, ops] = await Promise.all([
    one(`SELECT count(*) FILTER (WHERE active)::int AS active, count(*)::int AS total, count(*) FILTER (WHERE active AND (last_login IS NULL OR last_login < now() - interval '60 days'))::int AS dormant FROM users`),
    many(`SELECT r.name, count(u.id)::int AS n FROM users u JOIN roles r ON r.code=u.role_code WHERE u.active GROUP BY r.name ORDER BY n DESC`),
    one(`SELECT count(*)::int AS n FROM audit_log WHERE action='auth.login' AND at >= ${TODAY}`),
    one(`SELECT count(*)::int AS n FROM audit_log WHERE action='auth.login_failed' AND at >= ${TODAY}`),
    many(`SELECT at, username, action, entity FROM audit_log WHERE action NOT IN ('auth.login','patient.view') AND action NOT LIKE '%.view' ORDER BY id DESC LIMIT 10`),
    many(`SELECT at, username, action, detail FROM audit_log WHERE action LIKE 'user.%' OR action LIKE 'role.%' ORDER BY id DESC LIMIT 6`),
    daily(14, 'audit_log', 'at', `action='auth.login'`),
    one(`SELECT count(*)::int AS n FROM notification_failures WHERE at > now() - interval '7 days'`),
    alertsFor(user, `a.category='operations' AND a.status IN ('open','acknowledged')`, 4),
  ]);
  const views = await one(`SELECT count(*)::int AS n FROM audit_log WHERE action LIKE '%view' AND at >= ${TODAY}`);
  const PAL = ['blue', 'teal', 'violet', 'amber', 'green', 'grey'];
  const top = byRole.slice(0, 5); const rest = byRole.slice(5).reduce((n, r) => n + r.n, 0);
  const steps = [];
  if (users.dormant) steps.push({ text: `${users.dormant} active account${users.dormant > 1 ? 's have' : ' has'} not signed in for 60 days. Disable those no longer needed.`, link: '/users' });
  if (failed.n >= 3) steps.push({ text: `${failed.n} failed sign-ins today. Check the audit trail for repeated usernames.`, link: '/audit' });
  if (nfail.n) steps.push({ text: `${nfail.n} notification${nfail.n > 1 ? 's' : ''} failed in the last 7 days.`, link: '/audit' });
  steps.push({ text: `${fmtN(views.n)} patient-record views were audited today. Spot-check a few for need-to-know.`, link: '/audit' });
  return [
    { type: 'kpis', items: [
      { icon: 'Users', label: 'Active accounts', value: users.active, note: `${users.total} in total`, link: '/users' },
      { icon: 'UserX', label: 'Dormant 60+ days', value: users.dormant, tone: users.dormant ? 'warn' : '' },
      { icon: 'LogIn', label: 'Sign-ins today', value: signins.n },
      { icon: 'ShieldAlert', label: 'Failed sign-ins today', value: failed.n, tone: failed.n >= 3 ? 'warn' : '' },
      { icon: 'Eye', label: 'Record views audited', value: views.n, note: 'Today', link: '/audit' },
      { icon: 'MailWarning', label: 'Notification failures', value: nfail.n, note: 'Last 7 days', tone: nfail.n ? 'warn' : '' },
    ] },
    { type: 'table', title: 'Recent actions in the audit trail', span: 2, more: { to: '/audit', label: 'Audit trail' },
      cols: [{ label: 'Action' }, { label: 'By' }, { label: 'On' }, { label: 'When', right: true }],
      rows: recent.map((r) => ({ cells: [r.action.replace(/[._]/g, ' '), r.username || 'System', r.entity || '—', dateTime(r.at)] })) },
    { type: 'donut', title: 'Accounts by role', items: [...top.map((r, i) => ({ label: r.name, value: r.n, color: PAL[i] })), ...(rest ? [{ label: 'Other roles', value: rest, color: 'grey' }] : [])], centerLabel: 'active', more: { to: '/users', label: 'Users' } },
    { type: 'line', title: 'Sign-ins, last 14 days', series: { s: { label: 'Sign-ins', points: signDays } } },
    { type: 'steps', items: steps.slice(0, 5), note: 'Access changes go through Users, where each change is recorded with who made it. Approval before a permission change takes effect is not switched on yet.' },
    { type: 'list', title: 'Access changes', items: changes.map((c) => ({ title: c.action.replace(/[._]/g, ' '), sub: c.username, meta: dateTime(c.at), link: '/audit' })), empty: 'No account or role changes recorded yet.' },
    { type: 'alerts', title: 'Operations alerts', items: ops.rows, more: ops.total > ops.rows.length ? { to: '/alerts?category=operations', label: `All ${ops.total}` } : null, empty: 'No operations alerts are open.' },
  ];
}
const fmtN = (n) => Number(n || 0).toLocaleString('en-IN');
const money = (n) => { const v = Number(n || 0); return v >= 1e7 ? `₹${(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(1)} L` : `₹${fmtN(v)}`; };

// ---------- Pharmacy ----------
async function pharmacist() {
  const [queue, stock, today, flagged, days, low, top] = await Promise.all([
    many(`SELECT m.id, d.name, d.strength, m.quantity, m.ordered_at, p.name AS patient, w.name AS ward, w.kind, b.code AS bed, jsonb_array_length(m.warnings) AS warns
            FROM medication_orders m JOIN drugs d ON d.code=m.drug_code JOIN patients p ON p.id=m.patient_id
            LEFT JOIN admissions a ON a.id=m.admission_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
           WHERE m.status='pending' ORDER BY (jsonb_array_length(m.warnings) > 0) DESC, (w.kind IN ${CC}) DESC NULLS LAST, m.ordered_at LIMIT 8`),
    one(`SELECT count(*) FILTER (WHERE stock=0)::int AS out, count(*) FILTER (WHERE stock > 0 AND stock <= reorder_level)::int AS low, count(*) FILTER (WHERE stock > reorder_level)::int AS ok FROM drugs`),
    one(`SELECT count(*)::int AS n, COALESCE(sum(dispensed_qty * unit_price),0)::bigint AS value, round(avg(extract(epoch FROM dispensed_at - ordered_at)/60))::int AS mins FROM medication_orders WHERE dispensed_at >= ${TODAY}`),
    one(`SELECT count(*)::int AS n FROM medication_orders WHERE status='pending' AND jsonb_array_length(warnings) > 0`),
    daily(14, 'medication_orders', 'dispensed_at', 'dispensed_at IS NOT NULL'),
    many(`SELECT code, name, strength, stock, reorder_level FROM drugs WHERE stock <= reorder_level ORDER BY stock::float / GREATEST(reorder_level,1), name LIMIT 10`),
    many(`SELECT d.name, d.strength, sum(m.dispensed_qty)::int AS qty FROM medication_orders m JOIN drugs d ON d.code=m.drug_code WHERE m.dispensed_at >= now() - interval '7 days' GROUP BY d.name, d.strength ORDER BY qty DESC LIMIT 8`),
  ]);
  const pending = (await one(`SELECT count(*)::int AS n, min(ordered_at) AS oldest FROM medication_orders WHERE status='pending'`));
  const oldest = pending.oldest ? Math.round((Date.now() - new Date(pending.oldest).getTime()) / 60000) : 0;
  const steps = [];
  if (flagged.n) steps.push({ text: `${flagged.n} prescription${flagged.n > 1 ? 's carry' : ' carries'} an overridden warning. Verify with the prescriber before dispensing.`, link: '/pharmacy' });
  if (stock.out) steps.push({ text: `${stock.out} medicine${stock.out > 1 ? 's are' : ' is'} out of stock. Raise an urgent order or arrange a substitute.`, link: '/pharmacy?tab=stock' });
  if (stock.low) steps.push({ text: `${stock.low} medicine${stock.low > 1 ? 's are' : ' is'} below reorder level.`, link: '/pharmacy?tab=stock' });
  if (oldest > 60) steps.push({ text: `The oldest prescription has waited ${oldest} minutes.`, link: '/pharmacy' });
  return [
    { type: 'kpis', items: [
      { icon: 'ClipboardList', label: 'Waiting to dispense', value: pending.n, tone: pending.n > 20 ? 'warn' : '', note: pending.n ? `Oldest ${oldest} min` : 'Queue clear', link: '/pharmacy' },
      { icon: 'ShieldAlert', label: 'Warning overridden', value: flagged.n, tone: flagged.n ? 'warn' : '', note: 'Verify first' },
      { icon: 'PackageCheck', label: 'Dispensed today', value: today.n, note: `Worth ₹${fmtN(today.value)}` },
      { icon: 'Timer', label: 'Order to dispense', value: today.mins == null ? '—' : `${today.mins} min`, note: 'Average today' },
      { icon: 'PackageX', label: 'Out of stock', value: stock.out, tone: stock.out ? 'bad' : '' },
      { icon: 'PackageMinus', label: 'Below reorder level', value: stock.low, tone: stock.low ? 'warn' : '', link: '/pharmacy?tab=stock' },
    ] },
    { type: 'actions', items: [{ to: '/pharmacy', label: 'Open the dispensing queue', primary: true }, { to: '/pharmacy?tab=stock', label: 'Stock' }] },
    { type: 'list', title: 'Next to dispense', note: 'Warnings first, then critical care, then oldest.', items: queue.map((q) => ({ title: `${q.name} ${q.strength} ×${q.quantity}`, sub: `${q.patient}${q.ward ? ` · ${q.ward}, bed ${q.bed}` : ''}`, meta: q.warns ? 'Warning overridden' : '', at: q.ordered_at, severity: q.warns ? 'high' : null, link: '/pharmacy' })),
      more: pending.n > queue.length ? { to: '/pharmacy', label: `All ${pending.n}` } : null, empty: 'Nothing waiting.' },
    { type: 'donut', title: 'Medicine stock', items: [{ label: 'Above reorder level', value: stock.ok, color: 'green' }, { label: 'Below reorder level', value: stock.low, color: 'amber' }, { label: 'Out of stock', value: stock.out, color: 'red' }], centerLabel: 'medicines', more: { to: '/pharmacy?tab=stock', label: 'Stock' },
      foot: 'Batch and expiry tracking needs batch numbers on goods receipts, which are not recorded yet.' },
    { type: 'steps', items: steps.slice(0, 5) },
    { type: 'line', title: 'Prescriptions dispensed, last 14 days', series: { d: { label: 'Dispensed', points: days } } },
    { type: 'table', title: 'Running low', cols: [{ label: 'Medicine' }, { label: 'In stock', right: true }, { label: 'Reorder at', right: true }],
      rows: low.map((d) => ({ cells: [`${d.name} ${d.strength}`, d.stock, d.reorder_level], tone: [null, d.stock === 0 ? 'bad' : 'warn'] })), empty: 'Every medicine is above its reorder level.' },
    { type: 'bars', title: 'Most dispensed, last 7 days', items: top.map((t) => ({ label: `${t.name} ${t.strength}`, value: t.qty })), format: 'num' },
  ];
}

// ---------- Radiology ----------
async function radiologist() {
  const [w, queue, today, mods, days, tat] = await Promise.all([
    one(`SELECT count(*) FILTER (WHERE status='done')::int AS to_report, count(*) FILTER (WHERE status='ordered')::int AS to_scan,
                count(*) FILTER (WHERE status='done' AND priority='urgent')::int AS urgent_report FROM imaging_orders WHERE status IN ('ordered','done')`),
    many(`SELECT o.id, c.name, c.modality, o.status, o.priority, o.ordered_at, o.performed_at, c.tat_min, c.urgent_tat_min, p.name AS patient, w.name AS ward, b.code AS bed
            FROM imaging_orders o JOIN imaging_catalogue c ON c.code=o.code JOIN patients p ON p.id=o.patient_id
            LEFT JOIN admissions a ON a.id=o.admission_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
           WHERE o.status IN ('ordered','done') ORDER BY (o.priority='urgent') DESC, (o.status='done') DESC, o.ordered_at LIMIT 10`),
    one(`SELECT count(*) FILTER (WHERE status='reported')::int AS reported, count(*) FILTER (WHERE critical)::int AS critical FROM imaging_orders WHERE reported_at >= ${TODAY}`),
    many(`SELECT c.modality, count(*) FILTER (WHERE o.status='ordered')::int AS to_scan, count(*) FILTER (WHERE o.status='done')::int AS to_report,
                 count(*) FILTER (WHERE o.reported_at >= ${TODAY})::int AS reported,
                 round(avg(extract(epoch FROM o.reported_at - o.performed_at)/60) FILTER (WHERE o.reported_at >= now() - interval '7 days'))::int AS tat
            FROM imaging_orders o JOIN imaging_catalogue c ON c.code=o.code GROUP BY c.modality ORDER BY to_report DESC, to_scan DESC`),
    daily(14, 'imaging_orders', 'reported_at', 'reported_at IS NOT NULL'),
    one(`SELECT count(*) FILTER (WHERE o.reported_at - o.performed_at <= interval '1 minute' * CASE WHEN o.priority='urgent' THEN c.urgent_tat_min ELSE c.tat_min END)::float / nullif(count(*),0) AS ok,
                round(avg(extract(epoch FROM o.reported_at - o.performed_at)/60))::int AS mins
           FROM imaging_orders o JOIN imaging_catalogue c ON c.code=o.code WHERE o.reported_at >= now() - interval '7 days' AND o.performed_at IS NOT NULL`),
  ]);
  const crit = await many(`SELECT c.name, o.reported_at, o.impression, p.id, p.name AS patient FROM imaging_orders o JOIN imaging_catalogue c ON c.code=o.code JOIN patients p ON p.id=o.patient_id WHERE o.critical AND o.reported_at >= now() - interval '24 hours' ORDER BY o.reported_at DESC LIMIT 6`);
  const late = queue.filter((o) => o.status === 'done' && o.performed_at && (Date.now() - new Date(o.performed_at).getTime()) / 60000 > (o.priority === 'urgent' ? o.urgent_tat_min : o.tat_min));
  const okPct = tat.ok == null ? null : Math.round(tat.ok * 1000) / 10;
  const steps = [];
  if (w.urgent_report) steps.push({ text: `${w.urgent_report} urgent scan${w.urgent_report > 1 ? 's are' : ' is'} waiting for a report. Report these first.`, link: '/radiology' });
  if (late.length) steps.push({ text: `${late.length} scan${late.length > 1 ? 's are' : ' is'} past the reporting time for the study (${late.slice(0, 2).map((o) => o.name).join(', ')}).`, link: '/radiology' });
  const busiest = mods[0];
  if (busiest?.to_report >= 5) steps.push({ text: `${busiest.modality} has the longest reporting list (${busiest.to_report}). Consider moving a reporter there.`, link: '/radiology' });
  if (today.critical) steps.push({ text: `${today.critical} critical finding${today.critical > 1 ? 's' : ''} reported today. Check each was acknowledged by the treating doctor.`, link: '/radiology' });
  return [
    { type: 'kpis', items: [
      { icon: 'FileText', label: 'Waiting for report', value: w.to_report, tone: w.to_report > 8 ? 'warn' : '', note: `${w.urgent_report} urgent`, link: '/radiology' },
      { icon: 'ScanLine', label: 'Waiting to be scanned', value: w.to_scan, link: '/radiology?tab=scan' },
      { icon: 'FileCheck', label: 'Reported today', value: today.reported },
      { icon: 'Timer', label: 'Scan to report', value: tat.mins == null ? '—' : `${tat.mins} min`, note: 'Average, 7 days' },
      { icon: 'ShieldCheck', label: 'Reported on time', value: okPct == null ? '—' : `${okPct}%`, note: 'Against each study’s time', tone: okPct != null && okPct < 80 ? 'warn' : '' },
      { icon: 'Siren', label: 'Critical findings today', value: today.critical, tone: today.critical ? 'bad' : '' },
    ] },
    { type: 'actions', items: [{ to: '/radiology', label: 'Open the reporting list', primary: true }, { to: '/radiology?tab=scan', label: 'Scans waiting' }] },
    { type: 'table', title: 'Next in the list', span: 2, note: 'Urgent first, then scans waiting for a report, then oldest. Images open in the hospital’s image viewer, which is not linked to Basil yet.',
      cols: [{ label: 'Study' }, { label: 'Patient' }, { label: 'Priority' }, { label: 'Stage' }, { label: 'Waiting', right: true }],
      rows: queue.map((o) => { const since = o.performed_at || o.ordered_at; const mins = Math.round((Date.now() - new Date(since).getTime()) / 60000); const over = o.status === 'done' && mins > (o.priority === 'urgent' ? o.urgent_tat_min : o.tat_min);
        return { link: '/radiology', cells: [o.name, `${o.patient}${o.ward ? ` · ${o.ward}` : ''}`, o.priority === 'urgent' ? 'Urgent' : 'Routine', o.status === 'done' ? 'To report' : 'To scan', mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`], tone: [null, null, o.priority === 'urgent' ? 'bad' : null, null, over ? 'warn' : null] }; }), empty: 'Nothing waiting.' },
    { type: 'steps', items: steps.slice(0, 5) },
    { type: 'table', title: 'By modality', cols: [{ label: 'Modality' }, { label: 'To scan', right: true }, { label: 'To report', right: true }, { label: 'Reported today', right: true }, { label: 'Average report time', right: true }],
      rows: mods.map((m) => ({ cells: [m.modality, m.to_scan, m.to_report, m.reported, m.tat == null ? '—' : `${m.tat} min`] })) },
    { type: 'line', title: 'Reports, last 14 days', series: { r: { label: 'Reported', points: days } } },
    { type: 'list', title: 'Critical findings, 24 hours', items: crit.map((c) => ({ title: c.name, sub: `${c.patient}${c.impression ? ` · ${c.impression}` : ''}`, at: c.reported_at, severity: 'critical', link: `/patients/${c.id}` })), empty: 'No critical findings in the last 24 hours.' },
  ];
}

// ---------- Stores and purchase ----------
async function storesView() {
  const [stock, waiting, orders, risk, vendors, issues, overdue] = await Promise.all([
    one(`SELECT count(*) FILTER (WHERE stock=0)::int AS out, count(*) FILTER (WHERE stock > 0 AND stock <= reorder_level)::int AS low, count(*) FILTER (WHERE stock > reorder_level)::int AS ok,
                COALESCE(sum(stock * price),0)::bigint AS value FROM store_items`),
    one(`SELECT count(*)::int AS n, min(created_at) AS oldest FROM indents WHERE status='requested'`),
    one(`SELECT count(*)::int AS n, COALESCE(sum(total),0)::bigint AS v, count(*) FILTER (WHERE expected_on < ${D})::int AS late FROM purchase_orders WHERE status='sent'`),
    many(`SELECT name, stock, unit, reorder_level, daily_use, CASE WHEN daily_use > 0 THEN floor(stock / daily_use)::int END AS days_left FROM store_items WHERE stock <= reorder_level ORDER BY stock::float / GREATEST(reorder_level,1) LIMIT 10`),
    many(`SELECT v.name, v.category, count(DISTINCT po.id)::int AS orders,
                 count(DISTINCT g.id)::int AS received,
                 count(DISTINCT g.id) FILTER (WHERE (g.received_at AT TIME ZONE 'Asia/Kolkata')::date <= po.expected_on)::int AS on_time,
                 round(avg(extract(epoch FROM g.received_at - po.created_at)/86400)::numeric, 1)::float AS days
            FROM vendors v JOIN purchase_orders po ON po.vendor_id=v.id LEFT JOIN grns g ON g.po_id=po.id
           WHERE po.created_at >= now() - interval '90 days' GROUP BY v.id ORDER BY orders DESC LIMIT 10`),
    daily(14, 'indents', 'issued_at', 'issued_at IS NOT NULL'),
    many(`SELECT po.po_no, v.name, po.expected_on::text AS expected, po.total FROM purchase_orders po JOIN vendors v ON v.id=po.vendor_id WHERE po.status='sent' AND po.expected_on < ${D} ORDER BY po.expected_on LIMIT 6`),
  ]);
  const oldest = waiting.oldest ? Math.round((Date.now() - new Date(waiting.oldest).getTime()) / 60000) : 0;
  const steps = [];
  if (stock.out) steps.push({ text: `${stock.out} item${stock.out > 1 ? 's are' : ' is'} out of stock. Raise an urgent order.`, link: '/stores?tab=stock' });
  const soon = risk.filter((r) => r.days_left != null && r.days_left <= 2);
  if (soon.length) steps.push({ text: `${soon.slice(0, 3).map((r) => r.name).join(', ')} will run out within 2 days at current use.`, link: '/stores?tab=stock' });
  if (orders.late) steps.push({ text: `${orders.late} purchase order${orders.late > 1 ? 's are' : ' is'} past the expected delivery date. Chase the vendor.`, link: '/stores?tab=orders' });
  if (waiting.n) steps.push({ text: `${waiting.n} ward request${waiting.n > 1 ? 's are' : ' is'} waiting; the oldest for ${oldest} minutes.`, link: '/stores' });
  const poor = vendors.filter((v) => v.received >= 3 && v.on_time / v.received < 0.7);
  if (poor.length) steps.push({ text: `${poor.map((v) => v.name).slice(0, 2).join(', ')} delivered under 70% on time in 90 days.`, link: '/stores?tab=orders' });
  return [
    { type: 'kpis', items: [
      { icon: 'ClipboardList', label: 'Ward requests waiting', value: waiting.n, tone: waiting.n > 8 ? 'warn' : '', note: waiting.n ? `Oldest ${oldest} min` : 'None', link: '/stores' },
      { icon: 'PackageX', label: 'Out of stock', value: stock.out, tone: stock.out ? 'bad' : '' },
      { icon: 'PackageMinus', label: 'Below reorder level', value: stock.low, tone: stock.low ? 'warn' : '', link: '/stores?tab=stock' },
      { icon: 'Truck', label: 'Orders on the way', value: orders.n, note: `₹${fmtN(orders.v)}` },
      { icon: 'CalendarX', label: 'Deliveries overdue', value: orders.late, tone: orders.late ? 'warn' : '' },
      { icon: 'Warehouse', label: 'Stock value', value: Number(stock.value), format: 'money' },
    ] },
    { type: 'actions', items: [{ to: '/stores', label: 'Issue ward requests', primary: true }, { to: '/stores?tab=stock', label: 'Stock and suggested orders' }, { to: '/stores?tab=orders', label: 'Purchase orders' }] },
    { type: 'table', title: 'Running low', span: 2, note: 'Days left is stock divided by average daily use.',
      cols: [{ label: 'Item' }, { label: 'In stock', right: true }, { label: 'Reorder at', right: true }, { label: 'Days left', right: true }],
      rows: risk.map((r) => ({ cells: [r.name, `${fmtN(r.stock)} ${r.unit}`, fmtN(r.reorder_level), r.days_left ?? '—'], tone: [null, r.stock === 0 ? 'bad' : null, null, r.days_left != null && r.days_left <= 2 ? 'bad' : null] })), empty: 'Everything is above its reorder level.' },
    { type: 'steps', items: steps.slice(0, 5) },
    { type: 'table', title: 'Vendor performance, 90 days', span: 2, note: 'On time means received on or before the expected date on the order.',
      cols: [{ label: 'Vendor' }, { label: 'Category' }, { label: 'Orders', right: true }, { label: 'Received', right: true }, { label: 'Average days', right: true }, { label: 'On time', bar: true, lowBad: 70, lowWarn: 90 }],
      rows: vendors.map((v) => ({ cells: [v.name, v.category, v.orders, v.received, v.days ?? '—', v.received ? pct(v.on_time, v.received) : 0] })), empty: 'No orders in the last 90 days.' },
    { type: 'donut', title: 'Stock health', items: [{ label: 'Above reorder level', value: stock.ok, color: 'green' }, { label: 'Below reorder level', value: stock.low, color: 'amber' }, { label: 'Out of stock', value: stock.out, color: 'red' }], centerLabel: 'items' },
    { type: 'line', title: 'Ward requests issued, last 14 days', series: { i: { label: 'Issued', points: issues } } },
    { type: 'list', title: 'Deliveries overdue', items: overdue.map((o) => ({ title: o.name, sub: `${o.po_no} · ₹${fmtN(o.total)}`, meta: `Expected ${o.expected}`, severity: 'high', link: '/stores?tab=orders' })), empty: 'No deliveries are overdue.' },
  ];
}

// ---------- HR ----------
async function hrView() {
  const [t, byRole, pend, absentDays, wards, prev] = await Promise.all([
    one(`SELECT count(*) FILTER (WHERE status='present')::int AS present, count(*) FILTER (WHERE status='late')::int AS late, count(*) FILTER (WHERE status='absent')::int AS absent,
                count(*) FILTER (WHERE status='leave')::int AS leave FROM attendance WHERE day=${D}`),
    many(`SELECT CASE s.role_code WHEN 'doctor' THEN 'Doctors' WHEN 'nurse' THEN 'Nurses' ELSE 'Other staff' END AS grp,
                 count(*) FILTER (WHERE t.status IN ('present','late'))::int AS on, count(*) FILTER (WHERE t.status='late')::int AS late,
                 count(*) FILTER (WHERE t.status='absent')::int AS absent, count(*) FILTER (WHERE t.status='leave')::int AS leave
            FROM attendance t JOIN staff s ON s.id=t.staff_id WHERE t.day=${D} AND t.status <> 'off' GROUP BY 1 ORDER BY 1`),
    many(`SELECT l.id, s.name, s.designation, l.days, l.from_day::text AS from_day, l.kind FROM leave_requests l JOIN staff s ON s.id=l.staff_id WHERE l.status='pending' ORDER BY l.from_day LIMIT 8`),
    daily(14, 'attendance', `(day::timestamp AT TIME ZONE 'Asia/Kolkata')`, `status='absent'`),
    many(`SELECT w.name, count(*) FILTER (WHERE t.status IN ('present','late'))::int AS on, count(*) FILTER (WHERE t.status='absent')::int AS absent,
                 (SELECT count(*) FROM beds b WHERE b.ward_id=w.id AND b.status='occupied')::int AS patients
            FROM hr_profiles h JOIN staff s ON s.id=h.staff_id AND s.role_code='nurse' JOIN wards w ON w.id=h.ward_id
            JOIN attendance t ON t.staff_id=h.staff_id AND t.day=${D} WHERE t.status <> 'off' GROUP BY w.id ORDER BY absent DESC, w.name LIMIT 14`),
    one(`SELECT count(*) FILTER (WHERE status='absent')::int AS absent FROM attendance WHERE day=${D} - 1`),
  ]);
  const pendingN = (await one(`SELECT count(*)::int AS n FROM leave_requests WHERE status='pending'`)).n;
  const rostered = t.present + t.late + t.absent + t.leave;
  const steps = [];
  const short = wards.filter((w) => w.absent >= 2);
  if (short.length) steps.push({ text: `${short.slice(0, 3).map((w) => `${w.name} (${w.absent} absent)`).join(', ')} are short of nurses today. Arrange float cover.`, link: '/people' });
  if (pendingN) steps.push({ text: `${pendingN} leave request${pendingN > 1 ? 's are' : ' is'} waiting for a decision.`, link: '/people?tab=leave' });
  if (t.late > 20) steps.push({ text: `${t.late} people came in late today. Check if one shift or ward stands out.`, link: '/people' });
  steps.push({ text: 'Pay review proposals for this year are ready for HR and the CFO to approve.', link: '/pay' });
  return [
    { type: 'kpis', items: [
      { icon: 'UserCheck', label: 'On duty today', value: t.present + t.late, note: `${rostered} rostered`, link: '/people' },
      { icon: 'Clock', label: 'Came in late', value: t.late, tone: t.late > 20 ? 'warn' : '' },
      { icon: 'UserX', label: 'Absent', value: t.absent, tone: t.absent ? 'warn' : '', change: ch(t.absent, prev.absent), goodUp: false, vs: 'vs yesterday' },
      { icon: 'Palmtree', label: 'On leave', value: t.leave },
      { icon: 'ClipboardCheck', label: 'Leave to decide', value: pendingN, link: '/people?tab=leave' },
      { icon: 'Percent', label: 'Attendance', value: `${pct(t.present + t.late, rostered)}%`, note: 'Of those rostered today' },
    ] },
    { type: 'actions', items: [{ to: '/people', label: 'Nurses on duty by ward', primary: true }, { to: '/people?tab=leave', label: 'Leave requests' }, { to: '/pay', label: 'Pay review' }] },
    { type: 'table', title: 'Nurses by ward today', span: 2, note: 'Nurses rostered to each ward (all shifts) against the patients in its beds now.',
      cols: [{ label: 'Ward' }, { label: 'Nurses on duty', right: true }, { label: 'Absent', right: true }, { label: 'Patients now', right: true }],
      rows: wards.map((w) => ({ cells: [w.name, w.on, w.absent, w.patients], tone: [null, null, w.absent >= 2 ? 'bad' : w.absent ? 'warn' : null] })) },
    { type: 'donut', title: 'Attendance today', items: [{ label: 'On time', value: t.present, color: 'green' }, { label: 'Late', value: t.late, color: 'amber' }, { label: 'Absent', value: t.absent, color: 'red' }, { label: 'On leave', value: t.leave, color: 'grey' }], center: t.present + t.late, centerLabel: 'on duty' },
    { type: 'table', title: 'By staff group', cols: [{ label: 'Group' }, { label: 'On duty', right: true }, { label: 'Late', right: true }, { label: 'Absent', right: true }, { label: 'On leave', right: true }],
      rows: byRole.map((r) => ({ cells: [r.grp, r.on, r.late, r.absent, r.leave] })) },
    { type: 'line', title: 'Absences, last 14 days', series: { a: { label: 'Absent', points: absentDays, color: 'red' } } },
    { type: 'steps', items: steps.slice(0, 5), note: 'Recruitment and credential-expiry tracking need licence dates on staff records, which are not captured yet.' },
    { type: 'list', title: 'Leave to decide', items: pend.map((l) => ({ title: l.name, sub: `${l.designation} · ${l.kind} leave, ${l.days} ${l.days === 1 ? 'day' : 'days'} from ${l.from_day}`, link: '/people?tab=leave' })), more: pendingN > pend.length ? { to: '/people?tab=leave', label: `All ${pendingN}` } : null, empty: 'No leave requests waiting.' },
  ];
}

// ---------- Accounts ----------
async function accountsView() {
  const [pay, ages, recv, coll, dues, unposted] = await Promise.all([
    one(`SELECT COALESCE(sum(amount-paid),0)::bigint AS total, COALESCE(sum(amount-paid) FILTER (WHERE due_on < ${D}),0)::bigint AS overdue,
                COALESCE(sum(amount-paid) FILTER (WHERE due_on >= ${D} AND due_on < ${D} + 7),0)::bigint AS week FROM grns WHERE paid < amount`),
    many(`SELECT CASE WHEN now() - created_at < interval '30 days' THEN '0–30 days' WHEN now() - created_at < interval '60 days' THEN '31–60 days'
                      WHEN now() - created_at < interval '90 days' THEN '61–90 days' ELSE 'Over 90 days' END AS bucket,
                 COALESCE(sum(amount - paid),0)::bigint AS due, count(*)::int AS n
            FROM bills WHERE paid < amount AND status <> 'refunded' GROUP BY 1`),
    many(`SELECT payer, COALESCE(sum(amount - paid),0)::bigint AS due FROM bills WHERE paid < amount AND status <> 'refunded' GROUP BY payer ORDER BY due DESC`),
    many(`SELECT to_char(day, 'DD Mon') AS label, collections::float AS value FROM daily_stats WHERE day >= ${D} - 13 AND day < ${D} ORDER BY day`),
    many(`SELECT g.grn_no, g.amount - g.paid AS due, to_char(g.due_on, 'DD Mon') AS due_s, g.due_on < ${D} AS late, v.name FROM grns g JOIN vendors v ON v.id=g.vendor_id WHERE g.paid < g.amount ORDER BY g.due_on LIMIT 8`),
    one(`SELECT COALESCE(sum(paid),0)::bigint AS today FROM bills WHERE created_at >= ${TODAY}`),
  ]);
  const ORDER = ['0–30 days', '31–60 days', '61–90 days', 'Over 90 days'];
  const PAYER = { cash: 'Self-pay', insurance: 'Private insurance', scheme: 'Government schemes', corporate: 'Corporate' };
  const recvTotal = recv.reduce((n, r) => n + Number(r.due), 0);
  const old = ages.filter((a) => a.bucket === '61–90 days' || a.bucket === 'Over 90 days').reduce((n, a) => n + Number(a.due), 0);
  const steps = [];
  if (Number(pay.overdue)) steps.push({ text: `${money(pay.overdue)} owed to vendors is past its due date. Pay or agree new dates.`, link: '/accounts?tab=payables' });
  if (Number(pay.week)) steps.push({ text: `${money(pay.week)} to vendors falls due in the next 7 days.`, link: '/accounts?tab=payables' });
  if (old) steps.push({ text: `${money(old)} of patient and insurer bills is over 60 days old. Follow up the largest first.`, link: '/finance?tab=bills' });
  const ins = recv.find((r) => r.payer === 'insurance');
  if (ins && Number(ins.due)) steps.push({ text: `Insurers owe ${money(ins.due)}. Check claims waiting on documents.`, link: '/finance?tab=bills' });
  const collPts = [...coll, { label: 'Today', value: Number(unposted.today) }].map((p) => ({ label: p.label, value: Math.round(p.value / 1e5) }));
  return [
    { type: 'kpis', items: [
      { icon: 'Wallet', label: 'Collected today', value: Number(unposted.today), format: 'money', note: 'On bills raised today' },
      { icon: 'HandCoins', label: 'Owed to the hospital', value: recvTotal, format: 'money', note: 'Unpaid bills' },
      { icon: 'Hourglass', label: 'Over 60 days old', value: old, format: 'money', tone: old ? 'warn' : '' },
      { icon: 'Receipt', label: 'Owed to vendors', value: Number(pay.total), format: 'money', link: '/accounts?tab=payables' },
      { icon: 'CalendarClock', label: 'Due in 7 days', value: Number(pay.week), format: 'money' },
      { icon: 'CalendarX', label: 'Overdue to vendors', value: Number(pay.overdue), format: 'money', tone: Number(pay.overdue) ? 'bad' : '' },
    ] },
    { type: 'actions', items: [{ to: '/accounts?tab=payables', label: 'Vendor bills to pay', primary: true }, { to: '/accounts', label: 'Overview' }, { to: '/accounts?tab=ledger', label: 'Ledger' }] },
    { type: 'table', title: 'What patients and insurers owe, by age', note: 'Unpaid amounts on bills, by how long ago the bill was raised.', cols: [{ label: 'Age' }, { label: 'Bills', right: true }, { label: 'Owed', right: true }],
      rows: ORDER.map((b) => { const a = ages.find((x) => x.bucket === b); return { cells: [b, a?.n || 0, `₹${fmtN(a?.due || 0)}`], tone: [null, null, b === 'Over 90 days' && a?.due > 0 ? 'bad' : null] }; }) },
    { type: 'donut', title: 'Owed by payer', items: recv.map((r, i) => ({ label: PAYER[r.payer] || r.payer, value: Number(r.due), color: ['blue', 'teal', 'violet', 'amber'][i] || 'grey' })), center: recvTotal, centerLabel: 'owed', format: 'money', noShare: false },
    { type: 'steps', items: steps.slice(0, 5), note: 'Bank reconciliation and expense approvals need a bank statement feed, which is not connected yet.' },
    { type: 'line', title: 'Collections, last 14 days', series: { c: { label: 'Collected (₹ lakh)', points: collPts, color: 'green', foot: 'In lakh rupees. Today is so far.' } } },
    { type: 'list', title: 'Vendor bills by due date', span: 2, items: dues.map((g) => ({ title: g.name, sub: `${g.grn_no} · ₹${fmtN(g.due)}`, meta: g.late ? `Overdue since ${g.due_s}` : `Due ${g.due_s}`, severity: g.late ? 'high' : null, link: '/accounts?tab=payables' })), empty: 'Every vendor bill is paid.' },
  ];
}

// ---------- Housekeeping ----------
async function housekeepingView() {
  const [w, done, wards, hist] = await Promise.all([
    one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE status_since < now() - interval '45 minutes')::int AS late, count(*) FILTER (WHERE cleaning_started_at IS NOT NULL)::int AS cleaning FROM beds WHERE status='cleaning'`),
    one(`SELECT count(*)::int AS n, round(avg((payload->>'minutes')::numeric))::int AS avg FROM events WHERE type='bed.ready' AND payload ? 'minutes' AND created_at >= ${TODAY}`),
    many(`SELECT w.name, count(*)::int AS n, max(round(extract(epoch FROM now() - b.status_since)/60))::int AS oldest FROM beds b JOIN wards w ON w.id=b.ward_id WHERE b.status='cleaning' GROUP BY w.name ORDER BY oldest DESC LIMIT 10`),
    daily(14, 'events', 'created_at', `type='bed.ready'`),
  ]);
  const waitingPts = (await one(`SELECT count(*)::int AS n FROM admissions WHERE status='admitted' AND bed_id IS NULL`)).n;
  return [
    { type: 'kpis', items: [
      { icon: 'BedDouble', label: 'Beds to clean', value: w.n, link: '/housekeeping' },
      { icon: 'Timer', label: 'Over 45 minutes', value: w.late, tone: w.late ? 'warn' : '' },
      { icon: 'Sparkles', label: 'Being cleaned now', value: w.cleaning },
      { icon: 'CheckCircle2', label: 'Made ready today', value: done.n, note: done.avg ? `Average ${done.avg} min` : '' },
    ] },
    { type: 'actions', items: [{ to: '/housekeeping', label: 'Open beds to clean', primary: true }] },
    { type: 'table', title: 'Waiting by ward', span: 2, cols: [{ label: 'Ward' }, { label: 'Beds', right: true }, { label: 'Oldest', right: true }], rows: wards.map((r) => ({ cells: [r.name, r.n, `${r.oldest} min`], tone: [null, null, r.oldest > 45 ? 'warn' : null] })), empty: 'No beds waiting.' },
    { type: 'line', title: 'Beds made ready, last 14 days', series: { b: { label: 'Made ready', points: hist } } },
    { type: 'steps', items: [...(w.late ? [{ text: `${w.late} bed${w.late > 1 ? 's have' : ' has'} waited over 45 minutes. Start with critical care.`, link: '/housekeeping' }] : []), ...(waitingPts ? [{ text: `${waitingPts} admitted patient${waitingPts > 1 ? 's are' : ' is'} waiting for a bed.`, link: '/housekeeping' }] : [])] },
  ];
}

// ---------- Lab technician ----------
async function technicianView() {
  const [c, hist, crit] = await Promise.all([
    one(`SELECT count(*) FILTER (WHERE status='ordered')::int AS collect, count(*) FILTER (WHERE status='collected')::int AS result, count(*) FILTER (WHERE status IN ('ordered','collected') AND priority='urgent')::int AS urgent,
                count(*) FILTER (WHERE status='resulted' AND resulted_at >= ${TODAY})::int AS today, round(avg(extract(epoch FROM resulted_at - collected_at)/60) FILTER (WHERE resulted_at >= ${TODAY}))::int AS tat FROM lab_orders`),
    daily(14, 'lab_results', 'resulted_at'),
    many(`SELECT l.test_name, l.value, l.unit, l.resulted_at, p.id, p.name FROM lab_results l JOIN patients p ON p.id=l.patient_id WHERE l.flag='critical' AND l.resulted_at >= now() - interval '12 hours' ORDER BY l.resulted_at DESC LIMIT 6`),
  ]);
  return [
    { type: 'kpis', items: [
      { icon: 'TestTube', label: 'Samples to collect', value: c.collect, link: '/lab' },
      { icon: 'FlaskConical', label: 'Waiting for a result', value: c.result, link: '/lab?stage=result' },
      { icon: 'Siren', label: 'Urgent', value: c.urgent, tone: c.urgent ? 'warn' : '' },
      { icon: 'FileCheck', label: 'Resulted today', value: c.today, note: c.tat ? `Average ${c.tat} min from sample` : '' },
    ] },
    { type: 'actions', items: [{ to: '/lab', label: 'Samples to collect', primary: true }, { to: '/lab?stage=result', label: 'Enter results' }] },
    { type: 'line', title: 'Results, last 14 days', span: 2, series: { r: { label: 'Results', points: hist } } },
    { type: 'list', title: 'Critical results, 12 hours', items: crit.map((l) => ({ title: `${l.test_name} ${l.value} ${l.unit}`, sub: l.name, at: l.resulted_at, severity: 'critical' })), empty: 'No critical results in the last 12 hours.' },
  ];
}

// ---------- Theatre coordinator ----------
async function otView(user) {
  const [c, rooms, alerts] = await Promise.all([
    one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE status='done')::int AS done, count(*) FILTER (WHERE status='in_progress')::int AS running,
                count(*) FILTER (WHERE status IN ('scheduled','delayed') AND scheduled_at < now() - interval '30 minutes')::int AS late FROM ot_cases WHERE scheduled_at >= ${TODAY} AND scheduled_at < ${TODAY} + interval '1 day'`),
    many(`SELECT r.name, count(c.id)::int AS cases, count(c.id) FILTER (WHERE c.status='done')::int AS done, count(c.id) FILTER (WHERE c.status='in_progress')::int AS running,
                 count(c.id) FILTER (WHERE c.status IN ('scheduled','delayed') AND c.scheduled_at < now() - interval '30 minutes')::int AS late
            FROM ot_rooms r LEFT JOIN ot_cases c ON c.ot_room_id=r.id AND c.scheduled_at >= ${TODAY} AND c.scheduled_at < ${TODAY} + interval '1 day' GROUP BY r.name ORDER BY r.name`),
    alertsFor(user, `a.route_role='ot' AND a.status='open'`, 5),
  ]);
  return [
    { type: 'kpis', items: [
      { icon: 'Scissors', label: 'Cases today', value: c.total, link: '/theatre' },
      { icon: 'Activity', label: 'In theatre now', value: c.running },
      { icon: 'CheckCircle2', label: 'Done', value: c.done },
      { icon: 'Timer', label: 'Over 30 minutes late', value: c.late, tone: c.late ? 'warn' : '' },
    ] },
    { type: 'actions', items: [{ to: '/theatre', label: "Open today's list", primary: true }] },
    { type: 'table', title: 'By theatre', span: 2, cols: [{ label: 'Theatre' }, { label: 'Cases', right: true }, { label: 'Done', right: true }, { label: 'Running', right: true }, { label: 'Late', right: true }],
      rows: rooms.map((r) => ({ cells: [r.name, r.cases, r.done, r.running, r.late], tone: [null, null, null, null, r.late ? 'warn' : null] })) },
    { type: 'alerts', title: 'Theatre alerts', items: alerts.rows, empty: 'No theatre alerts are open.' },
  ];
}

// ---------- Security guard ----------
async function guardView(user) {
  const t = await many(`SELECT t.id, t.title, t.place, t.status, t.created_at, t.sent_by FROM guard_tasks t WHERE (t.guard_staff_id=$1 OR t.guard_staff_id IS NULL) AND t.status <> 'resolved' ORDER BY t.created_at DESC LIMIT 8`, [user.staffId]);
  const done = await one(`SELECT count(*)::int AS n FROM guard_tasks WHERE guard_staff_id=$1 AND resolved_at >= ${TODAY}`, [user.staffId]);
  return [
    { type: 'kpis', items: [
      { icon: 'Siren', label: 'Tasks sent to me', value: t.length, tone: t.some((x) => x.status === 'sent') ? 'warn' : '', link: '/guard' },
      { icon: 'Footprints', label: 'On the way', value: t.filter((x) => x.status === 'on_way').length },
      { icon: 'CheckCircle2', label: 'Resolved today', value: done.n },
    ] },
    { type: 'actions', items: [{ to: '/guard', label: 'Open my tasks', primary: true }] },
    { type: 'list', title: 'Open tasks', span: 2, items: t.map((x) => ({ title: x.title, sub: `${x.place ? `${x.place} · ` : ''}Sent by ${x.sent_by}`, meta: x.status === 'sent' ? 'Not started' : 'On the way', at: x.created_at, severity: x.status === 'sent' ? 'high' : null, link: '/guard' })), empty: 'Nothing sent to you right now.' },
  ];
}

export const RICH_VIEWS = { housekeeping: housekeepingView, technician: technicianView, ot: otView, guard: guardView, md, doctor, nurse, cio, security, reception, admin, pharmacist, radiologist, stores: storesView, hr: hrView, accounts: accountsView };
