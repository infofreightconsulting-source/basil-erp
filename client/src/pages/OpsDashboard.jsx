import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, BarChart, Bar, Cell, PieChart, Pie, LabelList } from 'recharts';
import { BedDouble, Users, UserRound, Scissors, LogOut, IndianRupee, Clock, Timer, ShieldCheck, TriangleAlert, Siren, Sparkles, Ban, UserX, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { api } from '../api.js';
import { useAutoRefresh } from '../components/live.js';
import { Loading, ErrorState, Info } from '../components/Bits.jsx';
import { crore, fmtNum, ago, time } from '../util.js';

const PERIOD = { today: ['Today', 'vs yesterday'], week: ['Last 7 days', 'vs week before'], month: ['This month', 'vs last month'] };
const BLUE = '#0071E3';

// A change with its unit; green when it moves the good way.
function Change({ v, unit = '%', goodUp = true, label }) {
  if (v == null || Number.isNaN(Number(v))) return <span className="text-[12px] text-ink-faint">{label ? 'Nothing to compare' : ''}</span>;
  const up = v > 0;
  const flat = Math.abs(v) < (unit === '%' ? 0.5 : 0.05) || v === 0;
  const tone = flat ? 'text-ink-soft' : up === goodUp ? 'text-sev-ok' : 'text-sev-critical';
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[12px] font-medium ${tone}`}>
      {!flat && <Icon className="h-3.5 w-3.5" aria-hidden />}
      {flat ? 'No change' : `${up ? '+' : '−'}${Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: 1 })}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`}
      {label && <span className="ml-1 font-normal text-ink-soft">{label}</span>}
    </span>
  );
}

function Tile({ icon: Icon, label, value, sub, change, note }) {
  return (
    <div className="card min-w-0 px-4 py-3.5">
      <div className="flex items-center gap-2 text-[12.5px] text-ink-soft">
        <Icon className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden /><span className="flex-1 truncate">{label}</span>{note && <Info label={`About ${label}`}>{note}</Info>}
      </div>
      <div className="num mt-1.5 text-[26px] font-semibold leading-none tracking-tight">{value}</div>
      {sub && <div className="mt-1 text-[12.5px] text-ink-soft">{sub}</div>}
      <div className="mt-1.5">{change}</div>
    </div>
  );
}

function Panel({ title, note, action, children, className = '' }) {
  return (
    <section className={`card flex min-w-0 flex-col ${className}`}>
      <div className="flex min-h-[48px] items-center gap-2 border-b border-ink-line px-4 py-2.5">
        <h2 className="flex flex-1 items-center gap-1.5 text-[14.5px] font-semibold">{title}{note && <Info label={`About ${title}`}>{note}</Info>}</h2>
        {action}
      </div>
      <div className="flex-1 p-4">{children}</div>
    </section>
  );
}

// Half-ring gauge of beds occupied.
function Gauge({ value, occupied, total }) {
  const data = [{ v: value }, { v: 100 - value }];
  return (
    <div className="relative h-[124px] w-[200px] shrink-0">
      <ResponsiveContainer>
        <PieChart>
          <Pie data={data} dataKey="v" startAngle={180} endAngle={0} cx="50%" cy={112} innerRadius={74} outerRadius={94} stroke="none" isAnimationActive={false}>
            <Cell fill={value >= 95 ? '#D70015' : BLUE} /><Cell fill="#E5E5EA" />
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <div className="absolute inset-x-0 bottom-0 text-center">
        <p className="num text-[26px] font-semibold leading-none">{value}%</p>
        <p className="mt-1 text-[12px] text-ink-soft">{fmtNum(occupied)} of {fmtNum(total)} beds</p>
      </div>
    </div>
  );
}

const TRENDS = { occupancy: ['Occupancy', '%'], admissions: ['Admissions', ''], discharges: ['Discharges', ''], op: ['Outpatients', ''] };

export default function OpsDashboard({ me, greeting }) {
  const [period, setPeriod] = useState('today');
  const [trend, setTrend] = useState('occupancy');
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const load = async (p = period) => {
    try { setD(await api(`/ops/overview?period=${p}`)); setErr(''); } catch (e) { setErr(e.message); }
  };
  useAutoRefresh(() => load(period), 60000, ['alert']);
  const pick = (p) => { setPeriod(p); setD((x) => x && { ...x, loading: true }); load(p); };

  if (err && !d) return <ErrorState message={err} onRetry={() => load()} />;
  if (!d) return <Loading rows={5} />;
  const t = d.tiles;
  const [plabel, vs] = PERIOD[d.period];
  const first = me.user.name.split(' ')[0];
  const st = d.staffing;
  const staffData = [['Present', st.present, '#1F7A36'], ['Late', st.late, '#FF9F0A'], ['Absent', st.absent, '#D70015'], ['On leave', st.leave, '#AEAEB2']];
  const rostered = st.present + st.late + st.absent + st.leave;
  const k = d.kpis;
  const snap = d.snapshot;

  return (
    <div className={`space-y-4 ${d.loading ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-semibold leading-tight">{greeting}, {first}</h1>
          <p className="mt-1 text-[13.5px] text-ink-soft">How the hospital is running · updated {time(d.asOf)}</p>
        </div>
        <div className="seg" role="group" aria-label="Period">
          {Object.entries(PERIOD).map(([key, [l]]) => <button key={key} aria-pressed={period === key} onClick={() => pick(key)}>{l}</button>)}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile icon={BedDouble} label="Bed occupancy" value={`${t.occupancy.value}%`} sub={`${fmtNum(t.occupancy.occupied)} of ${fmtNum(t.occupancy.total)} beds`} change={<Change v={t.occupancy.change} unit="pts" goodUp={false} label="vs yesterday" />} note="Beds with a patient now. Compared with yesterday's end-of-day figure." />
        <Tile icon={Users} label="Inpatients now" value={fmtNum(t.inpatients.value)} change={<Change v={t.inpatients.change} unit="" label="vs yesterday" />} />
        <Tile icon={UserRound} label={`Outpatients, ${plabel.toLowerCase()}`} value={fmtNum(t.outpatients.value)} change={<Change v={t.outpatients.change} label={vs} />} />
        <Tile icon={Scissors} label={`Surgeries, ${plabel.toLowerCase()}`} value={`${fmtNum(t.surgeries.done)} / ${fmtNum(t.surgeries.total)}`} sub={`${t.surgeries.total ? Math.round((t.surgeries.done / t.surgeries.total) * 100) : 0}% completed`} change={<Change v={t.surgeries.change} label={vs} />} />
        <Tile icon={LogOut} label={`Discharges, ${plabel.toLowerCase()}`} value={fmtNum(t.discharges.value)} sub={`${fmtNum(t.admissions.value)} admissions`} change={<Change v={t.discharges.change} unit="" label={vs} />} />
        <Tile icon={IndianRupee} label={`Billed, ${plabel.toLowerCase()}`} value={crore(t.revenue.value)} change={<Change v={t.revenue.change} label={t.revenue.change == null ? '' : vs} />} note={t.revenue.change == null ? 'Billing records do not yet cover the period before, so there is nothing to compare with.' : 'Bills raised in the period, all departments.'} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_1.35fr_1fr]">
        <Panel title="Beds right now" note="Live bed board across all wards, including emergency and day care.">
          <div className="flex flex-col items-center gap-4 sm:flex-row xl:flex-col 2xl:flex-row">
            <Gauge value={t.occupancy.value} occupied={d.beds.occupied} total={d.beds.total} />
            <ul className="w-full space-y-2 text-[13.5px]">
              {[['Occupied', d.beds.occupied, 'bg-bed-occupied'], ['Free', d.beds.free, 'bg-bed-vacant'], ['Being cleaned', d.beds.cleaning, 'bg-bed-cleaning'], ['Blocked', d.beds.blocked, 'bg-bed-blocked']].map(([l, n, c]) => (
                <li key={l} className="flex items-center gap-2 border-b border-ink-line pb-1.5 last:border-0"><span className={`h-2.5 w-2.5 rounded-full ${c}`} /><span className="flex-1">{l}</span><span className="num font-medium">{fmtNum(n)}</span></li>
              ))}
            </ul>
          </div>
        </Panel>

        <Panel title="Last 8 days" note="Completed days from the daily figures; today so far is the last point.">
          <div className="seg mb-2" role="group" aria-label="Trend">
            {Object.entries(TRENDS).map(([key, [l]]) => <button key={key} aria-pressed={trend === key} onClick={() => setTrend(key)}>{l}</button>)}
          </div>
          <div className="h-[190px]">
            <ResponsiveContainer>
              <LineChart data={d.trend} margin={{ top: 18, right: 16, left: -8, bottom: 0 }}>
                <CartesianGrid stroke="#EDEDF0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6E6E73' }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#6E6E73' }} tickLine={false} axisLine={false} domain={trend === 'occupancy' ? [70, 100] : ['auto', 'auto']} unit={TRENDS[trend][1]} width={44} />
                <Tooltip formatter={(v) => [`${fmtNum(v)}${TRENDS[trend][1]}`, TRENDS[trend][0]]} />
                <Line dataKey={trend} stroke={BLUE} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false}>
                  <LabelList dataKey={trend} position="top" style={{ fontSize: 10.5, fill: '#3A3A3C' }} formatter={(v) => `${fmtNum(v)}${TRENDS[trend][1]}`} />
                </Line>
              </LineChart>
            </ResponsiveContainer>
          </div>
          {trend !== 'occupancy' && <p className="text-[11.5px] text-ink-faint">Today is counted so far, so it is lower than a full day.</p>}
        </Panel>

        <Panel title="Right now">
          <ul className="divide-y divide-ink-line text-[13.5px]">
            {[
              [TriangleAlert, 'Operations alerts open', snap.ops_alerts, snap.ops_urgent ? 'critical' : null, '/alerts?category=operations'],
              [Siren, 'Waiting in emergency', snap.erWaiting, null, null],
              [Clock, 'Waiting in outpatients', snap.opWaiting, null, '/doctors?status=clinic'],
              [Sparkles, 'Beds being cleaned', snap.cleaning, null, null],
              [Ban, 'Beds blocked', snap.blocked, null, null],
              [UserX, 'Nurses absent today', st.nurses.absent, st.nurses.absent ? 'high' : null, '/hr'],
              [Timer, 'Scan reports past 4 hours', snap.reports_late, snap.reports_late ? 'high' : null, '/alerts?category=operations'],
            ].map(([Icon, l, n, sev, to]) => {
              const inner = (
                <>
                  <Icon className="h-4 w-4 text-ink-faint" aria-hidden /><span className="flex-1">{l}</span>
                  <span className={`num min-w-[28px] rounded-md px-1.5 text-center font-semibold ${sev ? 'text-white' : ''}`} style={sev ? { background: sev === 'critical' ? '#D70015' : '#FF9F0A' } : undefined}>{fmtNum(n)}</span>
                </>
              );
              return <li key={l}>{to ? <Link to={to} className="flex items-center gap-2.5 py-2 hover:text-brand-600">{inner}</Link> : <div className="flex items-center gap-2.5 py-2">{inner}</div>}</li>;
            })}
          </ul>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.35fr_1fr_1fr]">
        <Panel title="Ward occupancy" note="Inpatient wards; critical care first. Red when a ward is full.">
          <div className="max-h-[300px] overflow-y-auto">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-white text-left text-[11.5px] text-ink-soft">
                <tr><th className="pb-1.5 font-medium">Ward</th><th className="pb-1.5 text-right font-medium">Beds</th><th className="pb-1.5 text-right font-medium">In use</th><th className="pb-1.5 text-right font-medium">Free</th><th className="w-[38%] pb-1.5 pl-3 font-medium">Occupancy</th></tr>
              </thead>
              <tbody>
                {d.wards.map((w) => (
                  <tr key={w.id} className="border-t border-ink-line">
                    <td className="py-1.5 pr-2">{w.name}</td>
                    <td className="num py-1.5 text-right">{w.beds}</td>
                    <td className="num py-1.5 text-right">{w.occupied}</td>
                    <td className={`num py-1.5 text-right ${w.free === 0 ? 'font-semibold text-sev-critical' : ''}`}>{w.free}{w.cleaning ? <span className="text-ink-faint"> +{w.cleaning}</span> : ''}</td>
                    <td className="py-1.5 pl-3">
                      <div className="flex items-center gap-2">
                        <div className="h-2 flex-1 rounded-full bg-[#EDEDF0]"><div className="h-2 rounded-full" style={{ width: `${Math.min(100, w.pct)}%`, background: w.pct >= 100 ? '#D70015' : w.pct >= 95 ? '#FF9F0A' : BLUE }} /></div>
                        <span className={`num w-[46px] text-right ${w.pct >= 100 ? 'font-semibold text-sev-critical' : ''}`}>{w.pct}%</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11.5px] text-ink-faint">“+n” are beds being cleaned that will be free soon.</p>
        </Panel>

        <Panel title="Billed by month" note="Bills raised each month, in crore rupees. This month is so far.">
          <p className="num text-[24px] font-semibold">{crore(d.revenueMonths.at(-1)?.value || 0)}<span className="ml-2 text-[12.5px] font-normal text-ink-soft">this month so far</span></p>
          <div className="mt-2 h-[200px]">
            <ResponsiveContainer>
              <BarChart data={d.revenueMonths} margin={{ top: 18, right: 0, left: 0, bottom: 0 }}>
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6E6E73' }} tickLine={false} axisLine={false} />
                <YAxis hide />
                <Tooltip formatter={(v) => [crore(v), 'Billed']} cursor={{ fill: '#F2F2F5' }} />
                <Bar dataKey="value" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {d.revenueMonths.map((m) => <Cell key={m.label} fill={m.partial ? '#9CC3F5' : BLUE} />)}
                  <LabelList dataKey="value" position="top" style={{ fontSize: 10.5, fill: '#3A3A3C' }} formatter={(v) => (v / 1e7).toFixed(1)} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Staff today" note="Everyone rostered today across all shifts, from attendance. Staff on their day off are not counted." action={<Link to="/hr" className="text-[13px] font-medium text-brand-600">People</Link>}>
          <div className="flex items-center gap-4">
            <div className="relative h-[150px] w-[150px] shrink-0">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={staffData.map(([name, value]) => ({ name, value }))} dataKey="value" innerRadius={52} outerRadius={70} stroke="none" startAngle={90} endAngle={-270} isAnimationActive={false}>
                    {staffData.map(([n, , c]) => <Cell key={n} fill={c} />)}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="num text-[22px] font-semibold">{fmtNum(st.onDuty)}</span><span className="text-[11.5px] text-ink-soft">on duty</span></div>
            </div>
            <ul className="flex-1 space-y-2 text-[13px]">
              {staffData.map(([l, n, c]) => (
                <li key={l} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: c }} /><span className="flex-1">{l}</span><span className="num font-medium">{fmtNum(n)}</span><span className="num w-[46px] text-right text-ink-soft">{rostered ? Math.round((n / rostered) * 1000) / 10 : 0}%</span></li>
              ))}
            </ul>
          </div>
          <p className="mt-3 rounded-lg bg-surface-side px-3 py-2 text-[13px]">Nurses: {fmtNum(st.nurses.present + st.nurses.late)} on duty, {fmtNum(st.nurses.absent)} absent, {fmtNum(st.nurses.leave)} on leave.</p>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.35fr_1fr_1fr]">
        <Panel title={`Key measures, ${plabel.toLowerCase()}`} note={`Targets are Basil's defaults until the hospital sets its own: outpatient wait ${d.targets.opWait} min, bed turnaround ${d.targets.turnaround} min, emergency seen within ${d.targets.erSeen} min, scans reported within ${d.targets.imaging / 60} hours. Theatre use counts operating minutes against each theatre's 8 am–8 pm list.`}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              [Clock, d.period === 'today' ? 'Outpatient wait now' : 'Average outpatient wait', k.opWait.value == null ? '—' : `${k.opWait.value} min`, k.opWait.value != null && k.opWait.prev != null ? <Change v={k.opWait.value - k.opWait.prev} unit="min" goodUp={false} /> : null, k.opWait.value > d.targets.opWait],
              [BedDouble, 'Bed turnaround', k.turnaround.value == null ? '—' : `${k.turnaround.value} min`, k.turnaround.value == null ? <span className="text-[11.5px] text-ink-faint">No beds cleaned yet</span> : <span className="text-[11.5px] text-ink-faint">{k.turnaround.samples} beds cleaned</span>, k.turnaround.value > d.targets.turnaround],
              [Scissors, 'Theatre use', k.otUse.value == null ? '—' : `${k.otUse.value}%`, k.otUse.value != null && k.otUse.prev != null ? <Change v={Math.round((k.otUse.value - k.otUse.prev) * 10) / 10} unit="pts" /> : null, false],
              [ShieldCheck, 'Within target', k.withinTarget.value == null ? '—' : `${k.withinTarget.value}%`, k.withinTarget.value != null && k.withinTarget.prev != null ? <Change v={Math.round((k.withinTarget.value - k.withinTarget.prev) * 10) / 10} unit="pts" /> : null, false],
            ].map(([Icon, l, v, c, bad]) => (
              <div key={l} className="rounded-xl border border-ink-line p-3 text-center">
                <Icon className="mx-auto h-5 w-5 text-ink-faint" aria-hidden />
                <p className="mt-1.5 min-h-[32px] text-[12px] leading-tight text-ink-soft">{l}</p>
                <p className={`num text-[21px] font-semibold ${bad ? 'text-sev-high' : ''}`}>{v}</p>
                <div className="min-h-[18px]">{c}</div>
              </div>
            ))}
          </div>
          {k.withinTarget.parts.length > 0 && (
            <ul className="mt-3 space-y-1 text-[12.5px] text-ink-soft">
              {k.withinTarget.parts.map((p) => <li key={p.label} className="flex justify-between"><span>{p.label}</span><span className="num font-medium text-ink">{p.value}%</span></li>)}
            </ul>
          )}
        </Panel>

        <Panel title="Operations alerts" action={<Link to="/alerts?category=operations" className="text-[13px] font-medium text-brand-600">All {snap.ops_alerts}</Link>}>
          {!d.alerts.length ? <p className="py-6 text-center text-[13.5px] text-ink-soft">No operations alerts are open.</p> : (
            <ul className="space-y-2.5">
              {d.alerts.map((a) => (
                <li key={a.id}>
                  <Link to="/alerts?category=operations" className="flex items-start gap-2 text-[13px] hover:text-brand-600">
                    <span className="mt-0.5 shrink-0 rounded px-1.5 text-[11px] font-semibold text-white" style={{ background: a.severity === 'critical' ? '#D70015' : a.severity === 'high' ? '#FF9F0A' : '#6E6E73' }}>{a.severity === 'critical' ? 'Critical' : a.severity === 'high' ? 'High' : 'Medium'}</span>
                    <span className="min-w-0 flex-1">{a.title}</span>
                    <span className="shrink-0 text-[11.5px] text-ink-faint">{ago(a.created_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Where to look first" note="Rules applied to the figures on this page, most urgent first. They point to what to check; people decide what to do.">
          {!d.suggestions.length ? <p className="py-6 text-center text-[13.5px] text-ink-soft">Nothing stands out right now.</p> : (
            <ol className="space-y-2.5">
              {d.suggestions.map((s, i) => (
                <li key={i} className="flex gap-2.5 text-[13px]">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[11px] font-semibold text-white">{i + 1}</span>
                  <Link to={s.link} className="hover:text-brand-600">{s.text}</Link>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>
    </div>
  );
}
