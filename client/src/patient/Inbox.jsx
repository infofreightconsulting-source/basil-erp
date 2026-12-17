import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { papi } from './papi.js';
import { usePatient } from './PatientApp.jsx';
import { Top, Loading, DemoNote, when, useData } from './ui.jsx';

// What the hospital sent to this phone. In production these go by WhatsApp or SMS; in the demo they land here.
export default function Inbox() {
  const { refresh, me } = usePatient();
  const [cat, setCat] = useState('');
  const [who, setWho] = useState('');
  const { data } = useData(() => papi(`/inbox?${new URLSearchParams({ ...(cat && { cat }), ...(who && { patient: who }) })}`), [cat, who]);
  useEffect(() => { if (data?.some((m) => !m.read_at)) papi('/inbox/read', { method: 'POST' }).then(refresh).catch(() => {}); }, [data, refresh]);
  return (
    <div>
      <Top title="Messages" back={false} />
      <div className="space-y-3 px-4 pt-4 lg:px-0">
        <DemoNote>Demo: these would arrive on WhatsApp. Here they appear the moment the hospital sends them.</DemoNote>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:px-0" role="group" aria-label="Filter messages">
          {[['', 'All'], ['visits', 'Visits'], ['reports', 'Reports'], ['medicines', 'Medicines'], ['bills', 'Bills'], ['stay', 'Hospital stay']].map(([k, l]) => (
            <button key={k || 'all'} onClick={() => setCat(k)} aria-pressed={cat === k} className={`shrink-0 rounded-full border px-3 py-1 text-[13.5px] font-medium ${cat === k ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-line bg-white'}`}>{l}</button>
          ))}
          {me.members.length > 1 && (
            <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Family member" className="h-[30px] shrink-0 rounded-full border border-ink-line bg-white px-3 text-[13.5px]">
              <option value="">Everyone</option>
              {me.members.map((m) => <option key={m.id} value={m.id}>{m.name.split(' ')[0]}</option>)}
            </select>
          )}
        </div>
        {!data ? <Loading /> : !data.length ? <p className="py-10 text-center text-[15px] text-ink-soft">{cat || who ? 'No messages match these filters.' : 'No messages yet.'}</p> : data.map((m) => {
          const body = (
            <>
              <div className="flex items-baseline justify-between gap-3"><p className={`text-[15px] ${m.read_at ? 'font-medium' : 'font-semibold'}`}>{m.title}</p><span className="shrink-0 text-[11.5px] text-ink-faint">{when(m.created_at)}</span></div>
              <p className="mt-0.5 text-[14px] text-ink-soft">{m.body}</p>
              {m.patient && me.members.length > 1 && <p className="mt-1 text-[12px] text-ink-faint">{m.patient}</p>}
            </>
          );
          return m.link
            ? <Link key={m.id} to={m.link} className={`block rounded-2xl border bg-white p-4 hover:bg-surface-hover ${m.read_at ? 'border-ink-line' : 'border-brand-300'}`}>{body}</Link>
            : <div key={m.id} className="rounded-2xl border border-ink-line bg-white p-4">{body}</div>;
        })}
      </div>
    </div>
  );
}
