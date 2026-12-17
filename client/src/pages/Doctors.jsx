import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Search, X } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { api } from '../api.js';
import { PageHead, Loading, ErrorState, Empty, KpiCard, Pager } from '../components/Bits.jsx';
import { crore, fmtNum, date } from '../util.js';

const SORTS = [['busy', 'Busiest today'], ['revenue', 'Revenue, 30 days'], ['inpatients', 'Most inpatients'], ['experience', 'Most experienced'], ['name', 'Name']];

export default function Doctors() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const req = useRef(0);
  const page = Number(params.get('page')) || 1;
  const sort = params.get('sort') || 'busy';
  const department = params.get('department') || '';
  const status = params.get('status') || '';
  const set = (patch) => setParams({ sort, department, status, page: '1', ...patch });
  const load = () => {
    const n = ++req.current;
    api(`/doctors?${new URLSearchParams({ q, sort, department, status, page: String(page) })}`)
      .then((r) => { if (n === req.current) { setD(r); setErr(''); } }).catch((e) => setErr(e.message));
  };
  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t); }, [q, sort, department, status, page]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="space-y-4">
      <PageHead title="Doctors" sub="Every consultant, how busy they are today, the patients under their care and what their work brought in over the last 30 days. Counted from visits, admissions and bills." />
      {d && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard label="Doctors" value={fmtNum(d.totals.n)} />
          <KpiCard label="In clinic today" value={fmtNum(d.totals.in_clinic)} note={`${fmtNum(d.totals.op_today)} outpatients seen or waiting`} />
          <KpiCard label="Inpatients under their care" value={fmtNum(d.totals.inpatients)} />
          <KpiCard label="Revenue from their patients, 30 days" value={crore(d.totals.revenue_30)} note="Consultation fees plus inpatient bills of patients admitted under them." />
        </div>
      )}
      <div className="card flex flex-wrap items-center gap-3 p-3.5">
        <label className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
          <input className="input pl-9" placeholder="Search a doctor by name or designation" value={q} onChange={(e) => { setQ(e.target.value); if (page !== 1) set({}); }} />
        </label>
        <select className="input w-56" aria-label="Department" value={department} onChange={(e) => set({ department: e.target.value })}>
          <option value="">All departments</option>{d?.departments.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.n})</option>)}
        </select>
        <select className="input w-44" aria-label="Who" value={status} onChange={(e) => set({ status: e.target.value })}>
          <option value="">All doctors</option><option value="clinic">In clinic today</option>
        </select>
        <select className="input w-48" aria-label="Sort" value={sort} onChange={(e) => set({ sort: e.target.value })}>
          {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        {(q || department || status) && <button className="inline-flex items-center gap-1 text-[13px] text-brand-600" onClick={() => { setQ(''); setParams({ sort }); }}><X className="h-4 w-4" />Clear</button>}
      </div>
      <section className="card overflow-hidden">
        {err && !d ? <ErrorState message={err} onRetry={load} /> : !d ? <Loading rows={6} /> : d.rows.length === 0 ? <Empty>No doctor matches.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-[13px]">
              <thead className="table-head bg-surface-hover"><tr><th className="pl-5">Doctor</th><th>Department</th><th className="text-right">Experience</th><th className="text-right">Clinic today</th><th className="text-right">Inpatients</th><th className="text-right">Outpatients, 30 d</th><th className="text-right">Admissions, 30 d</th><th className="text-right">Revenue, 30 d</th><th className="pr-5 text-right">Open alerts</th></tr></thead>
              <tbody className="divide-y divide-ink-line">
                {d.rows.map((x) => (
                  <tr key={x.id} className="hover:bg-surface-hover">
                    <td className="py-2.5 pl-5 pr-3"><Link to={`/doctors/${x.id}`} className="font-medium text-brand-600 hover:underline">{x.name}</Link><div className="text-[12px] text-ink-soft">{x.designation}</div></td>
                    <td className="px-3 text-ink-soft">{x.department}</td>
                    <td className="num px-3 text-right text-ink-soft">{x.years != null ? `${x.years} yrs` : '—'}</td>
                    <td className="num px-3 text-right">{x.op_today ? <>{x.op_today}{x.op_waiting ? <span className="text-ink-soft"> · {x.op_waiting} waiting</span> : ''}</> : <span className="text-ink-faint">—</span>}</td>
                    <td className="num px-3 text-right">{x.inpatients || '—'}</td>
                    <td className="num px-3 text-right text-ink-soft">{fmtNum(x.op_30)}</td>
                    <td className="num px-3 text-right text-ink-soft">{fmtNum(x.admissions_30)}</td>
                    <td className="num px-3 text-right">{crore(x.revenue_30)}</td>
                    <td className={`num pr-5 text-right ${x.open_alerts ? 'font-semibold text-sev-high' : 'text-ink-faint'}`}>{x.open_alerts || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {d && <Pager page={d.page} size={d.size} total={d.total} onPage={(p) => { set({ page: String(p) }); window.scrollTo({ top: 0 }); }} noun="doctors" />}
    </div>
  );
}

export function DoctorDetail() {
  const { id } = useParams();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { api(`/doctors/${id}`).then(setD).catch((e) => setErr(e.message)); }, [id]);
  if (err) return <ErrorState message={err} />;
  if (!d) return <Loading rows={6} />;
  const x = d.doctor;
  return (
    <div className="space-y-4">
      <Link to="/doctors" className="inline-flex items-center gap-1.5 text-[13.5px] text-brand-600 hover:underline"><ArrowLeft className="h-4 w-4" />All doctors</Link>
      <section className="card px-5 py-4">
        <h1 className="text-[22px] font-semibold">{x.name}</h1>
        <p className="text-[13.5px] text-ink-soft">{x.designation} · {x.department}{x.joined_on ? ` · with the hospital since ${date(x.joined_on)} (${x.years} years)` : ''}</p>
      </section>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard label="Seen today" value={d.clinic.done} note={`${d.clinic.waiting} waiting · ${d.clinic.in_consult} in the room · ${d.clinic.booked} booked on the app`} />
        <KpiCard label="Inpatients now" value={x.inpatients} />
        <KpiCard label="Outpatients, 30 days" value={fmtNum(x.op_30)} />
        <KpiCard label="Admissions, 30 days" value={fmtNum(x.admissions_30)} />
        <KpiCard label="Revenue, 30 days" value={crore(x.revenue_30)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="card px-5 py-4">
          <h2 className="h-section">Last 14 days</h2>
          <div className="mt-3 h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={d.trend} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
                <CartesianGrid vertical={false} stroke="#E5E5EA" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6E6E73' }} interval={1} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#6E6E73' }} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip cursor={{ fill: '#F5F5F7' }} />
                <Bar dataKey="op" name="Outpatients seen" fill="#1D1D1F" radius={[3, 3, 0, 0]} />
                <Bar dataKey="ip" name="Admitted" fill="#0071E3" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="card px-5 py-4">
          <h2 className="h-section">Who pays for their inpatients, 90 days</h2>
          <ul className="mt-3 space-y-2 text-[13px]">
            {d.mix.map((m) => { const t = d.mix.reduce((s, r) => s + r.value, 0); return (
              <li key={m.label} className="grid grid-cols-[110px_minmax(0,1fr)_60px] items-center gap-3"><span className="capitalize">{m.label === 'cash' ? 'Self-pay' : m.label}</span><span className="h-2.5 rounded-full bg-surface-side"><span className="block h-2.5 rounded-full bg-ink" style={{ width: `${(m.value / t) * 100}%` }} /></span><span className="num text-right text-ink-soft">{Math.round((m.value / t) * 100)}%</span></li>
            ); })}
            {!d.mix.length && <li className="text-ink-soft">No admissions in 90 days.</li>}
          </ul>
        </section>
      </div>
      <section className="card overflow-hidden">
        <h2 className="h-section border-b border-ink-line px-5 py-3">Inpatients under their care <span className="font-normal text-ink-soft">{d.inpatients.length}</span></h2>
        {d.inpatients.length === 0 ? <Empty>No inpatients right now.</Empty> : (
          <ul className="divide-y divide-ink-line">
            {d.inpatients.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-[13px]">
                <Link to={`/patients/${p.id}`} state={{ from: `/doctors/${id}` }} className="min-w-[180px] font-medium text-brand-600 hover:underline">{p.name}</Link>
                <span className="text-ink-soft">{p.age}{p.gender} · {p.ward}, {p.bed}</span>
                <span className="min-w-0 flex-1 truncate text-ink-soft">{p.diagnosis}</span>
                {p.news2 != null && <span className={`num ${p.news2 >= 5 ? 'font-semibold text-sev-high' : 'text-ink-soft'}`}>NEWS2 {p.news2}</span>}
                {p.alerts > 0 && <span className="chip bg-[#FFF3E0] text-sev-high">{p.alerts} open {p.alerts === 1 ? 'alert' : 'alerts'}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
