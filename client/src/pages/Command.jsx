import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAutoRefresh, useLive } from '../components/live.js';
import { SevTag, Loading } from '../components/Bits.jsx';
import { crore, fmtNum, pct, time, ago, CATEGORY } from '../util.js';

function Vital({ label, value, unit, note, tone }) {
  return (
    <div className="min-w-0 px-5 py-4">
      <div className="text-xs text-ink-soft">{label}</div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className={`num text-[28px] font-semibold leading-none tracking-tight ${tone || ''}`}>{value}</span>
        {unit && <span className="text-sm text-ink-faint">{unit}</span>}
      </div>
      {note && <div className="mt-1.5 text-xs leading-snug text-ink-faint">{note}</div>}
    </div>
  );
}

function compare(now, then, unitWord = '') {
  if (!then) return '';
  const d = Math.round(((now - then) / then) * 100);
  return `${d >= 0 ? '+' : '−'}${Math.abs(d)}% vs yesterday${unitWord}`;
}

function WardRow({ w }) {
  const squares = [
    ...Array(w.occupied).fill('occupied'), ...Array(w.cleaning).fill('cleaning'),
    ...Array(w.blocked).fill('blocked'), ...Array(w.vacant).fill('vacant'),
  ];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_56px] items-center gap-x-3 gap-y-1 py-1 md:grid-cols-[minmax(0,180px)_56px_1fr]">
      <div className="truncate text-[13px] text-ink-soft" title={w.name}>{w.name}</div>
      <div className="num text-right text-[13px]">{w.occupied}/{w.beds}</div>
      <div className="col-span-2 flex flex-wrap gap-[3px] md:col-span-1">
        {squares.map((s, i) => <span key={i} className={`h-[9px] w-[9px] rounded-[2px] bg-bed-${s}`} />)}
      </div>
    </div>
  );
}

export default function Command() {
  const { me } = useAuth();
  const [d, setD] = useState(null);
  const [events, setEvents] = useState([]);
  const [updated, setUpdated] = useState(null);
  useAutoRefresh(async () => {
    const r = await api('/command/overview');
    setD(r);
    setEvents(r.events);
    setUpdated(new Date());
  }, 20000, ['alert']);
  useLive('event', (e) => setEvents((list) => [{ ...e, fresh: true }, ...list].slice(0, 40)));

  if (!d) return <Loading />;
  const { live, yesterday: y } = d;
  const occ = pct(live.beds_occupied, live.beds_total);
  const wardsBy = (bid) => d.wards.filter((w) => w.building_id === bid);
  const trend = d.trend.map((t) => ({ ...t, revenueCr: Math.round((t.revenue / 1e7) * 100) / 100 }));

  return (
    <div className="pb-10">
      <div className="flex flex-wrap items-end justify-between gap-3 px-6 pb-4 pt-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{d.hospital.name}</h1>
          <p className="mt-1 text-sm text-ink-soft">{d.hospital.city} · {d.hospital.beds_total} beds · live{updated ? `, updated ${time(updated)}` : ''}</p>
        </div>
        {me.user.modules.includes('briefing') && <Link to="/briefing" className="btn btn-primary">Play the morning briefing</Link>}
      </div>

      <div className="mx-6 grid grid-cols-2 divide-ink-line overflow-hidden rounded-lg border border-ink-line bg-white md:grid-cols-3 md:divide-x xl:grid-cols-6">
        <Vital label="Inpatients" value={fmtNum(live.inpatients)} unit={`· ${occ}%`} note={`${live.beds_vacant} beds free, ${live.beds_cleaning} being cleaned`} />
        <Vital label="ICU beds in use" value={`${live.icu_occupied}/${live.icu_total}`} note={`${pct(live.icu_occupied, live.icu_total)}% of critical care beds`} tone={live.icu_occupied / live.icu_total > 0.92 ? 'text-sev-high' : ''} />
        <Vital label="Outpatients today" value={fmtNum(live.op_today)} note={`${live.op_waiting} waiting now · avg wait ${live.op_wait_min} min`} />
        <Vital label="Emergency today" value={fmtNum(live.er_today)} note={live.er_red_waiting ? `${live.er_red_waiting} red-triage waiting` : `${live.er_waiting} waiting to be seen`} tone={live.er_red_waiting ? 'text-sev-critical' : ''} />
        <Vital label="Theatres" value={`${live.ot_done}/${live.ot_total}`} unit="done" note={`${live.ot_running} running${live.ot_delayed ? ` · ${live.ot_delayed} late` : ''}`} tone={live.ot_delayed ? 'text-sev-high' : ''} />
        <Vital label="Billed today" value={crore(live.billed_today)} note={`${crore(live.collected_today)} collected · yesterday ${crore(y.revenue)}`} />
      </div>

      <div className="mx-6 mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <section className="panel p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="panel-title">Every bed, right now</h2>
            <div className="flex gap-4 text-xs text-ink-soft">
              {[['occupied', 'Occupied'], ['cleaning', 'Being cleaned'], ['vacant', 'Free'], ['blocked', 'Blocked']].map(([k, l]) => (
                <span key={k} className="flex items-center gap-1.5"><span className={`h-[9px] w-[9px] rounded-[2px] bg-bed-${k}`} />{l}</span>
              ))}
            </div>
          </div>
          <div className="mt-4 space-y-5">
            {d.buildings.map((b) => (
              <div key={b.id}>
                <div className="mb-1.5 flex items-baseline justify-between border-b border-ink-line pb-1.5">
                  <span className="text-sm font-semibold">{b.name}</span>
                  <span className="num text-xs text-ink-soft">{b.occupied} of {b.beds} occupied · {pct(b.occupied, b.beds)}%</span>
                </div>
                {wardsBy(b.id).map((w) => <WardRow key={w.id} w={w} />)}
              </div>
            ))}
          </div>
        </section>

        <div className="flex min-w-0 flex-col gap-5">
          <section className="panel">
            <div className="flex items-baseline justify-between px-5 pt-4">
              <h2 className="panel-title">What the AI is flagging</h2>
              {me.user.modules.includes('alerts') && <Link to="/alerts" className="text-sm text-basil-700 hover:underline">Open all {live.alerts_open}</Link>}
            </div>
            <ul className="mt-2 divide-y divide-ink-line">
              {d.alerts.length === 0 && <li className="px-5 py-6 text-sm text-ink-faint">Nothing needs attention right now.</li>}
              {d.alerts.map((a) => (
                <li key={a.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <SevTag severity={a.severity} />
                    <span className="text-xs text-ink-faint">{CATEGORY[a.category]} · {ago(a.created_at)}{a.escalated ? ' · escalated' : ''}</span>
                  </div>
                  <p className="mt-1 text-sm font-medium leading-snug">{a.title}</p>
                  {a.why && <p className="mt-0.5 text-xs leading-snug text-ink-soft">{a.why}</p>}
                </li>
              ))}
            </ul>
          </section>

          <section className="panel flex min-h-0 flex-1 flex-col">
            <div className="flex items-baseline justify-between px-5 pt-4">
              <h2 className="panel-title">Live across the hospital</h2>
              <span className="num text-xs text-ink-faint">{fmtNum(live.events_today)} events today</span>
            </div>
            <ul className="mt-2 max-h-[420px] divide-y divide-ink-line overflow-y-auto">
              {events.map((e) => (
                <li key={e.id} className={`grid grid-cols-[44px_1fr] gap-2 px-5 py-2 ${e.fresh ? 'flash' : ''}`}>
                  <span className="num pt-px text-xs text-ink-faint">{time(e.created_at)}</span>
                  <span className="text-[13px] leading-snug"><span className="text-ink-faint">{e.module} · </span>{e.summary}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      <div className="mx-6 mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <section className="panel p-5">
          <h2 className="panel-title">Outpatients by department today</h2>
          <div className="mt-4 space-y-2">
            {d.deptOp.map((x) => (
              <div key={x.name} className="grid grid-cols-[150px_1fr_44px] items-center gap-3 text-[13px]">
                <span className="truncate text-ink-soft" title={x.name}>{x.name}</span>
                <span className="h-2.5 rounded-sm bg-basil-100">
                  <span className="block h-2.5 rounded-sm bg-basil-700" style={{ width: `${(x.visits / d.deptOp[0].visits) * 100}%` }} />
                </span>
                <span className="num text-right">{x.visits}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="panel p-5">
          <div className="flex items-baseline justify-between">
            <h2 className="panel-title">Last 30 days: revenue and outpatient visits</h2>
            <span className="text-xs text-ink-faint">Yesterday {compare(y.revenue, d.avg7.revenue).replace('yesterday', 'the 7-day average')}</span>
          </div>
          <div className="mt-3 h-64">
            <ResponsiveContainer>
              <ComposedChart data={trend} margin={{ top: 6, right: 4, left: -8, bottom: 0 }}>
                <CartesianGrid stroke="#E7ECE9" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#7C8A85' }} interval={4} tickLine={false} axisLine={false} />
                <YAxis yAxisId="r" tick={{ fontSize: 11, fill: '#7C8A85' }} tickLine={false} axisLine={false} unit=" Cr" />
                <YAxis yAxisId="o" orientation="right" tick={{ fontSize: 11, fill: '#7C8A85' }} tickLine={false} axisLine={false} />
                <Tooltip formatter={(v, n) => (n === 'Revenue' ? [`₹${v} Cr`, n] : [fmtNum(v), n])} contentStyle={{ fontSize: 12, borderRadius: 6 }} />
                <Bar yAxisId="r" dataKey="revenueCr" name="Revenue" fill="#9CC7AE" radius={[2, 2, 0, 0]} />
                <Line yAxisId="o" dataKey="op_visits" name="Outpatient visits" stroke="#173B2D" strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
    </div>
  );
}
