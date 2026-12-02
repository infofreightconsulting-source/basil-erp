import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { PageHead, Empty, Loading } from '../components/Bits.jsx';
import { maskPhone } from '../util.js';

export default function Patients() {
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  useEffect(() => {
    const t = setTimeout(() => api(`/patients?q=${encodeURIComponent(q)}`).then(setData), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="pb-10">
      <PageHead title="Patients" sub="Search by name, UHID, IP number or phone. Every record you open is logged in the audit trail." />
      <div className="mx-6">
        <input className="input max-w-xl py-2.5 text-base" placeholder="Search patients" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <section className="panel mt-4 overflow-x-auto">
          <p className="px-5 pt-4 text-sm text-ink-soft">{data?.mode === 'inpatients' ? 'Inpatients the AI is watching first, then critical care' : 'Results'}</p>
          {!data ? <Loading /> : data.patients.length === 0 ? <Empty>No patient matches “{q}”. Check the spelling or try the UHID.</Empty> : (
            <table className="mt-2 w-full min-w-[760px] text-sm">
              <thead className="text-left text-xs text-ink-faint">
                <tr className="border-b border-ink-line">
                  <th className="px-5 py-2 font-medium">Patient</th><th className="py-2 font-medium">UHID</th><th className="py-2 font-medium">Age</th>
                  <th className="py-2 font-medium">Where</th><th className="py-2 font-medium">Payer</th><th className="py-2 font-medium">Phone</th><th className="py-2 font-medium">ABHA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-line">
                {data.patients.map((p) => (
                  <tr key={p.id} className="hover:bg-basil-50">
                    <td className="px-5 py-2.5"><Link to={`/patients/${p.id}`} className="font-medium text-basil-800 hover:underline">{p.name}</Link></td>
                    <td className="num py-2.5 text-ink-soft">{p.uhid}</td>
                    <td className="py-2.5 text-ink-soft">{p.age}{p.gender}</td>
                    <td className="py-2.5">{p.bed ? `${p.ward}, ${p.bed}` : <span className="text-ink-faint">Not admitted</span>}</td>
                    <td className="py-2.5 text-ink-soft">{p.insurer || p.payer}</td>
                    <td className="num py-2.5 text-ink-soft">{maskPhone(p.phone)}</td>
                    <td className="py-2.5 text-ink-soft">{p.abha ? 'Linked' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}
