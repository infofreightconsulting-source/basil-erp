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
import { SevTag, KpiCard, Loading, ErrorState, Section } from '../components/Bits.jsx';
import { crore, fmtNum, pct, time, ago, CATEGORY } from '../util.js';
import { useCommandCharts, prefersReducedMotion } from '../components/useCommandCharts.js';
import DeptBars from '../components/DeptBars.jsx';

const BED_LABEL = { occupied: 'Occupied', cleaning: 'Being cleaned', vacant: 'Free', blocked: 'Blocked' };
const EVENT_ICON = { OP: Stethoscope, Laboratory: FlaskConical, Nursing: Activity, Emergency: Siren, Inpatient: BedDouble, Housekeeping: Sparkles, 'Operation theatre': Scissors, 'Access control': DoorOpen, 'AI monitor': BellRing };
const EVENT_STATUS = {
  'op.checkin': ['Checked in', 'text-brand-700'], 'lab.result': ['Resulted', 'text-brand-700'], 'vitals.recorded': ['Recorded', 'text-brand-700'],
  'er.arrival': ['Arrived', 'text-sev-high'], 'ip.discharge': ['Discharged', 'text-sev-ok'], 'ip.admit': ['Admitted', 'text-brand-700'],
  'bed.ready': ['Ready', 'text-sev-ok'], 'ot.started': ['Started', 'text-brand-700'], 'ot.completed': ['Completed', 'text-sev-ok'],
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
      <span className={`inline-flex items-center gap-1.5 font-semibold ${text}`} role="status" aria-live="polite">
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
    <div className="rounded-xl border border-ink-line bg-white p-3 text-[13px] shadow-pop">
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
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 rounded-lg px-2 py-1.5 hover:bg-brand-50 md:grid-cols-[200px_96px_1fr]" tabIndex={0}
      aria-label={`${w.name}: ${w.occupied} of ${w.beds} occupied, ${w.cleaning} being cleaned, ${w.vacant} free, ${w.blocked} blocked`}>
      <div className="truncate text-sm font-medium" title={w.name}>{w.name}</div>
      <div className="num text-right text-sm text-ink-soft md:text-left">{w.occupied}/{w.beds} <span className="text-ink-faint">· {occ}%</span></div>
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[30px] font-semibold leading-tight tracking-tight">Command centre</h1>
          <p className="mt-1.5 text-[15px] text-ink-soft">{d.hospital.name}, {d.hospital.city} · {d.hospital.beds_total} beds{updated ? ` · updated ${time(updated)}` : ''}</p>
        </div>
        {me.user.modules.includes('briefing') && <Link to="/briefing" className="btn btn-primary px-5 py-2.5"><Play className="h-4 w-4" aria-hidden />Play the morning briefing</Link>}
      </div>

      <div className="grid grid-cols-1 gap-4 min-[600px]:grid-cols-2 min-[900px]:grid-cols-3 2xl:grid-cols-6">
        <KpiCard icon={BedDouble} tint="bg-blue-100 text-blue-700" label="Inpatients" value={fmtNum(live.inpatients)} unit={`${occ}% full`} note={`${live.beds_vacant} beds free · ${live.beds_cleaning} being cleaned`} />
        <KpiCard icon={HeartPulse} tint="bg-rose-100 text-rose-700" label="ICU beds in use" value={`${live.icu_occupied}/${live.icu_total}`} note={`${pct(live.icu_occupied, live.icu_total)}% of critical-care beds`} tone={live.icu_occupied / live.icu_total > 0.92 ? 'text-sev-high' : ''} />
        <KpiCard icon={Stethoscope} tint="bg-indigo-100 text-indigo-700" label="Outpatients today" value={fmtNum(live.op_today)} note={`${live.op_waiting} waiting now · average wait ${live.op_wait_min} min`} />
        <KpiCard icon={Siren} tint="bg-amber-100 text-amber-800" label="Emergency today" value={fmtNum(live.er_today)} note={live.er_red_waiting ? `${live.er_red_waiting} red-triage waiting` : `${live.er_waiting} waiting to be seen`} tone={live.er_red_waiting ? 'text-sev-critical' : ''} />
        <KpiCard icon={Scissors} tint="bg-sky-100 text-sky-700" label="Theatres" value={`${live.ot_done}/${live.ot_total}`} unit="done" note={`${live.ot_running} running${live.ot_delayed ? ` · ${live.ot_delayed} running late` : ''}`} />
        <KpiCard icon={IndianRupee} tint="bg-emerald-100 text-emerald-700" label="Billed today" value={crore(live.billed_today)} note={`${crore(live.collected_today)} collected · yesterday ${crore(y.revenue)}`} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Section title="Every bed, right now" icon={BedDouble} action={
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-soft">
            {Object.entries(BED_LABEL).map(([k, l]) => <span key={k} className="flex items-center gap-1.5"><span className={`h-3 w-3 rounded-[3px] bg-bed-${k}`} aria-hidden />{l}</span>)}
          </div>
        }>
          <p className="-mt-1 mb-4 text-[13px] text-ink-soft">Each square is one bed. Hover over a bed to see its details.</p>
          <div className="space-y-5">
            {d.buildings.map((b) => (
              <div key={b.id} className="rounded-xl border border-ink-line p-3 sm:p-4">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 px-2">
                  <h3 className="flex items-center gap-2 font-display text-base font-semibold"><Building2 className="h-4 w-4 text-brand-600" aria-hidden />{b.name}</h3>
                  <span className="num text-[13px] text-ink-soft">{b.occupied} of {b.beds} occupied · {pct(b.occupied, b.beds)}%</span>
                </div>
                {d.wards.filter((w) => w.building_id === b.id).map((w) => <WardRow key={w.id} w={w} beds={beds[w.id]} />)}
              </div>
            ))}
          </div>
        </Section>

        <div className="flex min-w-0 flex-col gap-6">
          <Section title="What the AI is flagging" icon={BellRing} action={me.user.modules.includes('alerts') && <Link to="/alerts" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">View all alerts ({live.alerts_open})<ArrowRight className="h-4 w-4" aria-hidden /></Link>}>
            {d.alerts.length === 0 ? <p className="text-[15px] text-ink-soft">Nothing needs attention right now.</p> : (
              <ul className="space-y-2.5">
                {d.alerts.map((a) => (
                  <li key={a.id}>
                    <button onClick={() => me.user.modules.includes('alerts') && nav(`/alerts?focus=${a.id}`)}
                      className="w-full rounded-xl border border-ink-line p-3.5 text-left transition hover:border-brand-600 hover:bg-brand-50">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <SevTag severity={a.severity} />
                        <span className="text-xs text-ink-soft">{CATEGORY[a.category]} · {ago(a.created_at)}{a.escalated ? ' · moved up' : ''}</span>
                      </div>
                      <p className="mt-1.5 text-[15px] font-semibold leading-snug">{a.title}</p>
                      {a.why && <p className="mt-0.5 text-[13px] leading-snug text-ink-soft">{a.why}</p>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Live across the hospital" icon={Activity} className="flex min-h-0 flex-1 flex-col" action={<span className="num text-[13px] text-ink-soft">{fmtNum(live.events_today)} events today</span>}>
            {buffer.length > 0 && (
              <button onClick={showBuffered} className="mb-2 w-full rounded-lg bg-brand-100 py-1.5 text-sm font-semibold text-brand-700">{buffer.length} new {buffer.length === 1 ? 'event' : 'events'} · show</button>
            )}
            <ul ref={feedRef} className="-mx-2 max-h-[460px] divide-y divide-ink-line overflow-y-auto" aria-live="off">
              {events.map((e) => {
                const Icon = EVENT_ICON[e.module] || Activity;
                const [label, cls] = statusOf(e);
                return (
                  <li key={e.id} className={`grid grid-cols-[28px_1fr] gap-3 px-2 py-2.5 ${e.fresh ? 'flash' : ''}`}>
                    <span className="mt-0.5 grid h-7 w-7 place-items-center rounded-lg bg-brand-50 text-brand-700"><Icon className="h-3.5 w-3.5" aria-hidden /></span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-soft"><span className="num">{time(e.created_at)}</span><span>· {e.module}</span><span className={`ml-auto font-semibold ${cls}`}>{label}</span></div>
                      <p className="mt-0.5 text-sm leading-snug">{e.summary}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Section>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Section title="Outpatients by department today" icon={Stethoscope} action={badge}>
          {!charts.data ? (charts.error ? <ErrorState message={charts.error} onRetry={charts.refresh} /> : <Loading rows={4} />)
            : <DeptBars departments={charts.data.departments} />}
        </Section>
        <Section title="Last 30 days: revenue and outpatient visits" icon={IndianRupee} action={badge}>
          {cmp && (
            <p className="-mt-1 mb-3 text-[13px] text-ink-soft">
              Yesterday ({shortDay(cmp.yesterday.day)}): revenue {crore(cmp.yesterday.revenue)} <span className="font-semibold text-ink">{signed(change(cmp.yesterday.revenue, cmp.avg7.revenue))}</span>,
              {' '}outpatients {fmtNum(cmp.yesterday.op_visits)} <span className="font-semibold text-ink">{signed(change(cmp.yesterday.op_visits, cmp.avg7.op_visits))}</span>
              {' '}against the average of the {cmp.avg7.days} days before it ({shortDay(cmp.avg7.from_day)}–{shortDay(cmp.avg7.to_day)}).
            </p>
          )}
          <div className="h-80">
            {!charts.data ? (charts.error ? <ErrorState message={charts.error} onRetry={charts.refresh} /> : <Loading rows={4} />) : (
              <ResponsiveContainer>
                <ComposedChart data={trend} margin={{ top: 8, right: 8, left: 4, bottom: 16 }}>
                  <CartesianGrid stroke="#E5EDF9" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475C7A' }} interval={4} tickLine={false} axisLine={false} label={{ value: 'Date', position: 'insideBottom', offset: -8, fill: '#475C7A', fontSize: 12 }} />
                  <YAxis yAxisId="r" domain={[0, 'auto']} tick={{ fontSize: 12, fill: '#475C7A' }} tickLine={false} axisLine={false} label={{ value: 'Revenue (₹ crore)', angle: -90, position: 'insideLeft', fill: '#475C7A', fontSize: 12, dy: 50 }} />
                  <YAxis yAxisId="o" orientation="right" domain={[0, 'auto']} allowDecimals={false} tick={{ fontSize: 12, fill: '#475C7A' }} tickLine={false} axisLine={false} label={{ value: 'Outpatient visits', angle: 90, position: 'insideRight', fill: '#475C7A', fontSize: 12, dy: 45 }} />
                  <Tooltip content={<TrendTip />} cursor={{ fill: '#EEF3FB' }} />
                  <Legend verticalAlign="top" height={30} wrapperStyle={{ fontSize: 13 }} />
                  <Bar yAxisId="r" dataKey="revenueCr" name="Revenue (₹ crore)" fill="#93B4F5" radius={[4, 4, 0, 0]} isAnimationActive={!reduced} animationDuration={450} animationEasing="ease-out">
                    {trend.map((t) => <Cell key={t.day} fill="#93B4F5" stroke={t.today ? '#2563EB' : 'none'} strokeDasharray={t.today ? '4 3' : undefined} strokeWidth={t.today ? 1.5 : 0} />)}
                  </Bar>
                  <Line yAxisId="o" dataKey="op_visits" name="Outpatient visits" stroke="#0B1B3F" strokeWidth={2.4} dot={false} isAnimationActive={!reduced} animationDuration={450} animationEasing="ease-out" />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
          <p className="mt-2 text-xs text-ink-soft">The last bar is today so far (dashed outline). It grows as bills are raised and visits are registered, and becomes a full day at midnight IST.</p>
        </Section>
      </div>
    </div>
  );
}
