import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { api } from '../api.js';
import { PageHead, Empty, Loading, ErrorState } from '../components/Bits.jsx';
import { initials } from '../util.js';

export default function Patients() {
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const load = () => api(`/patients?q=${encodeURIComponent(q)}`).then((r) => { setData(r); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <PageHead title="Patients" sub="Search by name, UHID, IP number or phone. Every record you open is logged in the audit trail." />
      <label className="relative block max-w-xl">
        <span className="sr-only">Search patients</span>
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
        <input className="input py-3 pl-10 text-base" placeholder="Search patients" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </label>
      <section className="card mt-5 overflow-hidden">
        <p className="px-5 pt-5 text-sm font-semibold text-ink-soft">{data?.mode === 'inpatients' ? 'Inpatients the AI is watching first, then critical care' : 'Results'}</p>
        {err ? <div className="p-5"><ErrorState message={err} onRetry={load} /></div> : !data ? <div className="p-5"><Loading /></div> : data.patients.length === 0 ? <Empty>No patient matches “{q}”. Check the spelling or try the UHID.</Empty> : (
          <div className="overflow-x-auto">
            <table className="mt-3 w-full min-w-[820px] text-sm">
              <thead className="table-head border-b border-ink-line bg-brand-50"><tr><th className="pl-5">Patient</th><th>UHID</th><th>Age</th><th>Where</th><th>Payer</th><th>Phone</th><th>ABHA</th></tr></thead>
              <tbody className="divide-y divide-ink-line">
                {data.patients.map((p) => (
                  <tr key={p.id} className="hover:bg-brand-50">
                    <td className="py-3 pl-5 pr-4">
                      <Link to={`/patients/${p.id}`} className="flex items-center gap-3 font-semibold text-brand-700 hover:underline">
                        <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-100 text-xs text-brand-700" aria-hidden>{initials(p.name)}</span>{p.name}
                      </Link>
                    </td>
                    <td className="num px-4 py-3 text-ink-soft">{p.uhid}</td>
                    <td className="px-4 py-3 text-ink-soft">{p.age}{p.gender}</td>
                    <td className="px-4 py-3">{p.bed ? `${p.ward}, ${p.bed}` : <span className="text-ink-faint">Not admitted</span>}</td>
                    <td className="px-4 py-3 text-ink-soft">{p.insurer || p.payer}</td>
                    <td className="num px-4 py-3 text-ink-soft">{p.phone}</td>
                    <td className="px-4 py-3 text-ink-soft">{p.abha ? 'Linked' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
