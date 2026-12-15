import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';

// The waiting-hall TV: which token each doctor is seeing and who is next. Token numbers only — never names.
export default function Display() {
  const block = new URLSearchParams(window.location.search).get('block') || '';
  const [data, setData] = useState(null);
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const load = () => fetch(`/api/display${block ? `?block=${block}` : ''}`).then((r) => r.json()).then(setData).catch(() => {});
    load();
    const s = io({ auth: { display: true }, transports: ['websocket', 'polling'] });
    s.on('queue', load);
    const t = setInterval(load, 10000);
    const c = setInterval(() => setNow(new Date()), 15000);
    return () => { s.disconnect(); clearInterval(t); clearInterval(c); };
  }, [block]);
  return (
    <div className="min-h-full bg-ink p-8 text-white">
      <header className="mb-8 flex items-baseline justify-between">
        <h1 className="text-[34px] font-semibold">{data?.hospital || 'Basil'} · Outpatient clinics</h1>
        <p className="text-[28px] font-medium num">{now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true })}</p>
      </header>
      {!data ? <p className="text-[22px] text-white/60">Loading…</p> : !data.boards.length ? (
        <p className="text-[24px] text-white/60">No clinic is running right now. Book a token on the Basil app and wait at home.</p>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {data.boards.map((b) => (
            <div key={b.doctorId} className="rounded-2xl bg-white/10 p-6">
              <p className="text-[20px] font-semibold">{b.doctor}</p>
              <p className="text-[15px] text-white/70">{b.department} · {b.room}</p>
              <div className="mt-5 flex items-end justify-between">
                <div><p className="text-[14px] text-white/70">Now seeing</p><p className="text-[72px] font-semibold leading-none num">{b.serving ?? <span className="text-[28px] text-white/60">Not started</span>}</p></div>
                <div className="text-right"><p className="text-[14px] text-white/70">Next</p><p className="text-[30px] font-semibold num">{b.next.length ? b.next.join('  ') : <span className="text-[18px] text-white/60">No one waiting</span>}</p></div>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="mt-10 text-center text-[18px] text-white/60">Your phone tells you when it is your turn. Emergency is open 24 × 7.</p>
    </div>
  );
}
