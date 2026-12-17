import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { api } from '../api.js';
import { PageHead, Empty, Loading, ErrorState, Pager } from '../components/Bits.jsx';

const SCOPES = [['inpatients', 'Inpatients'], ['today', 'Outpatients today'], ['all', 'All patients']];
const EMPTY = { ward: '', department: '', payer: '', alerts: '' };

export default function Patients() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(() => params.get('q') || '');
  const scope = params.get('scope') || 'inpatients';
  const page = Number(params.get('page')) || 1;
  const [f, setF] = useState(EMPTY);
  const [opts, setOpts] = useState({ wards: [], departments: [] });
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const req = useRef(0);

  const load = () => {
    const n = ++req.current;
    const qs = new URLSearchParams({ scope: q && scope === 'inpatients' && !params.get('scope') ? 'all' : scope, page: String(page), q });
    for (const [k, v] of Object.entries(f)) if (v) qs.set(k, v);
    api(`/patients?${qs}`).then((r) => { if (n === req.current) { setData(r); setErr(''); } }).catch((e) => { if (n === req.current) setErr(e.message); });
  };
  useEffect(() => { api('/patients/filters').then(setOpts).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t); }, [q, scope, page, f]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (patch) => setParams({ scope, page: '1', ...patch });
  const setFilter = (patch) => { setF({ ...f, ...patch }); set({}); };
  const filtered = q || Object.values(f).some(Boolean);
  const inpt = scope === 'inpatients';

  return (
    <div className="space-y-4">
      <PageHead title="Patients" sub="Search by name, UHID, IP number or phone, or filter the list. Every record you open is logged in the audit trail." />
      <div className="card p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="seg" role="tablist" aria-label="Which patients">
            {SCOPES.map(([k, l]) => <button key={k} role="tab" aria-selected={scope === k} onClick={() => setParams({ scope: k, page: '1' })}>{l}</button>)}
          </div>
          <label className="relative min-w-[260px] flex-1">
            <span className="sr-only">Search patients</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
            <input className="input pl-9" placeholder="Name, UHID, IP number or phone" value={q} onChange={(e) => { setQ(e.target.value); if (page !== 1) set({}); }} autoFocus />
          </label>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <select className="input" aria-label="Ward" value={f.ward} onChange={(e) => setFilter({ ward: e.target.value })} disabled={!inpt}>
            <option value="">All wards</option>{opts.wards.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <select className="input" aria-label="Department" value={f.department} onChange={(e) => setFilter({ department: e.target.value })} disabled={!inpt}>
            <option value="">All departments</option>{opts.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select className="input" aria-label="Payer" value={f.payer} onChange={(e) => setFilter({ payer: e.target.value })}>
            <option value="">All payers</option><option value="cash">Self-pay</option><option value="insurance">Insurance</option><option value="scheme">Government scheme</option><option value="corporate">Corporate</option>
          </select>
          <select className="input" aria-label="Alerts" value={f.alerts} onChange={(e) => setFilter({ alerts: e.target.value })}>
            <option value="">With or without alerts</option><option value="1">Only with open AI alerts</option>
          </select>
        </div>
        {filtered && <button className="mt-3 inline-flex items-center gap-1.5 text-[13px] text-brand-600" onClick={() => { setQ(''); setF(EMPTY); set({}); }}><X className="h-4 w-4" aria-hidden />Clear search and filters</button>}
      </div>

      <section className="card overflow-hidden">
        {err ? <div className="p-5"><ErrorState message={err} onRetry={load} /></div> : !data ? <div className="p-5"><Loading /></div> : data.patients.length === 0 ? <Empty>{q ? `No patient matches “${q}”. Check the spelling or try the UHID.` : 'No patients match these filters.'}</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="table-head border-b border-ink-line bg-surface-hover"><tr><th className="pl-5">Patient</th><th>UHID</th><th>Age</th><th>Where</th><th>Doctor</th><th>Payer</th><th>Phone</th><th className="text-right pr-5">AI alerts</th></tr></thead>
              <tbody className="divide-y divide-ink-line">
                {data.patients.map((p) => (
                  <tr key={p.id} className="hover:bg-surface-hover">
                    <td className="py-3 pl-5 pr-4"><Link to={`/patients/${p.id}`} className="font-medium text-brand-600 hover:underline">{p.name}</Link></td>
                    <td className="num px-4 py-3 text-ink-soft">{p.uhid}</td>
                    <td className="px-4 py-3 text-ink-soft">{p.age}{p.gender}</td>
                    <td className="px-4 py-3">{p.bed ? `${p.ward}, ${p.bed}` : <span className="text-ink-faint">Not admitted</span>}</td>
                    <td className="px-4 py-3 text-ink-soft">{p.doctor || '—'}</td>
                    <td className="px-4 py-3 text-ink-soft">{p.insurer || p.payer}</td>
                    <td className="num px-4 py-3 text-ink-soft">{p.phone}</td>
                    <td className={`num px-4 py-3 pr-5 text-right ${p.open_alerts ? 'font-semibold text-sev-high' : 'text-ink-faint'}`}>{p.open_alerts || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {data && <Pager page={data.page} size={data.size} total={data.total} onPage={(p) => { set({ page: String(p) }); window.scrollTo({ top: 0 }); }} noun="patients" />}
    </div>
  );
}
