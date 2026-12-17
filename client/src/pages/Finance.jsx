import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import { api } from '../api.js';
import { useAutoRefresh } from '../components/live.js';
import { PageHead, Loading, ErrorState, Empty, KpiCard, Pager } from '../components/Bits.jsx';
import { inr, crore, fmtNum, date, time } from '../util.js';

const AXIS = { fontSize: 11, fill: '#6E6E73' };
const lakh = (v) => (v >= 1e7 ? `${(v / 1e7).toFixed(1)} Cr` : v >= 1e5 ? `${Math.round(v / 1e5)} L` : `${Math.round(v / 1000)}k`);
const COLORS = { ip: '#1D1D1F', op: '#0071E3', diagnostics: '#8E8E93', pharmacy: '#C7C7CC' };

function Bars({ rows, tone = 'bg-ink', fmt = crore, max }) {
  const m = max || Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,190px)_minmax(0,1fr)_92px] items-center gap-3 text-[13px]">
          <span className="truncate">{r.label}</span>
          <span className="h-2.5 rounded-full bg-surface-side"><span className={`block h-2.5 rounded-full ${tone}`} style={{ width: `${(r.value / m) * 100}%` }} /></span>
          <span className="num text-right text-ink-soft">{fmt(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

// ---------- live income ----------
function Live() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const load = () => api('/finance/live').then((r) => { setD(r); setErr(''); }).catch((e) => setErr(e.message));
  useAutoRefresh(load, 10000, ['event']);
  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={5} />;
  const change = d.mtd.comparable && d.mtd.last_month_same_day ? Math.round(((d.mtd.this_month - d.mtd.last_month_same_day) / d.mtd.last_month_same_day) * 1000) / 10 : null;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Billed today" value={crore(d.today.billed)} note={`${fmtNum(d.today.bills)} bills so far today.`} />
        <KpiCard label="Collected today" value={crore(d.today.collected)} note="Paid at counters, on the app and by insurers today." />
        <KpiCard label="In the last hour" value={crore(d.today.last_hour)} />
        <KpiCard label="This month so far" value={crore(d.mtd.this_month)} delta={change} deltaLabel="vs same day last month" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="card px-5 py-4">
          <h2 className="h-section">Billed by hour — today against yesterday</h2>
          <div className="mt-3 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={d.hours} margin={{ top: 6, right: 8, bottom: 0, left: -6 }}>
                <CartesianGrid vertical={false} stroke="#E5E5EA" />
                <XAxis dataKey="hour" tick={AXIS} interval={2} tickLine={false} axisLine={false} />
                <YAxis tick={AXIS} tickFormatter={lakh} tickLine={false} axisLine={false} width={52} />
                <Tooltip formatter={(v) => inr(v)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line dataKey="yesterday" name="Yesterday" stroke="#C7C7CC" strokeWidth={2} dot={false} />
                <Line dataKey="today" name="Today" stroke="#0071E3" strokeWidth={2.5} dot={false} connectNulls={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="card px-5 py-4">
          <h2 className="h-section">Today by service</h2>
          <div className="mt-3"><Bars rows={d.streams} /></div>
        </section>
      </div>
      <section className="card overflow-hidden">
        <h2 className="h-section border-b border-ink-line px-5 py-3">Bills as they are raised <span className="font-normal text-ink-soft">updates every few seconds</span></h2>
        <ul className="divide-y divide-ink-line">
          {d.latest.map((b) => (
            <li key={b.id} className="grid grid-cols-[64px_minmax(0,1fr)_110px_110px_100px] items-center gap-3 px-5 py-2 text-[13px]">
              <span className="num text-ink-soft">{time(b.created_at)}</span>
              <span className="min-w-0 truncate"><Link to={`/patients/${b.patient_id}`} className="text-brand-600 hover:underline">{b.name}</Link> <span className="text-ink-faint">· {b.bill_no}</span></span>
              <span className="text-ink-soft">{b.stream}</span>
              <span className="text-ink-soft">{b.payerLabel}</span>
              <span className="num text-right font-medium">{inr(b.amount)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

// ---------- patient-wise contribution ----------
function Patients() {
  const [days, setDays] = useState(30);
  const [payer, setPayer] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [d, setD] = useState(null);
  const req = useRef(0);
  useEffect(() => {
    const n = ++req.current;
    const t = setTimeout(() => api(`/finance/patients?${new URLSearchParams({ days, payer, q, page })}`).then((r) => n === req.current && setD(r)).catch(() => {}), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [days, payer, q, page]);
  const reset = (fn) => (v) => { fn(v); setPage(1); };
  return (
    <div className="space-y-4">
      {d && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard label={`Patients billed, ${days} days`} value={fmtNum(d.totals.patients)} />
          <KpiCard label="Billed to them" value={crore(d.totals.billed)} />
          <KpiCard label="Still to be paid" value={crore(d.totals.pending)} tone={d.totals.pending ? 'text-sev-high' : ''} />
          <KpiCard label="Share from the top 10% of patients" value={`${d.topShare}%`} note="How concentrated income is: what the highest-billed tenth of patients brought in." />
        </div>
      )}
      <div className="card flex flex-wrap items-center gap-3 p-3.5">
        <div className="seg" role="tablist" aria-label="Period">{[30, 90, 180].map((x) => <button key={x} role="tab" aria-selected={days === x} onClick={() => reset(setDays)(x)}>{x} days</button>)}</div>
        <label className="relative min-w-[240px] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" /><input className="input pl-9" placeholder="Search a patient by name or UHID" value={q} onChange={(e) => reset(setQ)(e.target.value)} /></label>
        <select className="input w-48" value={payer} onChange={(e) => reset(setPayer)(e.target.value)} aria-label="Payer"><option value="">All payers</option><option value="cash">Self-pay</option><option value="insurance">Insurance</option><option value="scheme">Government scheme</option><option value="corporate">Corporate</option></select>
      </div>
      <section className="card overflow-hidden">
        {!d ? <Loading rows={6} /> : d.rows.length === 0 ? <Empty>No patients match.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-[13px]">
              <thead className="table-head bg-surface-hover"><tr><th className="pl-5">#</th><th>Patient</th><th>Paid by</th><th>Services</th><th className="text-right">Bills</th><th className="text-right">Billed</th><th className="text-right">Paid</th><th className="pr-5 text-right">Pending</th></tr></thead>
              <tbody className="divide-y divide-ink-line">
                {d.rows.map((r, i) => (
                  <tr key={r.id} className="hover:bg-surface-hover">
                    <td className="num py-2.5 pl-5 text-ink-faint">{(d.page - 1) * d.size + i + 1}</td>
                    <td className="px-3"><Link to={`/patients/${r.id}`} className="font-medium text-brand-600 hover:underline">{r.name}</Link> <span className="text-ink-faint">{r.uhid}</span></td>
                    <td className="px-3 text-ink-soft">{r.payerLabel}</td>
                    <td className="px-3 text-ink-soft">{r.streams.join(', ')}</td>
                    <td className="num px-3 text-right text-ink-soft">{r.bills}</td>
                    <td className="num px-3 text-right font-medium">{inr(r.billed)}</td>
                    <td className="num px-3 text-right text-ink-soft">{inr(r.paid)}</td>
                    <td className={`num pr-5 text-right ${r.billed > r.paid ? 'text-sev-high' : 'text-ink-faint'}`}>{r.billed > r.paid ? inr(r.billed - r.paid) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {d && <Pager page={d.page} size={d.size} total={d.total} onPage={setPage} noun="patients" />}
    </div>
  );
}

// ---------- bills ----------
function Bills() {
  const [state, setState] = useState('pending');
  const [f, setF] = useState({ category: '', payer: '', age: '', q: '' });
  const [page, setPage] = useState(1);
  const [d, setD] = useState(null);
  const req = useRef(0);
  useEffect(() => {
    const n = ++req.current;
    const t = setTimeout(() => api(`/finance/bills?${new URLSearchParams({ state, page, ...f })}`).then((r) => n === req.current && setD(r)).catch(() => {}), f.q ? 300 : 0);
    return () => clearTimeout(t);
  }, [state, f, page]);
  const set = (patch) => { setF({ ...f, ...patch }); setPage(1); };
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-3 p-3.5">
        <div className="seg" role="tablist" aria-label="Bills">
          <button role="tab" aria-selected={state === 'pending'} onClick={() => { setState('pending'); setPage(1); }}>Pending <span className="num text-ink-soft">{d ? fmtNum(d.both.pending) : ''}</span></button>
          <button role="tab" aria-selected={state === 'finished'} onClick={() => { setState('finished'); setPage(1); }}>Settled <span className="num text-ink-soft">{d ? fmtNum(d.both.finished) : ''}</span></button>
        </div>
        <label className="relative min-w-[220px] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" /><input className="input pl-9" placeholder="Patient, UHID or bill number" value={f.q} onChange={(e) => set({ q: e.target.value })} /></label>
        <select className="input w-40" value={f.category} onChange={(e) => set({ category: e.target.value })} aria-label="Service"><option value="">All services</option><option value="ip">Inpatient</option><option value="op">Outpatient</option><option value="lab">Laboratory</option><option value="radiology">Radiology</option><option value="pharmacy">Pharmacy</option></select>
        <select className="input w-44" value={f.payer} onChange={(e) => set({ payer: e.target.value })} aria-label="Payer"><option value="">All payers</option><option value="cash">Self-pay</option><option value="insurance">Insurance</option><option value="scheme">Government scheme</option><option value="corporate">Corporate</option></select>
        <select className="input w-40" value={f.age} onChange={(e) => set({ age: e.target.value })} aria-label="Age"><option value="">Any age</option><option value="week">Last 7 days</option><option value="over30">Older than 30 days</option></select>
      </div>
      {d && <p className="px-1 text-[13px] text-ink-soft">{fmtNum(d.totals.n)} bills · billed {crore(d.totals.billed)}{state === 'pending' ? <> · <b className="text-ink">{crore(d.totals.due)} still to collect</b></> : ''}</p>}
      <section className="card overflow-hidden">
        {!d ? <Loading rows={6} /> : d.rows.length === 0 ? <Empty>No bills match.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-[13px]">
              <thead className="table-head bg-surface-hover"><tr><th className="pl-5">Bill</th><th>Patient</th><th>Service</th><th>Paid by</th><th>Raised</th><th className="text-right">Amount</th><th className="pr-5 text-right">{state === 'pending' ? 'Due' : 'Paid'}</th></tr></thead>
              <tbody className="divide-y divide-ink-line">
                {d.rows.map((b) => (
                  <tr key={b.id} className="hover:bg-surface-hover">
                    <td className="num py-2.5 pl-5 text-ink-soft">{b.bill_no}</td>
                    <td className="px-3"><Link to={`/patients/${b.patient_id}`} className="text-brand-600 hover:underline">{b.name}</Link></td>
                    <td className="px-3 text-ink-soft">{b.stream}{b.department ? ` · ${b.department}` : ''}</td>
                    <td className="px-3 text-ink-soft">{b.payerLabel}</td>
                    <td className={`px-3 ${state === 'pending' && b.age_days > 30 ? 'text-sev-high' : 'text-ink-soft'}`}>{date(b.created_at)}{state === 'pending' ? ` · ${b.age_days} d` : ''}</td>
                    <td className="num px-3 text-right">{inr(b.amount)}</td>
                    <td className={`num pr-5 text-right font-medium ${state === 'pending' ? 'text-sev-high' : ''}`}>{inr(state === 'pending' ? b.amount - b.paid : b.paid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {d && <Pager page={d.page} size={d.size} total={d.total} onPage={setPage} noun="bills" />}
    </div>
  );
}

// ---------- analytics ----------
function Analytics() {
  const [d, setD] = useState(null);
  useAutoRefresh(() => api('/finance/analytics').then(setD).catch(() => {}), 60000, []);
  if (!d) return <Loading rows={6} />;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Average inpatient bill, 30 days" value={inr(d.unit.perIp)} />
        <KpiCard label="Average outpatient bill" value={inr(d.unit.perOp)} />
        <KpiCard label="Average length of stay" value={`${d.unit.alos} days`} />
        <KpiCard label="Collected of billed, 30 days" value={`${d.unit.collection}%`} note="Insurer and scheme bills settle later, so this rises as claims are paid." />
      </div>
      <section className="card px-5 py-4">
        <h2 className="h-section">Revenue by day, last 30 days</h2>
        <div className="mt-3 h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={d.daily} margin={{ top: 6, right: 8, bottom: 0, left: -6 }}>
              <CartesianGrid vertical={false} stroke="#E5E5EA" />
              <XAxis dataKey="day" tick={AXIS} interval={3} tickLine={false} axisLine={false} />
              <YAxis tick={AXIS} tickFormatter={lakh} tickLine={false} axisLine={false} width={52} />
              <Tooltip formatter={(v) => inr(v)} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="ip" stackId="a" name="Inpatient" fill={COLORS.ip} />
              <Bar dataKey="op" stackId="a" name="Outpatient" fill={COLORS.op} />
              <Bar dataKey="diagnostics" stackId="a" name="Lab and radiology" fill={COLORS.diagnostics} />
              <Bar dataKey="pharmacy" stackId="a" name="Pharmacy" fill={COLORS.pharmacy} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card px-5 py-4"><h2 className="h-section mb-3">Top departments, 30 days</h2><Bars rows={d.depts} /></section>
        <section className="card px-5 py-4">
          <h2 className="h-section mb-3">Who pays, 30 days</h2>
          <Bars rows={d.payers} tone="bg-brand-600" />
          <p className="mt-3 text-[12px] text-ink-soft">Collected so far: {d.payers.map((p) => `${p.label} ${p.collected}%`).join(' · ')}</p>
        </section>
      </div>
    </div>
  );
}

// ---------- costs ----------
function Costs() {
  const [month, setMonth] = useState('');
  const [d, setD] = useState(null);
  useEffect(() => { setD(null); api(`/finance/costs${month ? `?month=${month}` : ''}`).then(setD).catch(() => {}); }, [month]);
  if (!d) return <Loading rows={6} />;
  const margin = d.revenue ? Math.round(((d.revenue - d.total) / d.revenue) * 1000) / 10 : null;
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-3 p-3.5">
        <select className="input w-56" value={d.selected} onChange={(e) => setMonth(e.target.value)} aria-label="Month">{d.months.map((m) => <option key={m.month} value={m.month}>{m.label}</option>)}</select>
        <p className="text-[12.5px] text-ink-soft">{d.part < 1 ? 'Month to date. Salaries, depreciation and contracts are counted for the days gone.' : 'Full month.'}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label={`Cost to run the hospital, ${d.month}`} value={crore(d.total)} />
        <KpiCard label="Revenue in the same period" value={d.partialRevenue ? '—' : crore(d.revenue)} note={d.partialRevenue ? `Billing in this demo starts ${d.billingFrom}, so this month's revenue is incomplete.` : 'Billed, from billing.'} />
        <KpiCard label="Operating margin" value={d.partialRevenue || margin == null ? '—' : `${margin}%`} tone={margin != null && margin < 10 && !d.partialRevenue ? 'text-sev-high' : ''} />
        <KpiCard label="Cost of an occupied bed for a day" value={inr(d.perBedDay)} note={`Average across wards. ${Math.round(d.shares.ipShare * 100)}% of running costs are carried by the wards; the rest by outpatients, diagnostics and administration.`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <section className="card overflow-hidden">
          <h2 className="h-section border-b border-ink-line px-5 py-3">Where the money goes</h2>
          <ul className="divide-y divide-ink-line">
            {d.lines.map((l) => (
              <li key={l.category} className="grid grid-cols-[minmax(0,1fr)_120px_52px] items-center gap-3 px-5 py-2 text-[13px]">
                <span className="min-w-0"><span className="block">{l.category}</span><span className="block truncate text-[12px] text-ink-faint">{l.detail} · {l.source}</span></span>
                <span className="num text-right">{crore(l.amount)}</span>
                <span className="num text-right text-ink-soft">{Math.round((l.amount / d.total) * 100)}%</span>
              </li>
            ))}
          </ul>
        </section>
        <div className="space-y-4">
          <section className="card px-5 py-4">
            <h2 className="h-section">Running cost by month</h2>
            <div className="mt-3 h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.trend} margin={{ top: 6, right: 6, bottom: 0, left: -6 }}>
                  <CartesianGrid vertical={false} stroke="#E5E5EA" />
                  <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
                  <YAxis tick={AXIS} tickFormatter={lakh} tickLine={false} axisLine={false} width={52} />
                  <Tooltip formatter={(v) => inr(v)} />
                  <Bar dataKey="cost" name="Cost" fill="#1D1D1F" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-1 text-[12px] text-ink-soft">The last bar is this month so far.</p>
          </section>
          <section className="card px-5 py-4 text-[13px]">
            <h2 className="h-section">Purchasing</h2>
            <p className="mt-2 text-ink-soft">{crore(d.purchases.value)} of supplies received in {d.purchases.n} deliveries this month (Stores). Ward supplies count as a cost when they are used, not when they are bought.</p>
            <p className="mt-2 text-ink-soft">Cost of an outpatient visit: <b className="text-ink">{inr(d.perOpVisit)}</b> ({Math.round(d.shares.opShare * 100)}% of running costs shared across visits).</p>
          </section>
        </div>
      </div>
      <section className="card overflow-hidden">
        <h2 className="h-section border-b border-ink-line px-5 py-3">Bed cost by type of ward</h2>
        <table className="w-full text-[13px]">
          <thead className="table-head bg-surface-hover"><tr><th className="pl-5">Ward type</th><th className="text-right">Beds</th><th className="text-right">Occupied now</th><th className="text-right">Cost a day, per occupied bed</th><th className="pr-5 text-right">Bed charge a day (tariff)</th></tr></thead>
          <tbody className="divide-y divide-ink-line">
            {d.bedCost.map((b) => (
              <tr key={b.kind}><td className="py-2 pl-5">{{ icu: 'Intensive care', nicu: 'Neonatal intensive care', picu: 'Paediatric intensive care', hdu: 'High dependency', er: 'Emergency', private: 'Private rooms', general: 'General wards', daycare: 'Day care' }[b.kind] || b.kind}</td>
                <td className="num px-3 text-right text-ink-soft">{b.beds}</td><td className="num px-3 text-right text-ink-soft">{b.occupied}</td>
                <td className="num px-3 text-right font-medium">{inr(b.perDay)}</td><td className="num pr-5 text-right text-ink-soft">{inr(b.tariff)}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-ink-line px-5 py-2.5 text-[12px] text-ink-soft">Costs are shared by occupied bed-days, weighted for the care a bed needs (intensive care 3×, high dependency 2×, private 1.3×). The tariff is the room charge only; medicines, tests and procedures are billed on top.</p>
      </section>
      <section className="card overflow-hidden">
        <h2 className="h-section border-b border-ink-line px-5 py-3">Major equipment</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-[13px]">
            <thead className="table-head bg-surface-hover"><tr><th className="pl-5">Equipment</th><th>Department</th><th className="text-right">Units</th><th className="text-right">Bought for</th><th className="text-right">Age / life</th><th className="text-right">Depreciation a month</th><th className="pr-5 text-right">Maintenance a month</th></tr></thead>
            <tbody className="divide-y divide-ink-line">
              {d.equipment.map((e) => (
                <tr key={e.code}><td className="py-2 pl-5">{e.name}</td><td className="px-3 text-ink-soft">{e.department}</td><td className="num px-3 text-right">{e.units}</td><td className="num px-3 text-right">{crore(e.cost)}</td>
                  <td className={`num px-3 text-right ${e.ageYears >= e.lifeYears - 1 ? 'text-sev-high' : 'text-ink-soft'}`}>{e.ageYears} / {e.lifeYears} yrs</td><td className="num px-3 text-right">{crore(e.depMonth)}</td><td className="num pr-5 text-right text-ink-soft">{crore(e.amcMonth)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default function Finance() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'live';
  const TABS = [['live', 'Live income'], ['patients', 'By patient'], ['bills', 'Bills'], ['analytics', 'Revenue analytics'], ['costs', 'Hospital costs']];
  return (
    <div className="space-y-5">
      <PageHead title="Finance" sub="Income as it is billed, what each patient brings in, bills pending and settled, and the full cost of running the hospital." >
        <Link to="/pay" className="btn btn-line">Pay review</Link>
      </PageHead>
      <div className="seg" role="tablist" aria-label="Finance">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setParams({ tab: k })}>{l}</button>)}</div>
      {tab === 'live' && <Live />}
      {tab === 'patients' && <Patients />}
      {tab === 'bills' && <Bills />}
      {tab === 'analytics' && <Analytics />}
      {tab === 'costs' && <Costs />}
    </div>
  );
}
