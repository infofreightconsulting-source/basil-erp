import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search, Stethoscope, Check } from 'lucide-react';
import { papi } from './papi.js';
import { usePatient } from './PatientApp.jsx';
import { Top, Section, Sheet, BigButton, DemoNote, money, dateLabel, useData } from './ui.jsx';

const isoIn = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + n * 86400000));

export default function Book() {
  const { me, refresh } = usePatient();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [who, setWho] = useState(Number(sp.get('for')) || me.members[0]?.id);
  const [dept, setDept] = useState(null);
  const [q, setQ] = useState('');
  const [date, setDate] = useState(isoIn(0));
  const [pick, setPick] = useState(null);
  const [type, setType] = useState('new');
  const [pay, setPay] = useState('upi');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const specs = useData(() => papi('/specialities'), []);
  const docs = useData(() => (dept ? papi(`/doctors?dept=${dept.id}&date=${date}`) : Promise.resolve(null)), [dept?.id, date]);
  useEffect(() => setPick(null), [dept?.id, date]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => isoIn(i)), []);
  const person = me.members.find((m) => m.id === who);
  const list = (specs.data || []).filter((s) => !q || s.name.toLowerCase().includes(q.toLowerCase()));

  const confirm = async () => {
    setBusy(true); setErr('');
    try {
      const r = await papi('/book', { method: 'POST', body: { patientId: who, doctorId: pick.doctor.id, date, session: pick.session.key, visitType: type, payMethod: pay } });
      await refresh();
      nav(`/app/visit/${r.id}?new=1`, { replace: true });
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };

  return (
    <div>
      <Top title="Book a token" />
      <div className="space-y-6 px-4 pt-4">
        <Section title="Who is it for?">
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
            {me.members.map((m) => (
              <button key={m.id} onClick={() => setWho(m.id)} aria-pressed={who === m.id}
                className={`shrink-0 rounded-xl border px-4 py-2.5 text-left ${who === m.id ? 'border-brand-600 bg-brand-100' : 'border-ink-line bg-white'}`}>
                <span className="block text-[15px] font-semibold">{m.name.split(' ')[0]}</span>
                <span className="text-[12px] text-ink-soft">{m.relation} · {m.age}y</span>
              </button>
            ))}
          </div>
        </Section>

        {!dept ? (
          <Section title="Which speciality?">
            <div className="flex h-11 items-center gap-2 rounded-xl border border-ink-line bg-white px-3">
              <Search className="h-4 w-4 text-ink-faint" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Heart, skin, children, bones…" aria-label="Search specialities" className="h-full flex-1 bg-transparent text-[15px] outline-none" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {list.map((s) => (
                <button key={s.id} onClick={() => setDept(s)} className="rounded-xl border border-ink-line bg-white p-3 text-left hover:bg-surface-hover">
                  <span className="block text-[14.5px] font-semibold leading-snug">{s.name}</span>
                  <span className="text-[12px] text-ink-soft">{s.doctors} doctors · {money(s.fee)}</span>
                </button>
              ))}
              {specs.data && !list.length && <p className="col-span-2 py-4 text-center text-[14px] text-ink-soft">No speciality matches “{q}”.</p>}
            </div>
          </Section>
        ) : (
          <>
            <div className="flex items-center justify-between rounded-xl bg-surface-side px-4 py-3">
              <span><span className="block text-[12px] text-ink-soft">Speciality</span><span className="text-[16px] font-semibold">{dept.name}</span></span>
              <button onClick={() => setDept(null)} className="text-[14px] font-medium text-brand-600">Change</button>
            </div>

            <Section title="Which day?">
              <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
                {days.map((d) => (
                  <button key={d} onClick={() => setDate(d)} aria-pressed={date === d}
                    className={`w-[68px] shrink-0 rounded-xl border py-2 text-center ${date === d ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-line bg-white'}`}>
                    <span className="block text-[11px] font-medium opacity-80">{dateLabel(d).split(' ')[0].replace(',', '')}</span>
                    <span className="text-[19px] font-semibold num">{Number(d.slice(8))}</span>
                  </button>
                ))}
              </div>
            </Section>

            <Section title="Doctor and session">
              {!docs.data ? <div className="skeleton h-32" /> : docs.data.doctors.map((d) => (
                <div key={d.id} className="rounded-2xl border border-ink-line bg-white p-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-sel text-ink-soft"><Stethoscope className="h-5 w-5" /></span>
                    <span className="min-w-0">
                      <span className="block text-[16px] font-semibold">{d.name}</span>
                      <span className="block text-[12.5px] text-ink-soft">{d.designation} · {money(d.fee)}</span>
                      <span className="block text-[12px] text-ink-faint">{d.room}</span>
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {d.sessions.filter((s) => s.works).map((s) => {
                      const sel = pick?.doctor.id === d.id && pick?.session.key === s.key;
                      return (
                        <button key={s.key} disabled={!s.open} onClick={() => setPick({ doctor: d, session: s })}
                          className={`rounded-xl border p-2.5 text-left ${sel ? 'border-brand-600 bg-brand-100' : s.open ? 'border-ink-line' : 'border-transparent bg-surface-side opacity-60'}`}>
                          <span className="block text-[14px] font-semibold">{s.label}</span>
                          <span className="block text-[12px] text-ink-soft">{s.demo ? 'Open now' : `${s.start} – ${s.end}`}</span>
                          <span className={`block text-[12px] font-medium ${s.open ? (s.left < 6 ? 'text-sev-high' : 'text-sev-ok') : 'text-ink-faint'}`}>{s.open ? `${s.left} tokens left · about ${s.approx}` : 'Closed'}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </Section>
          </>
        )}
      </div>

      {pick && (
        <div className="fixed inset-x-0 bottom-[60px] z-30 px-4">
          <div className="mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-white p-3 shadow-pop">
            <div className="min-w-0 flex-1"><p className="text-[12px] text-ink-soft">{dateLabel(date)} · {pick.session.label}</p><p className="truncate text-[15px] font-semibold">{person?.name.split(' ')[0]} · {pick.doctor.name}</p></div>
            <button onClick={() => setPick({ ...pick, confirm: true })} className="h-11 rounded-xl bg-brand-600 px-4 text-[15px] font-semibold text-white">Book · {money(pick.doctor.fee)}</button>
          </div>
        </div>
      )}

      <Sheet open={!!pick?.confirm} onClose={() => setPick({ ...pick, confirm: false })} title="Confirm and pay">
        {pick && (
          <div className="space-y-4">
            <dl className="space-y-2 rounded-xl bg-surface-side p-4 text-[14.5px]">
              {[['For', `${person?.name} (${person?.relation})`], ['Doctor', pick.doctor.name], ['When', `${dateLabel(date)} · ${pick.session.label}`], ['Expected around', pick.session.approx], ['Where', pick.doctor.room]].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3"><dt className="text-ink-soft">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
              ))}
              <div className="flex justify-between border-t border-ink-line pt-2"><dt className="text-ink-soft">Consultation fee</dt><dd className="font-semibold">{money(pick.doctor.fee)}</dd></div>
            </dl>
            <div className="seg w-full" role="group" aria-label="Visit type">
              {[['new', 'New problem'], ['followup', 'Follow-up']].map(([k, l]) => <button key={k} aria-pressed={type === k} onClick={() => setType(k)} className="flex-1 justify-center">{l}</button>)}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[['upi', 'UPI'], ['card', 'Card']].map(([k, l]) => (
                <button key={k} onClick={() => setPay(k)} aria-pressed={pay === k} className={`flex h-12 items-center justify-center gap-2 rounded-xl border text-[15px] font-medium ${pay === k ? 'border-brand-600 bg-brand-100' : 'border-ink-line'}`}>
                  {pay === k && <Check className="h-4 w-4 text-brand-600" />}{l}
                </button>
              ))}
            </div>
            <DemoNote>Demo: payment is simulated. No money is charged.</DemoNote>
            {err && <p className="text-[13px] text-sev-critical">{err}</p>}
            <BigButton disabled={busy} onClick={confirm}>Pay {money(pick.doctor.fee)} and book</BigButton>
          </div>
        )}
      </Sheet>
    </div>
  );
}
