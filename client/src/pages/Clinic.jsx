import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Navigation, UserCheck, Clock } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import { useAutoRefresh } from '../components/live.js';
import { PageHead, Loading, ErrorState, Empty } from '../components/Bits.jsx';

const STAGE = { booked: ['Booked', 'text-ink-soft'], waiting: ['Arrived', 'text-sev-ok'] };

// The doctor's clinic: patients who booked on the app, where each one is (at home, on the way, arrived),
// and the next one to call in. Calling a patient tells their phone and the waiting-hall screen at once.
export default function Clinic() {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(null);
  const load = () => api('/clinic/today').then((r) => { setD(r); setErr(''); }).catch((e) => setErr(e.message));
  useAutoRefresh(load, 6000, ['event']);
  const act = async (id, what, msg) => {
    setBusy(id);
    try { await api(`/clinic/visits/${id}/${what}`, { method: 'POST' }); toast(msg); load(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={4} />;
  if (!d.doctor) return <Empty>Your login is not linked to a clinic.</Empty>;
  return (
    <div className="space-y-5">
      <PageHead title="My clinic" sub="Patients who booked on the Basil app. They wait at home and come in when the app tells them. Calling a patient in tells their phone and the waiting-hall screen at the same moment.">
        <span className="flex items-center gap-1.5 text-[13px] text-ink-soft"><MapPin className="h-4 w-4" />{d.doctor.room}</span>
      </PageHead>
      {!d.sessions.length && <Empty>No clinic session is running and nobody has booked for today yet.</Empty>}
      {d.sessions.map((s) => {
        const nextArrived = s.waiting.find((w) => w.status === 'waiting');
        return (
          <section key={s.key} className="card overflow-hidden">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-line px-5 py-3">
              <h2 className="h-section">{s.label} {!s.demo && <span className="font-normal text-ink-soft">{s.start} – {s.end}</span>}</h2>
              <span className="text-[12.5px] text-ink-soft">{s.done} seen · {s.waiting.length} to see</span>
            </div>
            {s.current ? (
              <div className="flex flex-wrap items-center gap-4 border-b border-ink-line bg-[#EAF6EC] px-5 py-4">
                <span className="flex h-14 w-14 flex-col items-center justify-center rounded-xl bg-white"><span className="text-[10px] text-ink-soft">Token</span><span className="text-[24px] font-semibold leading-none num">{s.current.token}</span></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] text-sev-ok">With you now</p>
                  <Link to={`/patients/${s.current.patientId}`} state={{ from: '/clinic' }} className="text-[16px] font-semibold text-ink hover:underline">{s.current.name}</Link>
                  <p className="text-[12.5px] text-ink-soft">{s.current.uhid} · open the record to order tests or prescribe</p>
                </div>
                <button className="btn btn-primary" disabled={busy === s.current.id} onClick={() => act(s.current.id, 'complete', `Token ${s.current.token} finished. Pharmacy and lab have the orders.`)}>Finish consultation</button>
              </div>
            ) : nextArrived && (
              <div className="flex flex-wrap items-center gap-4 border-b border-ink-line px-5 py-4">
                <p className="min-w-0 flex-1 text-[14px]">Next: <b>token {nextArrived.token}</b>, {nextArrived.name} has arrived.</p>
                <button className="btn btn-primary" disabled={busy === nextArrived.id} onClick={() => act(nextArrived.id, 'call', `Token ${nextArrived.token} called. Their phone and the hall screen show it now.`)}>Call in token {nextArrived.token}</button>
              </div>
            )}
            {s.waiting.length === 0 ? <Empty>Nobody waiting.</Empty> : (
              <ul className="divide-y divide-ink-line">
                {s.waiting.map((w) => {
                  const [label, tone] = w.status === 'booked' && w.lateMinutes ? [`Running ${w.lateMinutes} min late`, 'text-sev-high'] : w.status === 'booked' && w.onTheWay ? ['On the way', 'text-brand-600'] : STAGE[w.status];
                  return (
                    <li key={w.id} className="flex items-center gap-4 px-5 py-3">
                      <span className="w-10 text-center text-[18px] font-semibold num">{w.token}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-medium">{w.name}</p>
                        <p className="text-[12.5px] text-ink-soft">{w.uhid} · expected {w.estTime}</p>
                        {w.reason && <p className="text-[12.5px] text-ink-soft">Reason: {w.reason}</p>}
                      </div>
                      <span className={`flex items-center gap-1.5 text-[13px] font-medium ${tone}`}>
                        {w.status === 'waiting' ? <UserCheck className="h-4 w-4" /> : w.onTheWay ? <Navigation className="h-4 w-4" /> : <Clock className="h-4 w-4" />}{label}
                      </span>
                      {w.status === 'waiting' && !s.current && <button className="btn btn-line" disabled={busy === w.id} onClick={() => act(w.id, 'call', `Token ${w.token} called.`)}>Call in</button>}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
      {d.walkins > 0 && <p className="text-[12.5px] text-ink-soft">Plus {d.walkins} walk-in patients registered at the front desk today.</p>}
    </div>
  );
}
