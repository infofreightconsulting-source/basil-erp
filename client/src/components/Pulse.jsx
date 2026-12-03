import { useEffect, useRef, useState } from 'react';
import { useLive, useSocketStatus } from './live.js';

// An ECG-style trace drawn from the hospital's own event stream: every beat is something happening.
const W = 200, H = 30, STEP = 4;
export default function Pulse() {
  const beats = useRef([]);
  const [, setFrame] = useState(0);
  const [perMin, setPerMin] = useState(0);
  const connected = useSocketStatus();
  useLive('event', () => beats.current.push(Date.now()));
  useEffect(() => {
    const i = setInterval(() => {
      const now = Date.now();
      beats.current = beats.current.filter((t) => now - t < 60000);
      setPerMin(beats.current.length);
      setFrame((f) => f + 1);
    }, 250);
    return () => clearInterval(i);
  }, []);
  const now = Date.now();
  const span = 20000;
  const pts = [];
  for (let x = 0; x <= W; x += STEP) pts.push([x, H * 0.62]);
  for (const t of beats.current) {
    const age = now - t;
    if (age > span) continue;
    const i = Math.round((W - (age / span) * W) / STEP);
    const set = (k, y) => { if (pts[i + k]) pts[i + k][1] = y; };
    set(-1, H * 0.72); set(0, H * 0.06); set(1, H * 0.94); set(2, H * 0.55);
  }
  const d = pts.map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  return (
    <div className="flex items-center gap-4" title="Each spike is a live event in the hospital: a check-in, a lab result, a door, a discharge.">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="hidden overflow-visible lg:block" aria-hidden="true">
        <path d={d} fill="none" stroke="#2563EB" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <div className="leading-tight">
        <div className="num text-sm font-semibold text-ink">{perMin}<span className="font-sans font-normal text-ink-soft"> events/min</span></div>
        <div className={`flex items-center gap-1.5 text-xs ${connected ? 'text-sev-ok' : 'text-sev-high'}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-sev-ok' : 'bg-sev-highDot'}`} aria-hidden />
          {connected ? 'AI monitoring live' : 'Reconnecting to live feed…'}
        </div>
      </div>
    </div>
  );
}
