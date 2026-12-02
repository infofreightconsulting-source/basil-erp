import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Loading } from '../components/Bits.jsx';
import { date } from '../util.js';

function pickVoice() {
  const voices = window.speechSynthesis?.getVoices() || [];
  return voices.find((v) => v.lang === 'en-IN') || voices.find((v) => /India/i.test(v.name)) ||
    voices.find((v) => v.lang === 'en-GB') || voices.find((v) => v.lang?.startsWith('en')) || null;
}

export default function Briefing() {
  const [b, setB] = useState(null);
  const [error, setError] = useState('');
  const [line, setLine] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const stopRef = useRef(false);
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    api('/briefing').then(setB).catch((e) => setError(e.message));
    return () => { stopRef.current = true; window.speechSynthesis?.cancel(); };
  }, []);

  const play = async () => {
    if (!b) return;
    stopRef.current = false;
    setPlaying(true);
    window.speechSynthesis.cancel();
    for (let i = 0; i < b.script.length; i++) {
      if (stopRef.current) break;
      setLine(i);
      await new Promise((resolve) => {
        const u = new SpeechSynthesisUtterance(b.script[i]);
        const v = pickVoice();
        if (v) u.voice = v;
        u.rate = 0.98;
        u.onend = resolve;
        u.onerror = resolve;
        window.speechSynthesis.speak(u);
      });
    }
    setPlaying(false);
    setLine(-1);
  };
  const stop = () => { stopRef.current = true; window.speechSynthesis.cancel(); setPlaying(false); setLine(-1); };

  if (error) return <p className="p-8 text-sev-critical">{error}</p>;
  if (!b) return <Loading />;

  return (
    <div className="mx-auto max-w-3xl px-6 pb-16 pt-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Morning briefing</h1>
          <p className="mt-1 text-sm text-ink-soft">Written by the AI from the hospital's own data, for {date(b.day)} and right now.</p>
        </div>
        {canSpeak && (playing
          ? <button className="btn btn-line" onClick={stop}>Stop</button>
          : <button className="btn btn-primary" onClick={play}>Play briefing aloud</button>)}
      </div>

      <div className="mt-8 space-y-1.5 text-[19px] leading-relaxed">
        {b.script.map((s, i) => {
          const heading = s === 'Yesterday:';
          return (
            <p key={i} className={`rounded-md px-3 py-1 transition-colors ${line === i ? 'bg-basil-100 text-ink' : line >= 0 ? 'text-ink-faint' : 'text-ink'} ${heading ? 'pt-4 text-sm font-semibold text-ink-soft' : ''}`}>
              {s}
            </p>
          );
        })}
      </div>

      <p className="mt-10 border-t border-ink-line pt-4 text-xs leading-relaxed text-ink-faint">
        {b.voiceNote} {!canSpeak && 'This browser cannot speak aloud; the briefing is shown as text.'}
      </p>
    </div>
  );
}
