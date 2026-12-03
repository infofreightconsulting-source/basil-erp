import { Router } from 'express';
import { one, many } from '../db.js';
import { requireModule, wrap } from '../auth.js';
import { liveToday } from './command.js';
import { istParts } from '../lib/time.js';

const router = Router();

const crore = (n) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} crore` : `₹${(n / 1e5).toFixed(1)} lakh`);
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : 0);
const updown = (p, unit = '%') => (p === 0 ? 'in line with the weekly average' : `${Math.abs(p)}${unit} ${p > 0 ? 'above' : 'below'} the weekly average`);

// The morning briefing: yesterday's numbers, what is happening now, and the three things that need attention.
// Today this is written from rules over the hospital's own data; the voice is spoken by the browser.
router.get('/', requireModule('briefing'), wrap(async (req, res) => {
  const [y, avg, live, topAlerts, rej30, overdue, hospital, openByCat] = await Promise.all([
    one(`SELECT * FROM daily_stats ORDER BY day DESC LIMIT 1`),
    one(`SELECT avg(op_visits) AS op, avg(revenue) AS rev, avg(occupancy_pct) AS occ, avg(er_visits) AS er
           FROM (SELECT * FROM daily_stats ORDER BY day DESC LIMIT 8 OFFSET 1) t`),
    liveToday(),
    many(`SELECT a.title, a.severity, a.category FROM alerts a WHERE a.status='open'
           ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, a.created_at DESC LIMIT 3`),
    one(`SELECT sum(claims_rejected)::float / NULLIF(sum(claims_submitted),0) AS rate FROM daily_stats WHERE day > (now() AT TIME ZONE 'Asia/Kolkata')::date - 31`),
    one(`SELECT count(*)::int AS n FROM beds WHERE status='cleaning' AND status_since < now() - interval '60 minutes'`),
    one(`SELECT name FROM hospital`),
    many(`SELECT category, count(*)::int AS n FROM alerts WHERE status='open' GROUP BY category`),
  ]);
  const [critical, actions, buildings] = await Promise.all([
    many(`SELECT a.title, a.why FROM alerts a WHERE a.status='open' AND a.severity='critical' ORDER BY a.created_at DESC LIMIT 5`),
    many(`SELECT a.title, a.action FROM alerts a WHERE a.status='open' AND a.action IS NOT NULL
           ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, a.created_at DESC LIMIT 5`),
    many(`SELECT bl.name, count(b.id)::int AS beds, count(b.id) FILTER (WHERE b.status='occupied')::int AS occupied
            FROM buildings bl JOIN wards w ON w.building_id=bl.id JOIN beds b ON b.ward_id=w.id GROUP BY bl.id ORDER BY bl.id`),
  ]);
  const h = istParts().h;
  const greeting = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const name = req.user.name?.replace(/^Dr\.\s*/, 'Doctor ').split(' ').slice(0, 2).join(' ') || '';
  const yRej = y.claims_submitted ? (y.claims_rejected / y.claims_submitted) * 100 : 0;
  const occNow = Math.round((live.beds_occupied / live.beds_total) * 1000) / 10;

  const yesterday = [
    `${y.op_visits.toLocaleString('en-IN')} outpatient visits, ${updown(pct(y.op_visits, avg.op))}.`,
    `${y.admissions} admissions and ${y.discharges} discharges. Bed occupancy closed at ${y.occupancy_pct}%.`,
    `${y.surgeries} surgeries, with ${y.ot_delays} theatre ${y.ot_delays === 1 ? 'delay' : 'delays'}.`,
    `Revenue ${crore(y.revenue)}, ${updown(pct(y.revenue, avg.rev))}. Collections ${crore(y.collections)}.`,
    y.claims_submitted == null
      ? 'Insurance claims for that day were not recorded in Basil.'
      : `${y.claims_submitted} insurance claims submitted; ${y.claims_rejected} rejected (${yRej.toFixed(1)}%, against ${(rej30.rate * 100).toFixed(1)}% over 30 days).`,
  ];
  const now = [
    `Right now: ${live.inpatients} inpatients, occupancy ${occNow}%, ${live.icu_occupied} of ${live.icu_total} ICU beds in use.`,
    `${live.op_today.toLocaleString('en-IN')} outpatients seen or waiting so far today; ${live.er_waiting} waiting in Emergency.`,
  ];
  const attention = [];
  if (live.alerts_critical) attention.push(`${live.alerts_critical} critical clinical ${live.alerts_critical === 1 ? 'alert is' : 'alerts are'} open. The treating doctors have been notified.`);
  for (const a of topAlerts) if (attention.length < 3 && a.severity !== 'critical') attention.push(a.title + '.');
  if (attention.length < 3 && overdue.n) attention.push(`${overdue.n} ${overdue.n === 1 ? 'bed has' : 'beds have'} waited over an hour for cleaning while patients may be waiting for admission.`);
  if (attention.length < 3 && live.ot_delayed) attention.push(`${live.ot_delayed} theatre ${live.ot_delayed === 1 ? 'case is' : 'cases are'} running late.`);
  const rev = openByCat.find((c) => c.category === 'revenue');
  if (attention.length < 3 && rev) attention.push(`${rev.n} revenue ${rev.n === 1 ? 'issue' : 'issues'} flagged for Finance: unbilled items and claims at risk.`);

  const script = [
    `${greeting}${name ? ', ' + name : ''}. This is your ${hospital.name} briefing.`,
    'Yesterday:', ...yesterday, ...now,
    attention.length ? `${attention.length === 1 ? 'One thing needs' : `${['', '', 'Two', 'Three'][attention.length]} things need`} your attention.` : 'Nothing needs your attention right now.',
    ...attention.map((a, i) => `${i + 1}. ${a}`),
    'That is all for now. I will keep watching.',
  ];
  const pctOf = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  const sections = [
    { key: 'summary', title: 'Executive summary', lines: [yesterday[0], yesterday[1], now[0]] },
    { key: 'critical', title: 'Critical alerts', lines: critical.length ? critical.map((c) => `${c.title}. ${c.why || ''}`.trim()) : ['No critical alerts are open.'] },
    { key: 'clinical', title: 'Clinical overview', lines: [
      `${live.inpatients} patients in the hospital; ${live.icu_occupied} of ${live.icu_total} critical-care beds in use (${pctOf(live.icu_occupied, live.icu_total)}%).`,
      `Yesterday: ${y.admissions} admissions and ${y.discharges} discharges. Today so far: ${live.admissions_today} admissions, ${live.discharges_today} discharges.`,
    ] },
    { key: 'beds', title: 'Bed occupancy', lines: [
      `Occupancy now ${occNow}% (${live.beds_occupied} of ${live.beds_total}); ${live.beds_vacant} free and ${live.beds_cleaning} being cleaned. Yesterday closed at ${y.occupancy_pct}%.`,
      ...buildings.map((b) => `${b.name}: ${b.occupied} of ${b.beds} occupied (${pctOf(b.occupied, b.beds)}%).`),
    ] },
    { key: 'er', title: 'Emergency department', lines: [
      `Yesterday ${y.er_visits} Emergency visits. Today so far ${live.er_today}; ${live.er_waiting} waiting to be seen${live.er_red_waiting ? `, ${live.er_red_waiting} of them red (most urgent)` : ''}.`,
    ] },
    { key: 'ot', title: 'Theatre operations', lines: [
      `Yesterday ${y.surgeries} surgeries with ${y.ot_delays} late ${y.ot_delays === 1 ? 'start' : 'starts'}.`,
      `Today: ${live.ot_done} of ${live.ot_total} done, ${live.ot_running} running${live.ot_delayed ? `, ${live.ot_delayed} running late` : ''}.`,
    ] },
    { key: 'finance', title: 'Financial performance', lines: [yesterday[3], yesterday[4], `Billed today so far ${crore(live.billed_today)}.`] },
    { key: 'actions', title: 'Recommended actions', note: 'From the AI alerts. Each action is for the named team to confirm.', lines: actions.length ? actions.map((a) => `${a.action} (${a.title})`) : ['No actions pending.'] },
  ];
  const kpis = [
    { label: 'Bed occupancy now', value: `${occNow}%` },
    { label: 'Critical-care beds in use', value: `${live.icu_occupied}/${live.icu_total}` },
    { label: 'Outpatients yesterday', value: y.op_visits.toLocaleString('en-IN') },
    { label: 'Revenue yesterday', value: crore(y.revenue) },
  ];
  res.json({ greeting, day: y.day, generatedAt: new Date(), yesterday, now, attention, script, sections, kpis, voiceNote: 'Preview voice. The live system uses the founder\'s voice only with written consent, labelled as AI.' });
}));

export default router;
