// The COO's operations dashboard: beds, flow, theatres, waiting times, staffing and money, for today, this week or
// this month, each against the period before. Every figure is counted from the hospital's records: completed days
// from daily_stats, today from the live tables. Targets used for "within target" are listed in TARGETS and shown
// on screen; the hospital sets them (they are defaults until it does). Suggestions are rules over these figures.
import { Router } from 'express';
import { one, many } from '../db.js';
import { requireModule, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { liveToday } from '../routes/command.js';

const router = Router();
router.use(requireModule('command'));

const D = `(now() AT TIME ZONE 'Asia/Kolkata')::date`;
const TS = (d) => `((${d})::timestamp AT TIME ZONE 'Asia/Kolkata')`;
export const TARGETS = { opWait: 30, erSeen: 15, labUrgent: 60, imaging: 240, turnaround: 60 };
const PERIODS = { today: 0, week: 6, month: null };

// Start of the period (an IST date) and the length in days, so the period before can be the same length.
async function window(period) {
  const start = period === 'month' ? `date_trunc('month', ${D})::date` : `(${D} - ${PERIODS[period] ?? 0})`;
  return one(`SELECT (${start})::text AS start`);
}

router.get('/overview', wrap(async (req, res) => {
  const period = ['today', 'week', 'month'].includes(req.query.period) ? req.query.period : 'today';
  const w = await window(period);
  const start = `'${w.start}'::date`;
  const days = `(${D} - ${start} + 1)`;
  const pStart = `(${start} - ${days})`;
  // For "today" the comparison is yesterday up to the same time; for longer periods it is the same number of days before.
  const prevEnd = period === 'today' ? `now() - interval '1 day'` : TS(start);

  const live = await liveToday();
  const [beds, flow, prev, yesterdayOcc, wards, trend, months, staff, kpi, prevKpi, alerts, snap] = await Promise.all([
    one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE status='occupied')::int AS occupied, count(*) FILTER (WHERE status='vacant')::int AS free,
                count(*) FILTER (WHERE status='cleaning')::int AS cleaning, count(*) FILTER (WHERE status='blocked')::int AS blocked FROM beds`),
    one(`SELECT
      (SELECT count(*) FROM op_visits WHERE visit_at >= ${TS(start)} AND status NOT IN ('cancelled','booked','no_show'))::int AS op,
      (SELECT count(*) FROM admissions WHERE admitted_at >= ${TS(start)})::int AS admissions,
      (SELECT count(*) FROM admissions WHERE discharged_at >= ${TS(start)})::int AS discharges,
      (SELECT count(*) FROM ot_cases WHERE scheduled_at >= ${TS(start)} AND scheduled_at < ${TS(`${D} + 1`)})::int AS ot_total,
      (SELECT count(*) FROM ot_cases WHERE scheduled_at >= ${TS(start)} AND status='done')::int AS ot_done,
      (SELECT COALESCE(sum(amount),0) FROM bills WHERE created_at >= ${TS(start)})::bigint AS revenue`),
    one(`SELECT
      (SELECT count(*) FROM op_visits WHERE visit_at >= ${TS(pStart)} AND visit_at < ${prevEnd} AND status NOT IN ('cancelled','booked','no_show'))::int AS op,
      (SELECT count(*) FROM admissions WHERE admitted_at >= ${TS(pStart)} AND admitted_at < ${prevEnd})::int AS admissions,
      (SELECT count(*) FROM admissions WHERE discharged_at >= ${TS(pStart)} AND discharged_at < ${prevEnd})::int AS discharges,
      (SELECT count(*) FROM ot_cases WHERE scheduled_at >= ${TS(pStart)} AND scheduled_at < ${prevEnd} AND status='done')::int AS ot_done,
      (SELECT COALESCE(sum(amount),0) FROM bills WHERE created_at >= ${TS(pStart)} AND created_at < ${prevEnd})::bigint AS revenue,
      (SELECT min(created_at) FROM bills) <= ${TS(pStart)} AS billing_covers`),
    one(`SELECT occupancy_pct::float AS pct FROM daily_stats WHERE day < ${D} ORDER BY day DESC LIMIT 1`),
    many(`SELECT w.id, w.name, w.kind, count(b.id)::int AS beds, count(b.id) FILTER (WHERE b.status='occupied')::int AS occupied,
                 count(b.id) FILTER (WHERE b.status='vacant')::int AS free, count(b.id) FILTER (WHERE b.status='cleaning')::int AS cleaning
            FROM wards w JOIN beds b ON b.ward_id=w.id WHERE w.kind NOT IN ('er','daycare') GROUP BY w.id ORDER BY w.kind IN ('icu','hdu','picu','nicu') DESC, w.name`),
    many(`SELECT to_char(day, 'DD Mon') AS label, occupancy_pct::float AS occupancy, admissions, discharges, op_visits AS op
            FROM daily_stats WHERE day >= ${D} - 7 AND day < ${D} ORDER BY day`),
    many(`SELECT to_char(date_trunc('month', day), 'Mon') AS label, sum(revenue)::bigint AS value
            FROM daily_stats WHERE day >= (date_trunc('month', ${D}) - interval '5 months')::date GROUP BY date_trunc('month', day) ORDER BY date_trunc('month', day)`),
    many(`SELECT CASE WHEN s.role_code='nurse' THEN 'nurse' WHEN s.role_code='doctor' THEN 'doctor' ELSE 'other' END AS grp, a.status, count(*)::int AS n
            FROM attendance a JOIN staff s ON s.id=a.staff_id WHERE a.day=${D} AND a.status <> 'off' GROUP BY 1, 2`),
    kpis(TS(start), 'now()', live),
    kpis(TS(pStart), prevEnd),
    many(`SELECT id, severity, title, created_at, route_role FROM alerts WHERE category='operations' AND status IN ('open','acknowledged')
            ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, created_at DESC LIMIT 5`),
    one(`SELECT (SELECT count(*) FROM alerts WHERE category='operations' AND status IN ('open','acknowledged'))::int AS ops_alerts,
                (SELECT count(*) FROM alerts WHERE category='operations' AND status IN ('open','acknowledged') AND severity IN ('critical','high'))::int AS ops_urgent,
                (SELECT count(*) FROM imaging_orders WHERE status IN ('performed') AND performed_at < now() - interval '${TARGETS.imaging} minutes')::int AS reports_late,
                (SELECT count(*) FROM lab_orders WHERE priority IN ('urgent','stat') AND status NOT IN ('resulted','cancelled') AND collected_at < now() - interval '${TARGETS.labUrgent} minutes')::int AS labs_late`),
  ]);

  // Today's figures for completed days come from the live tables; the trend adds today as its last point.
  const occ = beds.total ? Math.round((beds.occupied / beds.total) * 1000) / 10 : 0;
  const occY = yesterdayOcc?.pct ?? occ;
  trend.push({ label: 'Today', occupancy: occ, admissions: live.admissions_today, discharges: live.discharges_today, op: live.op_today, partial: true });
  const mPts = months.map((m) => ({ label: m.label, value: Number(m.value) }));
  const thisMonth = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'Asia/Kolkata' }).format(new Date());
  const cur = mPts.find((m) => m.label === thisMonth);
  if (cur) { cur.value += Number(live.billed_today); cur.partial = true; } else mPts.push({ label: thisMonth, value: Number(live.billed_today), partial: true });

  const st = { present: 0, late: 0, absent: 0, leave: 0 };
  const nurses = { present: 0, late: 0, absent: 0, leave: 0 };
  for (const r of staff) { st[r.status] = (st[r.status] || 0) + r.n; if (r.grp === 'nurse') nurses[r.status] = (nurses[r.status] || 0) + r.n; }

  const wardRows = wards.map((x) => {
    const pct = x.beds ? Math.round((x.occupied / x.beds) * 1000) / 10 : 0;
    return { id: x.id, name: x.name, kind: x.kind, beds: x.beds, occupied: x.occupied, free: x.free, cleaning: x.cleaning, pct };
  });

  const diff = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);
  const res2 = {
    period, asOf: new Date().toISOString(), targets: TARGETS,
    tiles: {
      occupancy: { value: occ, occupied: beds.occupied, total: beds.total, change: Math.round((occ - occY) * 10) / 10 },
      inpatients: { value: beds.occupied, change: beds.occupied - Math.round((occY / 100) * beds.total) },
      outpatients: { value: flow.op, change: diff(flow.op, prev.op) },
      surgeries: { done: flow.ot_done, total: flow.ot_total, change: diff(flow.ot_done, prev.ot_done) },
      discharges: { value: flow.discharges, change: flow.discharges - prev.discharges },
      revenue: { value: Number(flow.revenue), change: prev.billing_covers ? diff(Number(flow.revenue), Number(prev.revenue)) : null },
      admissions: { value: flow.admissions, change: flow.admissions - prev.admissions },
    },
    beds, trend, wards: wardRows, revenueMonths: mPts,
    staffing: { ...st, onDuty: st.present + st.late, nurses },
    kpis: {
      opWait: { value: kpi.op_wait, prev: prevKpi.op_wait },
      turnaround: { value: kpi.turnaround, prev: prevKpi.turnaround, samples: kpi.turnaround_n },
      otUse: { value: kpi.ot_use, prev: prevKpi.ot_use },
      withinTarget: { value: kpi.within, prev: prevKpi.within, parts: kpi.parts },
    },
    alerts, snapshot: { ...snap, erWaiting: live.er_waiting, opWaiting: live.op_waiting, cleaning: beds.cleaning, blocked: beds.blocked },
  };
  res2.suggestions = suggest(res2);
  await audit(req, 'ops.dashboard.view', 'dashboard', null, { period });
  res.json(res2);
}));

// Waiting, bed turnaround, theatre use and the share of work done within target, between two instants.
async function kpis(f, t0, live = null) {
  const from = `(${f})`; const to = `(${t0})`;
  const r = await one(`SELECT
    (SELECT round(avg(avg_op_wait_min)) FROM daily_stats WHERE day >= (${from} AT TIME ZONE 'Asia/Kolkata')::date AND day < (${to} AT TIME ZONE 'Asia/Kolkata')::date)::int AS op_wait,
    (SELECT count(*) FILTER (WHERE called_at - checked_in_at <= interval '${TARGETS.opWait} minutes')::float / nullif(count(*),0) FROM op_visits WHERE checked_in_at >= ${from} AND checked_in_at < ${to} AND called_at IS NOT NULL) AS op_ok,
    (SELECT count(*) FILTER (WHERE seen_at - arrived_at <= interval '${TARGETS.erSeen} minutes')::float / nullif(count(*),0) FROM er_visits WHERE arrived_at >= ${from} AND arrived_at < ${to} AND seen_at IS NOT NULL) AS er_ok,
    (SELECT count(*) FILTER (WHERE resulted_at - collected_at <= interval '${TARGETS.labUrgent} minutes')::float / nullif(count(*),0) FROM lab_orders WHERE priority IN ('urgent','stat') AND collected_at >= ${from} AND collected_at < ${to} AND resulted_at IS NOT NULL) AS lab_ok,
    (SELECT count(*) FILTER (WHERE reported_at - performed_at <= interval '${TARGETS.imaging} minutes')::float / nullif(count(*),0) FROM imaging_orders WHERE performed_at >= ${from} AND performed_at < ${to} AND reported_at IS NOT NULL) AS img_ok,
    (SELECT round(sum(extract(epoch FROM ended_at - started_at)/60)) FROM ot_cases WHERE started_at >= ${from} AND started_at < ${to} AND ended_at IS NOT NULL)::int AS ot_minutes,
    (SELECT count(*) FROM ot_rooms)::int AS rooms,
    greatest(1, ceil(extract(epoch FROM ${to} - ${from}) / 86400))::int AS days`);
  // Bed turnaround: from a patient leaving a bed to the bed being cleaned and ready (housekeeping's bed.ready events).
  const t = await one(`SELECT round(avg((payload->>'minutes')::numeric))::int AS mins, count(*)::int AS n
      FROM events WHERE type='bed.ready' AND payload ? 'minutes' AND created_at >= ${from} AND created_at < ${to}`);
  const parts = [['Outpatients seen within 30 min', r.op_ok], ['Emergency seen within 15 min', r.er_ok], ['Urgent lab results within 60 min', r.lab_ok], ['Scans reported within 4 hours', r.img_ok]]
    .filter(([, v]) => v != null).map(([label, v]) => ({ label, value: Math.round(v * 1000) / 10 }));
  // Theatre use: operating minutes against each theatre's 12-hour list (8 am to 8 pm).
  const hours = r.days * 12 * r.rooms * 60;
  return {
    // Today has no completed day yet: use the live average wait of those waiting now.
    op_wait: r.op_wait ?? (live ? live.op_wait_min : null), turnaround: t.mins, turnaround_n: t.n,
    ot_use: r.ot_minutes && hours ? Math.min(100, Math.round((r.ot_minutes / hours) * 1000) / 10) : null,
    within: parts.length ? Math.round((parts.reduce((n, p) => n + p.value, 0) / parts.length) * 10) / 10 : null, parts,
  };
}

// Plain rules over today's figures. Each says what was seen and what to look at; none is a forecast.
function suggest(d) {
  const out = [];
  const full = d.wards.filter((w) => w.pct >= 100 && ['icu', 'hdu', 'picu', 'nicu'].includes(w.kind));
  if (full.length) out.push({ text: `${full.map((w) => w.name).join(', ')} ${full.length > 1 ? 'are' : 'is'} full. Review step-down transfers so the next critical admission has a bed.`, link: '/command' });
  const tight = d.wards.filter((w) => w.pct >= 95 && w.pct < 100);
  if (tight.length) out.push({ text: `${tight.length} ward${tight.length > 1 ? 's are' : ' is'} at 95% or more (${tight.slice(0, 3).map((w) => w.name).join(', ')}${tight.length > 3 ? '…' : ''}). Plan the day's discharges early.`, link: '/command' });
  if (d.kpis.turnaround.value > d.targets.turnaround) out.push({ text: `Beds take ${d.kpis.turnaround.value} minutes on average between patients, against a target of ${d.targets.turnaround}. Check cleaning and discharge paperwork.`, link: '/command' });
  if (d.snapshot.reports_late + d.snapshot.labs_late) out.push({ text: `${d.snapshot.reports_late} scan report${d.snapshot.reports_late === 1 ? ' is' : 's are'} past 4 hours and ${d.snapshot.labs_late} urgent lab result${d.snapshot.labs_late === 1 ? ' is' : 's are'} past 60 minutes.`, link: '/alerts?category=operations' });
  if (d.kpis.opWait.value > d.targets.opWait) out.push({ text: `Outpatients wait ${d.kpis.opWait.value} minutes on average to be called, against ${d.targets.opWait}. ${d.snapshot.opWaiting} are waiting now.`, link: '/doctors?status=clinic' });
  const absent = d.staffing.nurses.absent;
  if (absent) out.push({ text: `${absent} nurse${absent > 1 ? 's are' : ' is'} absent today. Confirm cover for the critical care units first.`, link: '/hr' });
  if (d.snapshot.ops_urgent) out.push({ text: `${d.snapshot.ops_urgent} urgent operations alert${d.snapshot.ops_urgent > 1 ? 's are' : ' is'} open.`, link: '/alerts?category=operations' });
  return out.slice(0, 5);
}

export default router;
