import { useEffect, useRef, useState } from 'react';
import {
  Play, Pause, Square, FileText, Siren, Stethoscope, BedDouble, Ambulance, Scissors, IndianRupee, ListChecks, ChevronDown, Gauge, Mic,
} from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { KpiCard, Loading, ErrorState } from '../components/Bits.jsx';
import { date, time } from '../util.js';

const ICON = { summary: FileText, critical: Siren, clinical: Stethoscope, beds: BedDouble, er: Ambulance, ot: Scissors, finance: IndianRupee, actions: ListChecks };
const TINT = { summary: 'bg-blue-100 text-blue-700', critical: 'bg-red-100 text-red-700', clinical: 'bg-indigo-100 text-indigo-700', beds: 'bg-sky-100 text-sky-700', er: 'bg-amber-100 text-amber-800', ot: 'bg-violet-100 text-violet-700', finance: 'bg-emerald-100 text-emerald-700', actions: 'bg-brand-100 text-brand-700' };

function pickVoice() {
  const voices = window.speechSynthesis?.getVoices() || [];
  return voices.find((v) => v.lang === 'en-IN') || voices.find((v) => /India/i.test(v.name)) ||
    voices.find((v) => v.lang === 'en-GB') || voices.find((v) => v.lang?.startsWith('en')) || null;
}

function SectionCard({ s }) {
  const Icon = ICON[s.key] || FileText;
  const long = s.lines.length > 4;
  const [open, setOpen] = useState(!long);
  const lines = open ? s.lines : s.lines.slice(0, 3);
  return (
    <section className="card card-pad">
      <h2 className="flex items-center gap-2 h-section"><Icon className="h-4 w-4 text-ink-soft" strokeWidth={1.8} aria-hidden />{s.title}</h2>
      {s.note && <p className="mt-1 text-[12.5px] text-ink-soft">{s.note}</p>}
      <ul className="mt-2.5 space-y-1.5 text-[13.5px] leading-relaxed">
        {lines.map((l, i) => <li key={i} className="flex gap-2"><span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-ink-faint" aria-hidden />{l}</li>)}
      </ul>
      {long && (
        <button className="mt-2 inline-flex items-center gap-1 text-[13px] text-brand-600" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? 'Show less' : `Show all ${s.lines.length}`}<ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
        </button>
      )}
    </section>
  );
}

export default function Briefing() {
  const { me } = useAuth();
  const [b, setB] = useState(null);
  const [error, setError] = useState('');
  const [line, setLine] = useState(-1);
  const [state, setState] = useState('idle'); // idle | playing | paused
  const [speechError, setSpeechError] = useState('');
  const [showTranscript, setShowTranscript] = useState(true);
  const stopRef = useRef(false);
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const load = () => { setError(''); api('/briefing').then(setB).catch((e) => setError(e.message)); };
  useEffect(() => {
    load();
    return () => { stopRef.current = true; window.speechSynthesis?.cancel(); };
  }, []);

  const play = async () => {
    if (!b) return;
    if (state === 'paused') { window.speechSynthesis.resume(); setState('playing'); return; }
    stopRef.current = false;
    setSpeechError('');
    setState('playing');
    setShowTranscript(true);
    window.speechSynthesis.cancel();
    for (let i = 0; i < b.script.length; i++) {
      if (stopRef.current) break;
      setLine(i);
      // eslint-disable-next-line no-await-in-loop
      await new Promise((resolve) => {
        const u = new SpeechSynthesisUtterance(b.script[i]);
        const v = pickVoice();
        if (v) u.voice = v;
        u.rate = 0.98;
        u.onend = resolve;
        u.onerror = (e) => { if (e.error !== 'interrupted' && e.error !== 'canceled') setSpeechError('This browser could not play the voice. The briefing is still shown as text.'); resolve(); };
        window.speechSynthesis.speak(u);
      });
    }
    setState('idle');
    setLine(-1);
  };
  const pause = () => { window.speechSynthesis.pause(); setState('paused'); };
  const stop = () => { stopRef.current = true; window.speechSynthesis.cancel(); setState('idle'); setLine(-1); };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!b) return <Loading rows={4} />;
  const first = me.user.name.replace(/^(Dr\.|Sr\.)\s*/, '').split(' ')[0];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-semibold leading-tight">Morning briefing</h1>
        <p className="mt-1 max-w-3xl text-[13.5px] text-ink-soft">For {date(b.day)} and right now · written by the AI from the hospital's own data · last updated {time(b.generatedAt)}</p>
      </div>

      <div className="card flex flex-wrap items-center gap-4 px-4 py-3.5 sm:px-5">
        <div className="min-w-0 flex-1">
          <div className="text-[14.5px] font-semibold">{b.greeting}, {first}.</div>
          <div className="text-[12.5px] text-ink-soft" aria-live="polite">
            {state === 'playing' ? `Playing · line ${line + 1} of ${b.script.length}` : state === 'paused' ? `Paused at line ${line + 1} of ${b.script.length}` : `${b.script.length} short lines · about ${Math.max(1, Math.round(b.script.join(' ').split(' ').length / 150))} minutes spoken`}
          </div>
        </div>
        {canSpeak ? (
          <div className="flex items-center gap-2">
            {state === 'playing'
              ? <button className="btn btn-primary" onClick={pause}><Pause className="h-3.5 w-3.5" aria-hidden />Pause</button>
              : <button className="btn btn-primary" onClick={play}><Play className="h-3.5 w-3.5" aria-hidden />{state === 'paused' ? 'Resume' : 'Play briefing'}</button>}
            {state !== 'idle' && <button className="btn btn-line" onClick={stop}><Square className="h-3.5 w-3.5" aria-hidden />Stop</button>}
          </div>
        ) : <span className="text-[12.5px] text-ink-soft">This browser cannot read aloud; the briefing is shown as text below.</span>}
      </div>
      {speechError && <p className="text-sm text-sev-critical" role="alert">{speechError}</p>}

      <div className="grid grid-cols-2 gap-3 min-[900px]:grid-cols-4">
        {b.kpis.map((k) => <KpiCard key={k.label} label={k.label} value={k.value} />)}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {b.sections.map((s) => <SectionCard key={s.key} s={s} />)}
      </div>

      <section className="card card-pad">
        <button className="flex w-full items-center justify-between text-left" onClick={() => setShowTranscript((v) => !v)} aria-expanded={showTranscript}>
          <h2 className="h-section">Spoken transcript</h2>
          <ChevronDown className={`h-5 w-5 text-ink-soft transition ${showTranscript ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        {showTranscript && (
          <div className="mt-3 space-y-0.5 text-[13.5px] leading-relaxed">
            {b.script.map((s, i) => (
              <p key={i} className={`rounded-lg px-3 py-1 transition-colors ${line === i ? 'bg-brand-100 text-ink' : line >= 0 ? 'text-ink-faint' : 'text-ink'} ${s === 'Yesterday:' ? 'pt-3 text-sm font-semibold text-ink-soft' : ''}`}>{s}</p>
            ))}
          </div>
        )}
        <p className="mt-4 border-t border-ink-line pt-3 text-[12.5px] leading-relaxed text-ink-soft">{b.voiceNote}</p>
      </section>
    </div>
  );
}
