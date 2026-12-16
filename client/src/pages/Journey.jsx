import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Smartphone, Monitor, Play, CalendarPlus, QrCode, Stethoscope, FlaskConical, BellRing, BedDouble, Pill, Activity, Check } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useToast } from '../components/Toast.jsx';
import { useAutoRefresh } from '../components/live.js';
import { PageHead, Loading, Empty } from '../components/Bits.jsx';

// The eight steps of one patient's story. For each: what the patient feels, what Basil does, what the AI adds,
// and what usually happens in a hospital running an ordinary system.
const STEPS = [
  { key: 'book', title: 'Book appointment', icon: CalendarPlus,
    patient: 'Books from the phone in under a minute and pays by UPI.',
    basil: 'Token, bill, the doctor’s list and the front desk update together.',
    ai: 'Works out the wait from the live queue and tells them when to leave home.',
    usual: 'A phone call or a counter queue; details typed again at the desk.' },
  { key: 'visit', title: 'Visit hospital', icon: QrCode,
    patient: 'Arrives when it is their turn and scans the QR at the entrance.',
    basil: 'Desk, clinic nurse and the hall screen see the arrival at once.',
    ai: 'Keeps every waiting time current as patients arrive early or late.',
    usual: 'An hour or more in a crowded waiting hall.' },
  { key: 'consult', title: 'Consultation', icon: Stethoscope,
    patient: 'The phone says when to walk in, and which room.',
    basil: 'Vitals are already in the record; orders reach the lab and pharmacy as the doctor makes them.',
    ai: 'Checks each medicine against the patient’s results before it is saved.',
    usual: 'Paper slips; the patient carries orders from counter to counter.' },
  { key: 'lab', title: 'Lab reports', icon: FlaskConical,
    patient: 'Gives the sample once. No waiting for a paper report.',
    basil: 'Results go from the analyser into the record in seconds.',
    ai: 'Reads every result the moment it is released and compares it with earlier ones.',
    usual: 'The report waits until someone opens it.' },
  { key: 'action', title: 'Doctor’s immediate action', icon: BellRing,
    patient: 'Is called back before leaving the hospital.',
    basil: 'The alert reaches the doctor’s phone with the values and the reason. If nobody takes it in 10 minutes, it goes to the Medical Director.',
    ai: 'Spots a raised heart marker in an outpatient who has already left the room.',
    usual: 'The patient goes home. The result is seen at the next visit.' },
  { key: 'admit', title: 'Admission', icon: BedDouble,
    patient: 'The family sees the ward, bed, doctor and bill so far on the phone.',
    basil: 'Bed, ward nurses, billing and pharmacy all know at once. No admission-desk queue.',
    ai: 'Carries the reason for admission into every check that follows.',
    usual: 'The family runs between desks for a bed, a file and an estimate.' },
  { key: 'treat', title: 'Treatment', icon: Pill,
    patient: 'The family is told when treatment starts and when medicines reach the ward.',
    basil: 'Each prescription reaches pharmacy, stock and the bill in one step.',
    ai: 'Checks kidney function, potassium, bleeding risk and duplicates before saving.',
    usual: 'Problems are found after the dose is given.' },
  { key: 'monitor', title: 'Monitoring', icon: Activity,
    patient: 'The family gets the latest check without calling the ward.',
    basil: 'Every observation and repeat test lands on one timeline.',
    ai: 'Scores each set of vitals and catches trends across reports, like a rising troponin.',
    usual: 'Trends are missed between shifts and paper charts.' },
];

const fast = (ms) => (ms < 1000 ? `${Math.max(1, ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const time = (d) => new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const gap = (a, b) => {
  const s = Math.max(0, Math.round((new Date(b) - new Date(a)) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60 ? `${s % 60} s` : ''}`.trim();
};

export default function Journey() {
  const toast = useToast();
  const [story, setStory] = useState(undefined);
  const [pick, setPick] = useState(null);
  const [starting, setStarting] = useState(false);
  const [phoneKey, setPhoneKey] = useState(0);
  const loadStory = () => api('/journey/story').then(setStory).catch(() => {});
  useAutoRefresh(loadStory, 3000, ['event']);

  const start = async () => {
    setStarting(true);
    try {
      await api('/journey/story', { method: 'POST' });
      setPick(null);
      setPhoneKey((k) => k + 1);
      toast('Story started. Srinivas Reddy has booked a cardiology token on his phone.');
      loadStory();
    } catch (e) { toast(e.message, 'error'); } finally { setStarting(false); }
  };

  const st = story?.story;
  const stages = st ? STEPS.map((s) => ({ ...s, ...(st.stages.find((x) => x.key === s.key) || {}) })) : STEPS;
  const reached = stages.filter((s) => s.at);
  const current = reached[reached.length - 1];
  const shown = stages.find((s) => s.key === pick) || current || stages[0];
  const running = st && !st.endedAt;
  const first = reached[0];
  const treated = stages.find((s) => s.key === 'treat' && s.at);

  return (
    <div className="space-y-5">
      <PageHead title="Patient journey, live" sub="One patient’s story from booking to monitoring. The patient’s phone on the left is real; every step on the right is a real record moving through the hospital. Press Play to run it: about six minutes. Tap the phone yourself at any time; the story waits for you.">
        <div className="flex gap-2">
          <a href="/display" target="_blank" rel="noreferrer" className="btn btn-line"><Monitor className="h-4 w-4" />Waiting-hall screen</a>
          {story?.demo && <button className="btn btn-primary" onClick={start} disabled={starting}><Play className="h-4 w-4" />{running ? 'Start again' : 'Play the full story'}</button>}
        </div>
      </PageHead>

      <section className="card px-5 py-4" aria-label="The patient’s story">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold">{st ? `${st.patient}’s story` : 'The patient’s story'}</h2>
          <p className="text-[13px] text-ink-soft">
            {!st ? 'Press Play the full story to begin.' : treated && first ? <>Booking to treatment in <b className="text-ink">{gap(first.at, treated.at)}</b></> : running ? 'Playing…' : 'Finished'}
          </p>
        </div>
        <ol className="grid grid-cols-4 gap-y-4 lg:grid-cols-8">
          {stages.map((s, i) => {
            const Icon = s.icon;
            const done = !!s.at;
            const isCurrent = current?.key === s.key && running;
            const prev = stages[i - 1];
            return (
              <li key={s.key} className="relative">
                {i > 0 && <span aria-hidden className={`absolute right-1/2 top-6 h-px w-full ${done ? 'bg-ink' : 'bg-ink-line'}`} />}
                <button onClick={() => setPick(s.key)} aria-pressed={shown.key === s.key}
                  className={`relative flex w-full flex-col items-center gap-1.5 rounded-xl px-1 py-1 text-center ${shown.key === s.key ? 'bg-surface-sel' : 'hover:bg-surface-hover'}`}>
                  <span className={`flex h-10 w-10 items-center justify-center rounded-full border-2 ${isCurrent ? 'border-brand-600 bg-brand-600 text-white' : done ? 'border-ink bg-ink text-white' : 'border-ink-line bg-white text-ink-faint'}`}>
                    {done && !isCurrent ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
                  </span>
                  <span className={`text-[12.5px] font-medium leading-tight ${done ? 'text-ink' : 'text-ink-soft'}`}>{s.title}</span>
                  <span className="num text-[11.5px] text-ink-faint">{done ? (prev?.at ? `+${gap(prev.at, s.at)}` : time(s.at)) : '—'}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      <div className="grid gap-5 lg:grid-cols-[400px_minmax(0,1fr)]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-[390px] max-w-full overflow-hidden rounded-[44px] border-[10px] border-ink bg-white shadow-pop">
            <iframe key={phoneKey} src="/app?demo=1" title="Patient app" className="block h-[760px] w-full" />
          </div>
          <a href="/app" target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-[13px] text-brand-600 hover:underline"><Smartphone className="h-4 w-4" />Open the patient app on its own (or on a phone)</a>
        </div>

        <div className="min-w-0 space-y-4">
          <StepCard step={shown} />
          <Feed />
          <StaffSide />
        </div>
      </div>
    </div>
  );
}

function StepCard({ step }) {
  const Icon = step.icon;
  const rows = [['The patient', step.patient], ['Basil', step.basil], ['The AI', step.ai]];
  return (
    <section className="card overflow-hidden" aria-live="polite">
      <div className="flex items-start gap-3 border-b border-ink-line px-5 py-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-white"><Icon className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[17px] font-semibold">{step.title}</h2>
          {step.at ? (
            <ul className="mt-1 space-y-0.5 text-[13.5px] text-ink">
              {step.facts.map((f) => <li key={f}>{f}</li>)}
            </ul>
          ) : <p className="mt-1 text-[13.5px] text-ink-soft">Not reached yet.</p>}
        </div>
        {step.at && <span className="num text-[12.5px] text-ink-soft">{time(step.at)}</span>}
      </div>
      <dl className="divide-y divide-ink-line">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[110px_minmax(0,1fr)] gap-3 px-5 py-2.5">
            <dt className="text-[12.5px] font-medium text-ink-soft">{k}</dt>
            <dd className="text-[13.5px] text-ink">{v}</dd>
          </div>
        ))}
        <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3 bg-surface-side px-5 py-2.5">
          <dt className="text-[12.5px] font-medium text-ink-faint">Usual system</dt>
          <dd className="text-[13.5px] text-ink-soft">{step.usual}</dd>
        </div>
      </dl>
    </section>
  );
}

// Every step as it reaches the hospital: which team got it, how fast, and what the AI did with it.
function Feed() {
  const [feed, setFeed] = useState(null);
  const seen = useRef(new Set());
  const [fresh, setFresh] = useState(new Set());
  const load = () => api('/journey/feed').then((rows) => {
    const isFirst = !seen.current.size;
    const newIds = rows.filter((r) => !seen.current.has(r.id)).map((r) => r.id);
    rows.forEach((r) => seen.current.add(r.id));
    if (!isFirst && newIds.length) setFresh(new Set(newIds));
    setFeed(rows);
  }).catch(() => {});
  useAutoRefresh(load, 2500, ['event']);
  useEffect(() => { if (!fresh.size) return undefined; const t = setTimeout(() => setFresh(new Set()), 2500); return () => clearTimeout(t); }, [fresh]);
  return (
    <section className="card overflow-hidden">
      <h2 className="h-section border-b border-ink-line px-5 py-3">What reached the hospital</h2>
      {!feed ? <Loading rows={5} /> : !feed.length ? <Empty>Nothing yet. Press Play the full story, or book a token on the phone.</Empty> : (
        <ol className="max-h-[520px] divide-y divide-ink-line overflow-y-auto">
          {feed.map((e) => (
            <li key={e.id} className={`grid grid-cols-[64px_minmax(0,1fr)] gap-3 px-5 py-3 ${fresh.has(e.id) ? 'flash' : ''}`}>
              <span className="num pt-0.5 text-[12.5px] text-ink-soft">{time(e.at)}</span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="chip bg-surface-side text-ink-soft">{e.lane}</span>
                  <span className="text-[13.5px] text-ink">{e.summary}</span>
                </div>
                {(e.reached.length > 0 || e.ai.length > 0) && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px]">
                    {e.reached.length > 0 && <span className="text-ink-faint">Reached</span>}
                    {e.reached.map((r) => <span key={r.who} className={`chip ${r.who.startsWith('Patient') ? 'bg-brand-100 text-brand-700' : 'bg-surface-side text-ink'}`}>{r.who}{r.n > 1 ? ` ×${r.n}` : ''}</span>)}
                    {e.ms != null && <span className="text-ink-faint">in {fast(e.ms)}</span>}
                    {e.ai.map((a) => <span key={a} className="chip bg-[#FFF3E0] text-sev-high">AI: {a}</span>)}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function StaffSide() {
  const { me } = useAuth();
  const has = (m) => me.user.modules.includes(m);
  const links = [['desk', '/desk?tab=app', 'front desk (app bookings)'], ['clinic', '/clinic', 'my clinic'], ['alerts', '/alerts', 'AI alerts'], ['pharmacy', '/pharmacy', 'pharmacy queue'], ['command', '/command', 'command centre']].filter(([m]) => has(m));
  return (
    <p className="text-[12.5px] text-ink-soft">
      To play the doctor yourself, sign in as <b>doctor</b> in another window and take the AI alert first; the story carries on from your decision.
      {links.length > 0 && <> Open: {links.map(([m, to, label], i) => <span key={m}>{i ? ', ' : ''}<Link className="text-brand-600 hover:underline" to={to}>{label}</Link></span>)}.</>}
    </p>
  );
}
