import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ResponsiveContainer, ComposedChart, Bar, Cell, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import {
  BedDouble, HeartPulse, Stethoscope, Siren, Scissors, IndianRupee, Play, BellRing, Activity, FlaskConical, DoorOpen,
  Sparkles, ArrowRight, Building2, RotateCw,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAutoRefresh, useLive } from '../components/live.js';
import { SevTag, KpiCard, Loading, ErrorState, Section, Delta } from '../components/Bits.jsx';
import { crore, fmtNum, pct, time, ago, CATEGORY } from '../util.js';
import { useCommandCharts, prefersReducedMotion } from '../components/useCommandCharts.js';
import DeptBars from '../components/DeptBars.jsx';

const BED_LABEL = { occupied: 'Occupied', cleaning: 'Being cleaned', vacant: 'Free', blocked: 'Blocked' };
const EVENT_ICON = { OP: Stethoscope, Laboratory: FlaskConical, Nursing: Activity, Emergency: Siren, Inpatient: BedDouble, Housekeeping: Sparkles, 'Operation theatre': Scissors, 'Access control': DoorOpen, 'AI monitor': BellRing };
const EVENT_STATUS = {
  'op.checkin': ['Checked in', 'text-brand-700'], 'lab.result': ['Resulted', 'text-brand-700'], 'vitals.recorded': ['Recorded', 'text-brand-700'],
  'er.arrival': ['Arrived', 'text-sev-high'], 'ip.discharge': ['Discharged', 'text-sev-ok'], 'ip.admit': ['Admitted', 'text-brand-700'],
  'bed.ready': ['Ready', 'text-sev-ok'], 'ot.started': ['Started', 'text-brand-700'], 'ot.completed': ['Completed', 'text-sev-ok'],
  'med.prescribed': ['Prescribed', 'text-brand-700'], 'med.dispensed': ['Dispensed', 'text-sev-ok'], 'stock.low': ['Low stock', 'text-sev-high'],
  'bill.finalised': ['Billed', 'text-brand-700'], 'bill.payment': ['Paid', 'text-sev-ok'], 'patient.registered': ['Registered', 'text-brand-700'],
  'lab.ordered': ['Ordered', 'text-brand-700'], 'lab.collected': ['Collected', 'text-brand-700'], 'ip.discharge_planned': ['Discharge planned', 'text-brand-700'],
  'op.called': ['Called in', 'text-brand-700'], 'op.completed': ['Completed', 'text-sev-ok'], 'day.closed': ['Day closed', 'text-ink-soft'],
  'door.granted': ['Granted', 'text-sev-ok'], 'door.denied': ['Denied', 'text-sev-critical'], 'door.held_open': ['Held open', 'text-sev-high'],
};
const statusOf = (e) => {
  if (e.type === 'lab.result' && /\((critical)\)/.test(e.summary)) return ['Critical result', 'text-sev-critical'];
  if (e.type === 'lab.result' && /\((high|low)\)/.test(e.summary)) return ['Abnormal', 'text-sev-high'];
  return EVENT_STATUS[e.type] || (e.type.startsWith('alert.') ? ['Alert updated', 'text-brand-700'] : ['Recorded', 'text-ink-soft']);
};

const LIVE_STATE = {
  live: ['Live', 'bg-sev-ok', 'text-sev-ok'],
  reconnecting: ['Reconnecting', 'bg-sev-highDot', 'text-sev-high'],
  paused: ['Paused', 'bg-slate-400', 'text-ink-soft'],
  offline: ['Offline', 'bg-slate-400', 'text-ink-soft'],
};
// Shown on each graph. "Live" only when the live connection and the last fetch both worked.
function LiveBadge({ status, updatedAt, onRefresh }) {
  const [label, dot, text] = LIVE_STATE[status] || LIVE_STATE.offline;
  return (
    <span className="flex items-center gap-2 text-[12px]">
      <span className={`inline-flex items-center gap-1.5 font-medium ${text}`} role="status" aria-live="polite">
        <span className={`h-2 w-2 rounded-full ${dot} ${status === 'live' ? 'motion-safe:animate-pulse' : ''}`} aria-hidden />{label}
      </span>
      {updatedAt && <span className="text-ink-soft">Updated {updatedAt.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })}</span>}
      <button type="button" onClick={onRefresh} className="rounded-md p-1 text-ink-soft hover:bg-brand-50 hover:text-ink" aria-label="Refresh this graph now" title="Refresh now">
        <RotateCw className="h-3.5 w-3.5" aria-hidden />
      </button>
    </span>
  );
}

const lakhCr = (v) => `₹${(v / 1e7).toFixed(2)} crore`;
function TrendTip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg bg-white p-2.5 text-[12.5px] shadow-pop">
      <div className="font-semibold">{p.label}{p.today ? ' · today so far' : ''}</div>
      <dl className="mt-1.5 grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 text-ink-soft">
        <dt>Revenue billed</dt><dd className="num text-right font-semibold text-ink">{lakhCr(p.revenue)}</dd>
        <dt />
        <dd className="num text-right text-xs">₹{Number(p.revenue).toLocaleString('en-IN')}</dd>
        <dt>Outpatient visits</dt><dd className="num text-right font-semibold text-ink">{fmtNum(p.op_visits)}</dd>
      </dl>
      {p.today && <div className="mt-1.5 text-xs text-ink-soft">Still counting: today ends at midnight IST.</div>}
    </div>
  );
}
const change = (now, then) => (then ? Math.round(((now - then) / then) * 100) : null);
const signed = (n) => (n == null ? '' : `${n >= 0 ? '+' : '−'}${Math.abs(n)}%`);
const shortDay = (iso) => new Date(`${iso}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' });

function WardRow({ w, beds }) {
  const list = beds || [];
  const order = { occupied: 0, cleaning: 1, blocked: 2, vacant: 3 };
  const sorted = [...list].sort((a, b) => order[a.status] - order[b.status]);
  const occ = pct(w.occupied, w.beds);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 rounded-lg px-2 py-1.5 hover:bg-surface-hover md:grid-cols-[200px_96px_1fr]" tabIndex={0}
      aria-label={`${w.name}: ${w.occupied} of ${w.beds} occupied, ${w.cleaning} being cleaned, ${w.vacant} free, ${w.blocked} blocked`}>
      <div className="truncate text-[13px]" title={w.name}>{w.name}</div>
      <div className="num text-right text-[12.5px] text-ink-soft md:text-left">{w.occupied}/{w.beds} <span className="text-ink-faint">· {occ}%</span></div>
      <div className="col-span-2 flex flex-wrap gap-[3px] md:col-span-1" aria-hidden>
        {sorted.length
          ? sorted.map((b) => (
            <span key={b.id} className={`h-[11px] w-[11px] rounded-[3px] bg-bed-${b.status}`}
              title={`Bed ${b.code} · ${BED_LABEL[b.status]} for ${b.mins < 60 ? `${b.mins} min` : `${Math.round(b.mins / 60)} h`}${b.patient ? ` · ${b.patient} — ${b.diagnosis}` : ''}`} />
          ))
          : [...Array(w.occupied).fill('occupied'), ...Array(w.cleaning).fill('cleaning'), ...Array(w.blocked).fill('blocked'), ...Array(w.vacant).fill('vacant')]
            .map((s, i) => <span key={i} className={`h-[11px] w-[11px] rounded-[3px] bg-bed-${s}`} />)}
      </div>
    </div>
  );
}

export default function Command() {
  const { me } = useAuth();
  const nav = useNavigate();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [beds, setBeds] = useState({});
  const [events, setEvents] = useState([]);
  const [buffer, setBuffer] = useState([]);
  const [updated, setUpdated] = useState(null);
  const feedRef = useRef(null);
  const charts = useCommandCharts();
  const reduced = useMemo(prefersReducedMotion, []);
  const trend = useMemo(() => (charts.data?.trend || []).map((t) => ({ ...t, revenueCr: Math.round((t.revenue / 1e7) * 100) / 100 })), [charts.data]);

  const load = async () => {
    try {
      const [r, b] = await Promise.all([api('/command/overview'), api('/command/beds')]);
      setD(r);
      const byWard = {};
      for (const x of b.beds) (byWard[x.ward_id] ||= []).push(x);
      setBeds(byWard);
      setEvents((cur) => (cur.length ? cur : r.events));
      setUpdated(new Date());
      setErr('');
    } catch (e) { setErr(e.message); }
  };
  useAutoRefresh(load, 20000, ['alert']);
  // New events wait above the list while someone is reading further down, so the text never jumps.
  useLive('event', (e) => {
    const reading = feedRef.current && feedRef.current.scrollTop > 8;
    if (reading) setBuffer((b) => [{ ...e, fresh: true }, ...b].slice(0, 50));
    else setEvents((list) => [{ ...e, fresh: true }, ...list].slice(0, 60));
  });
  const showBuffered = () => { setEvents((l) => [...buffer, ...l].slice(0, 60)); setBuffer([]); feedRef.current?.scrollTo({ top: 0 }); };

  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={5} />;
  // KPI cards and graphs read the same snapshot, so they always agree.
  const live = charts.data?.live || d.live;
  const y = d.yesterday;
  const occ = pct(live.beds_occupied, live.beds_total);
  const cmp = charts.data?.compare;
  const badge = <LiveBadge status={charts.status} updatedAt={charts.updatedAt} onRefresh={charts.refresh} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold leading-tight">Command centre</h1>
          <p className="mt-1 max-w-3xl text-[13.5px] text-ink-soft">{d.hospital.name}, {d.hospital.city} · {d.hospital.beds_total} beds{updated ? ` · updated ${time(updated)}` : ''}</p>
        </div>
        {me.user.modules.includes('briefing') && <Link to="/briefing" className="btn btn-line"><Play className="h-3.5 w-3.5" aria-hidden />Morning briefing</Link>}
      </div>

      <div className="grid grid-cols-2 gap-3 min-[900px]:grid-cols-3 2xl:grid-cols-6">
        <KpiCard label="Inpatients" value={fmtNum(live.inpatients)} unit={`${occ}% full`} note={`${live.beds_vacant} beds free · ${live.beds_cleaning} being cleaned`} />
        <KpiCard label="ICU beds in use" value={`${live.icu_occupied}/${live.icu_total}`} note={`${pct(live.icu_occupied, live.icu_total)}% of critical-care beds`} tone={live.icu_occupied / live.icu_total > 0.92 ? 'text-sev-high' : ''} />
        <KpiCard label="Outpatients today" value={fmtNum(live.op_today)} note={`${live.op_waiting} waiting now · average wait ${live.op_wait_min} min`} />
        <KpiCard label="Emergency today" value={fmtNum(live.er_today)} note={live.er_red_waiting ? `${live.er_red_waiting} red-triage waiting` : `${live.er_waiting} waiting to be seen`} tone={live.er_red_waiting ? 'text-sev-critical' : ''} />
        <KpiCard label="Theatres" value={`${live.ot_done}/${live.ot_total}`} unit="done" note={`${live.ot_running} running${live.ot_delayed ? ` · ${live.ot_delayed} running late` : ''}`} />
        <KpiCard label="Billed today" value={crore(live.billed_today)} note={`${crore(live.collected_today)} collected · yesterday ${crore(y.revenue)}`} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Section title="Every bed, right now" info="Each square is one bed. Hover over a bed for its details." action={
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-ink-soft">
            {Object.entries(BED_LABEL).map(([k, l]) => <span key={k} className="flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-[2px] bg-bed-${k}`} aria-hidden />{l}</span>)}
          </div>
        }>
          <div className="divide-y divide-ink-line">
            {d.buildings.map((b) => (
              <div key={b.id} className="py-3 first:pt-0 last:pb-0">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 px-2">
                  <h3 className="text-[13.5px] font-semibold">{b.name}</h3>
                  <span className="num text-[12.5px] text-ink-soft">{b.occupied} of {b.beds} occupied · {pct(b.occupied, b.beds)}%</span>
                </div>
                {d.wards.filter((w) => w.building_id === b.id).map((w) => <WardRow key={w.id} w={w} beds={beds[w.id]} />)}
              </div>
            ))}
          </div>
        </Section>

        <div className="flex min-w-0 flex-col gap-5">
          <Section title="What the AI is flagging" info="The most urgent open alerts. Select one to open it." action={me.user.modules.includes('alerts') && <Link to="/alerts" className="text-[13px] text-brand-600 hover:underline">View all ({live.alerts_open})</Link>}>
            {d.alerts.length === 0 ? <p className="text-[14px] text-ink-soft">Nothing needs attention right now.</p> : (
              <ul className="-mx-4 -my-4 divide-y divide-ink-line sm:-mx-5">
                {d.alerts.map((a) => (
                  <li key={a.id}>
                    <button onClick={() => me.user.modules.includes('alerts') && nav(`/alerts?focus=${a.id}`)}
                      className="w-full px-4 py-3 text-left hover:bg-surface-hover sm:px-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <SevTag severity={a.severity} />
                        <span className="text-xs text-ink-soft">{CATEGORY[a.category]} · {ago(a.created_at)}{a.escalated ? ' · moved up' : ''}</span>
                      </div>
                      <p className="mt-1 text-[13.5px] font-medium leading-snug">{a.title}</p>
                      {a.why && <p className="mt-0.5 truncate text-[12.5px] leading-snug text-ink-soft" title={a.why}>{a.why}</p>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Live across the hospital" info="Every event as it is recorded. New events wait above the list while you read, so it never jumps." className="flex min-h-0 flex-1 flex-col" action={<span className="num text-[13px] text-ink-soft">{fmtNum(live.events_today)} events today</span>}>
            {buffer.length > 0 && (
              <button onClick={showBuffered} className="mb-2 w-full rounded-md bg-brand-100 py-1 text-[12.5px] font-medium text-brand-700">{buffer.length} new {buffer.length === 1 ? 'event' : 'events'} · show</button>
            )}
            <ul ref={feedRef} className="-mx-2 max-h-[460px] divide-y divide-ink-line overflow-y-auto" aria-live="off">
              {events.map((e) => {
                const Icon = EVENT_ICON[e.module] || Activity;
                const [label, cls] = statusOf(e);
                return (
                  <li key={e.id} className={`grid grid-cols-[16px_1fr] gap-2.5 px-2 py-2 ${e.fresh ? 'flash' : ''}`}>
                    <Icon className="mt-0.5 h-4 w-4 text-ink-faint" strokeWidth={1.8} aria-hidden />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-soft"><span className="num">{time(e.created_at)}</span><span>· {e.module}</span><span className={`ml-auto ${cls}`}>{label}</span></div>
                      <p className="mt-0.5 text-[13px] leading-snug">{e.summary}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Section>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Section title="Outpatients by department today" info="Patients registered today, seen or waiting, excluding no-shows. Hover over a bar for waiting, in consultation and completed. Counts start again at midnight IST." action={badge}>
          {!charts.data ? (charts.error ? <ErrorState message={charts.error} onRetry={charts.refresh} /> : <Loading rows={4} />)
            : <DeptBars departments={charts.data.departments} />}
        </Section>
        <Section title="Last 30 days: revenue and outpatient visits" info={cmp ? `The last bar is today so far (dashed outline) and grows as bills are raised and visits registered. Yesterday (${shortDay(cmp.yesterday.day)}) is compared with the average of the ${cmp.avg7.days} days before it (${shortDay(cmp.avg7.from_day)}–${shortDay(cmp.avg7.to_day)}).` : null} action={badge}>
          {cmp && (
            <div className="-mt-1 mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12.5px] text-ink-soft">
              <span>Yesterday revenue <span className="num font-medium text-ink">{crore(cmp.yesterday.revenue)}</span> <Delta value={change(cmp.yesterday.revenue, cmp.avg7.revenue)} /></span>
              <span>Outpatients <span className="num font-medium text-ink">{fmtNum(cmp.yesterday.op_visits)}</span> <Delta value={change(cmp.yesterday.op_visits, cmp.avg7.op_visits)} /></span>
              <span>vs previous 7 days</span>
            </div>
          )}
          <div className="h-80">
            {!charts.data ? (charts.error ? <ErrorState message={charts.error} onRetry={charts.refresh} /> : <Loading rows={4} />) : (
              <ResponsiveContainer>
                <ComposedChart data={trend} margin={{ top: 8, right: 8, left: 4, bottom: 16 }}>
                  <CartesianGrid stroke="#EDEDF0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#6E6E73' }} interval={4} tickLine={false} axisLine={false} label={{ value: 'Date', position: 'insideBottom', offset: -8, fill: '#6E6E73', fontSize: 12 }} />
                  <YAxis yAxisId="r" domain={[0, 'auto']} tick={{ fontSize: 12, fill: '#6E6E73' }} tickLine={false} axisLine={false} label={{ value: 'Revenue (₹ crore)', angle: -90, position: 'insideLeft', fill: '#6E6E73', fontSize: 12, dy: 50 }} />
                  <YAxis yAxisId="o" orientation="right" domain={[0, 'auto']} allowDecimals={false} tick={{ fontSize: 12, fill: '#6E6E73' }} tickLine={false} axisLine={false} label={{ value: 'Outpatient visits', angle: 90, position: 'insideRight', fill: '#6E6E73', fontSize: 12, dy: 45 }} />
                  <Tooltip content={<TrendTip />} cursor={{ fill: '#F2F2F5' }} />
                  <Legend verticalAlign="top" height={30} wrapperStyle={{ fontSize: 13 }} />
                  <Bar yAxisId="r" dataKey="revenueCr" name="Revenue (₹ crore)" fill="#A8C9F3" radius={[4, 4, 0, 0]} isAnimationActive={!reduced} animationDuration={450} animationEasing="ease-out">
                    {trend.map((t) => <Cell key={t.day} fill="#A8C9F3" stroke={t.today ? '#0071E3' : 'none'} strokeDasharray={t.today ? '4 3' : undefined} strokeWidth={t.today ? 1.5 : 0} />)}
                  </Bar>
                  <Line yAxisId="o" dataKey="op_visits" name="Outpatient visits" stroke="#1D1D1F" strokeWidth={2.4} dot={false} isAnimationActive={!reduced} animationDuration={450} animationEasing="ease-out" />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </Section>
      </div>
    </div>
  );
}
