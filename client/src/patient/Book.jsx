import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Search, Stethoscope, Check, HelpCircle, BedDouble, AlertTriangle, Phone } from 'lucide-react';
import { papi } from './papi.js';
import { usePatient } from './PatientApp.jsx';
import { Top, Section, Sheet, BigButton, LineButton, DemoNote, money, dateLabel, useData } from './ui.jsx';

const isoIn = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + n * 86400000));
const ORDER = { demo: -1, morning: 0, afternoon: 1, evening: 2 };

export function Steps({ at }) {
  const steps = ['Who', 'Speciality', 'Doctor and time', 'Confirm'];
  return (
    <ol className="flex gap-1.5" aria-label="Booking steps">
      {steps.map((s, i) => (
        <li key={s} className="flex-1" aria-current={i === at ? 'step' : undefined}>
          <span className={`block h-1 rounded-full ${i <= at ? 'bg-brand-600' : 'bg-ink-line'}`} />
          <span className={`mt-1 block text-[11px] ${i === at ? 'font-semibold text-ink' : 'text-ink-faint'}`}>{s}</span>
        </li>
      ))}
    </ol>
  );
}

export default function Book() {
  const { me, refresh } = usePatient();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [who, setWho] = useState(Number(sp.get('for')) || me.members.find((m) => !m.admission)?.id || me.members[0]?.id);
  const [dept, setDept] = useState(null);
  const [q, setQ] = useState('');
  const [date, setDate] = useState(isoIn(0));
  const [sort, setSort] = useState('earliest');
  const [pick, setPick] = useState(null);
  const [guide, setGuide] = useState(false);
  const specs = useData(() => papi('/specialities'), []);
  const docs = useData(() => (dept ? papi(`/doctors?dept=${dept.id}&date=${date}`) : Promise.resolve(null)), [dept?.id, date]);
  useEffect(() => setPick(null), [dept?.id, date, who]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => isoIn(i)), []);
  const person = me.members.find((m) => m.id === who);
  const list = (specs.data || []).filter((s) => !q || s.name.toLowerCase().includes(q.toLowerCase()));
  const doctors = useMemo(() => {
    const ds = [...(docs.data?.doctors || [])];
    const first = (d) => (d.suggested ? ORDER[d.suggested.key] ?? 9 : 99);
    if (sort === 'earliest') ds.sort((a, b) => first(a) - first(b) || b.sessions.reduce((n, s) => n + (s.open ? s.left : 0), 0) - a.sessions.reduce((n, s) => n + (s.open ? s.left : 0), 0));
    if (sort === 'fee') ds.sort((a, b) => a.fee - b.fee);
    if (sort === 'experience') ds.sort((a, b) => (b.years || 0) - (a.years || 0));
    return ds;
  }, [docs.data, sort]);
  const step = !dept ? (person?.admission ? 0 : 1) : 2;

  return (
    <div>
      <Top title="Book a token" />
      <div className="space-y-6 px-4 pt-4 lg:px-0">
        <Steps at={step} />
        <Section title="Who is it for?">
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
            {me.members.map((m) => (
              <button key={m.id} onClick={() => setWho(m.id)} aria-pressed={who === m.id}
                className={`shrink-0 rounded-xl border px-4 py-2.5 text-left ${who === m.id ? 'border-brand-600 bg-brand-100' : 'border-ink-line bg-white'}`}>
                <span className="block text-[15px] font-semibold">{m.name.split(' ')[0]}</span>
                <span className="text-[12px] text-ink-soft">{m.relation} · {m.age}y{m.admission ? ' · in hospital' : ''}</span>
              </button>
            ))}
          </div>
        </Section>

        {person?.admission ? <InpatientRequest person={person} specs={specs.data || []} /> : !dept ? (
          <Section title="Which speciality?">
            <div className="flex h-11 items-center gap-2 rounded-xl border border-ink-line bg-white px-3">
              <Search className="h-4 w-4 text-ink-faint" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Heart, skin, children, bones…" aria-label="Search specialities" className="h-full flex-1 bg-transparent text-[15px] outline-none" />
            </div>
            <button onClick={() => setGuide(true)} className="flex w-full items-center gap-3 rounded-xl border border-ink-line bg-white p-3 text-left hover:bg-surface-hover">
              <HelpCircle className="h-5 w-5 text-brand-600" />
              <span className="flex-1"><span className="block text-[14.5px] font-semibold">Not sure which department?</span><span className="text-[12.5px] text-ink-soft">Describe the problem and we will suggest where to start</span></span>
            </button>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
              {list.map((s) => (
                <button key={s.id} onClick={() => setDept(s)} className="rounded-xl border border-ink-line bg-white p-3 text-left hover:bg-surface-hover">
                  <span className="block text-[14.5px] font-semibold leading-snug">{s.name}</span>
                  <span className="block text-[12px] text-ink-soft">{s.doctors} doctors · from {money(s.fee)}</span>
                  {s.last_visit && <span className="mt-1 inline-block rounded-md bg-surface-side px-1.5 text-[11px] text-ink-soft">Visited before</span>}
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
              <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
                {days.map((d) => (
                  <button key={d} onClick={() => setDate(d)} aria-pressed={date === d}
                    className={`w-[68px] shrink-0 rounded-xl border py-2 text-center ${date === d ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-line bg-white'}`}>
                    <span className="block text-[11px] font-medium opacity-80">{dateLabel(d).split(' ')[0].replace(',', '')}</span>
                    <span className="text-[19px] font-semibold num">{Number(d.slice(8))}</span>
                  </button>
                ))}
              </div>
            </Section>

            <Section title="Doctor and time" action={(
              <div className="seg" role="group" aria-label="Sort doctors">
                {[['earliest', 'Earliest'], ['fee', 'Fee'], ['experience', 'Experience']].map(([k, l]) => <button key={k} aria-pressed={sort === k} onClick={() => setSort(k)}>{l}</button>)}
              </div>
            )}>
              {docs.data && <p className="px-1 text-[12.5px] text-ink-soft">Times allow {docs.data.travel} minutes to travel (from your settings) and 10 minutes to check in.</p>}
              {!docs.data ? <div className="skeleton h-32" /> : doctors.map((d) => (
                <div key={d.id} className="rounded-2xl border border-ink-line bg-white p-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-sel text-ink-soft"><Stethoscope className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[16px] font-semibold">{d.name}</span>
                      <span className="block text-[12.5px] text-ink-soft">{d.designation}{d.years ? ` · ${d.years} years here` : ''} · {money(d.fee)}</span>
                      <span className="block text-[12px] text-ink-faint">{d.room}</span>
                    </span>
                    {d.seenBefore && <span className="chip">Seen before</span>}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {d.sessions.filter((s) => s.works).map((s) => {
                      const sel = pick?.doctor.id === d.id && pick?.session.key === s.key;
                      const ok = s.open && s.feasible;
                      return (
                        <button key={s.key} disabled={!ok} onClick={() => setPick({ doctor: d, session: s })} aria-pressed={sel}
                          className={`rounded-xl border p-2.5 text-left ${sel ? 'border-brand-600 bg-brand-100' : ok ? 'border-ink-line' : 'border-transparent bg-surface-side opacity-60'}`}>
                          <span className="flex items-center justify-between text-[14px] font-semibold">{s.label}{d.suggested?.key === s.key && ok && <span className="text-[11px] font-medium text-brand-600">Suggested</span>}</span>
                          <span className="block text-[12px] text-ink-soft">{s.demo ? 'Open now' : `${s.start} – ${s.end}`}</span>
                          <span className={`block text-[12px] font-medium ${ok ? (s.left < 6 ? 'text-sev-high' : 'text-sev-ok') : 'text-ink-faint'}`}>
                            {!s.open ? 'Closed' : s.tooSoon ? 'Too soon to reach' : `Likely seen ${s.window}`}
                          </span>
                          {ok && <span className="block text-[11.5px] text-ink-faint">{s.left} tokens left</span>}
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

      {pick && !pick.confirm && (
        <div className="fixed inset-x-0 bottom-[60px] z-30 px-4 lg:bottom-6">
          <div className="mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-white p-3 shadow-pop">
            <div className="min-w-0 flex-1"><p className="text-[12px] text-ink-soft">{dateLabel(date)} · {pick.session.label} · {pick.session.window}</p><p className="truncate text-[15px] font-semibold">{person?.name.split(' ')[0]} · {pick.doctor.name}</p></div>
            <button onClick={() => setPick({ ...pick, confirm: true })} className="h-11 rounded-xl bg-brand-600 px-4 text-[15px] font-semibold text-white">Continue</button>
          </div>
        </div>
      )}

      <Confirm pick={pick} person={person} date={date} onClose={() => setPick(pick ? { ...pick, confirm: false } : null)}
        onBooked={async (id) => { await refresh(); nav(`/app/visit/${id}?new=1`, { replace: true }); }} />
      <Guide open={guide} onClose={() => setGuide(false)} help={me.help} onPick={(d) => { setGuide(false); setDept(specs.data?.find((s) => s.id === d.id) || d); }} />
    </div>
  );
}

function Confirm({ pick, person, date, onClose, onBooked }) {
  const [pay, setPay] = useState('upi');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const quote = useData(() => (pick?.confirm ? papi(`/quote?patientId=${person.id}&doctorId=${pick.doctor.id}`) : Promise.resolve(null)), [pick?.confirm, pick?.doctor.id, person?.id]);
  const fee = quote.data?.fee ?? pick?.doctor.fee;
  const book = async () => {
    setBusy(true); setErr('');
    try {
      const r = await papi('/book', { method: 'POST', body: { patientId: person.id, doctorId: pick.doctor.id, date, session: pick.session.key, payMethod: pay, reason } });
      await onBooked(r.id);
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <Sheet open={!!pick?.confirm} onClose={onClose} title="Confirm and pay">
      {pick && (
        <div className="space-y-4">
          <Steps at={3} />
          <dl className="space-y-2 rounded-xl bg-surface-side p-4 text-[14.5px]">
            {[['For', `${person?.name} (${person?.relation})`], ['Doctor', `${pick.doctor.name}, ${pick.doctor.department}`], ['When', `${dateLabel(date)} · ${pick.session.label}`],
              ['Likely seen', `${pick.session.window} (an estimate; we update it live)`], ['Where', pick.doctor.room],
              ['Visit type', quote.data?.followup ? 'Follow-up (seen in the last 14 days)' : 'New consultation']].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3"><dt className="shrink-0 text-ink-soft">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
            ))}
            <div className="space-y-1 border-t border-ink-line pt-2">
              <div className="flex justify-between"><dt className="text-ink-soft">Consultation fee</dt><dd>{money(pick.doctor.fee)}</dd></div>
              {quote.data?.followup && <div className="flex justify-between"><dt className="text-ink-soft">Follow-up discount (50%)</dt><dd>−{money(pick.doctor.fee - fee)}</dd></div>}
              <div className="flex justify-between text-[15.5px]"><dt className="font-semibold">To pay</dt><dd className="font-semibold">{money(fee)}</dd></div>
            </div>
          </dl>
          <label className="block">
            <span className="mb-1 block text-[13px] font-medium text-ink-soft">Reason for the visit (optional, the doctor sees this)</span>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2} className="w-full rounded-xl border border-ink-line p-3 text-[15px] outline-none focus:border-brand-600" placeholder="For example: chest discomfort on climbing stairs for a week" />
          </label>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Payment method">
            {[['upi', 'UPI'], ['card', 'Card']].map(([k, l]) => (
              <button key={k} onClick={() => setPay(k)} aria-pressed={pay === k} className={`flex h-12 items-center justify-center gap-2 rounded-xl border text-[15px] font-medium ${pay === k ? 'border-brand-600 bg-brand-100' : 'border-ink-line'}`}>
                {pay === k && <Check className="h-4 w-4 text-brand-600" />}{l}
              </button>
            ))}
          </div>
          <p className="text-[12.5px] text-ink-soft">Cancel or move the booking free of charge until you check in; a cancellation is refunded in full. If you are running late, tell us in the app and we hold your token for 30 minutes.</p>
          <DemoNote>Demo: payment is simulated. No money is charged.</DemoNote>
          {err && <p className="text-[13px] text-sev-critical">{err}</p>}
          <BigButton disabled={busy || quote.data === null && !quote.error} onClick={book}>Pay {money(fee)} and book</BigButton>
        </div>
      )}
    </Sheet>
  );
}

// "Not sure which department?" A keyword guide on the server; danger signs send the person to emergency instead.
function Guide({ open, onClose, onPick, help }) {
  const [text, setText] = useState('');
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { if (!open) { setRes(null); setErr(''); } }, [open]);
  const ask = async (e) => {
    e.preventDefault(); setErr('');
    try { setRes(await papi('/guide', { method: 'POST', body: { text } })); } catch (x) { setErr(x.message); }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Where should I start?">
      <form onSubmit={ask} className="space-y-3">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={400} aria-label="Describe the problem" className="w-full rounded-xl border border-ink-line p-3 text-[15px] outline-none focus:border-brand-600" placeholder="For example: knee pain for two weeks, worse on stairs" />
        {err && <p className="text-[13px] text-sev-critical">{err}</p>}
        <BigButton disabled={text.trim().length < 3}>Suggest a department</BigButton>
      </form>
      {res?.emergency && (
        <div className="mt-4 rounded-2xl border border-sev-critical/40 bg-sev-critical/5 p-4">
          <p className="flex items-center gap-2 text-[16px] font-semibold text-sev-critical"><AlertTriangle className="h-5 w-5 shrink-0" />{res.reason}: go to emergency now</p>
          <p className="mt-1 text-[14px] text-ink-soft">Do not wait for an outpatient token. Call an ambulance or come straight to the emergency department; it is open 24 × 7.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a href={`tel:${help?.ambulance || '108'}`} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-sev-critical text-[15px] font-semibold text-white"><Phone className="h-4 w-4" />Call 108</a>
            <a href={`tel:${(help?.emergency || '').replace(/\s/g, '')}`} className="flex h-11 items-center justify-center rounded-xl border border-ink-line bg-white text-[14px] font-medium">Emergency desk</a>
          </div>
        </div>
      )}
      {res && !res.emergency && (
        <div className="mt-4 space-y-2">
          <p className="text-[13px] text-ink-soft">A suggestion to help you choose, not a diagnosis. The doctor may refer you elsewhere.</p>
          {res.suggestions.map((d) => (
            <button key={d.id} onClick={() => onPick(d)} className="flex w-full items-center justify-between rounded-xl border border-ink-line bg-white p-3 text-left hover:bg-surface-hover">
              <span><span className="block text-[15px] font-semibold">{d.name}</span><span className="text-[12.5px] text-ink-soft">{d.why}</span></span>
              <span className="text-[14px] font-medium text-brand-600">Choose</span>
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}

// An admitted patient does not get an outpatient token: the family asks the treating doctor for another opinion.
function InpatientRequest({ person, specs }) {
  const a = person.admission;
  const [dep, setDep] = useState('');
  const [note, setNote] = useState('');
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true); setErr('');
    try { await papi('/consult-requests', { method: 'POST', body: { patientId: person.id, departmentId: Number(dep), note } }); setDone(true); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4 rounded-2xl border border-ink-line bg-white p-4">
      <div className="flex items-start gap-3">
        <BedDouble className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
        <div>
          <p className="text-[16px] font-semibold">{person.name.split(' ')[0]} is admitted</p>
          <p className="text-[13.5px] text-ink-soft">{a.ward}, bed {a.bed}. An outpatient token is not needed: the ward team brings other specialists to the bedside. Ask here and the treating doctor will reply in Messages.</p>
        </div>
      </div>
      {done ? (
        <div className="space-y-3">
          <p className="rounded-xl bg-surface-side p-3 text-[14px]">Request sent to the treating doctor. You will get a message when they reply.</p>
          <Link to={`/app/admission/${a.id}`} className="block text-center text-[14px] font-medium text-brand-600">See the stay</Link>
        </div>
      ) : (
        <>
          <label className="block">
            <span className="mb-1 block text-[13px] font-medium text-ink-soft">Which specialist?</span>
            <select value={dep} onChange={(e) => setDep(e.target.value)} className="h-11 w-full rounded-xl border border-ink-line bg-white px-3 text-[15px]">
              <option value="">Choose a speciality</option>
              {specs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={400} aria-label="Note for the doctor" className="w-full rounded-xl border border-ink-line p-3 text-[15px] outline-none focus:border-brand-600" placeholder="What would you like them to look at? (optional)" />
          {err && <p className="text-[13px] text-sev-critical">{err}</p>}
          <BigButton disabled={!dep || busy} onClick={send}>Ask the care team</BigButton>
          <LineButton onClick={() => window.history.back()}>Not now</LineButton>
        </>
      )}
    </div>
  );
}
