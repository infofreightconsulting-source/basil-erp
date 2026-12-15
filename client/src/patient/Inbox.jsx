import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { papi } from './papi.js';
import { usePatient } from './PatientApp.jsx';
import { Top, Loading, DemoNote, when, useData } from './ui.jsx';

// What the hospital sent to this phone. In production these go by WhatsApp or SMS; in the demo they land here.
export default function Inbox() {
  const { refresh } = usePatient();
  const { data } = useData(() => papi('/inbox'), []);
  useEffect(() => { if (data?.some((m) => !m.read_at)) papi('/inbox/read', { method: 'POST' }).then(refresh).catch(() => {}); }, [data, refresh]);
  return (
    <div>
      <Top title="Messages" back={false} />
      <div className="space-y-3 px-4 pt-4">
        <DemoNote>Demo: these would arrive on WhatsApp. Here they appear the moment the hospital sends them.</DemoNote>
        {!data ? <Loading /> : !data.length ? <p className="py-10 text-center text-[15px] text-ink-soft">No messages yet.</p> : data.map((m) => {
          const body = (
            <>
              <div className="flex items-baseline justify-between gap-3"><p className={`text-[15px] ${m.read_at ? 'font-medium' : 'font-semibold'}`}>{m.title}</p><span className="shrink-0 text-[11.5px] text-ink-faint">{when(m.created_at)}</span></div>
              <p className="mt-0.5 text-[14px] text-ink-soft">{m.body}</p>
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
