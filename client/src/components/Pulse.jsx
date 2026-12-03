import { useEffect, useRef, useState } from 'react';
import { useLive, useSocketStatus } from './live.js';

// Connection status and the rate of live hospital events. Text only: the state matters, not decoration.
export default function Pulse() {
  const beats = useRef([]);
  const [perMin, setPerMin] = useState(0);
  const connected = useSocketStatus();
  useLive('event', () => beats.current.push(Date.now()));
  useEffect(() => {
    const i = setInterval(() => {
      const now = Date.now();
      beats.current = beats.current.filter((t) => now - t < 60000);
      setPerMin(beats.current.length);
    }, 2000);
    return () => clearInterval(i);
  }, []);
  return (
    <div className="flex items-center gap-2 text-[12.5px] text-ink-soft" title="Live events recorded in the last minute: check-ins, lab results, doors, discharges.">
      <span className={`h-[7px] w-[7px] rounded-full ${connected ? 'bg-sev-ok' : 'bg-sev-highDot'}`} aria-hidden />
      <span className={connected ? 'text-ink' : 'text-sev-high'}>{connected ? 'Live' : 'Reconnecting…'}</span>
      {connected && <span className="num hidden sm:inline">· {perMin} {perMin === 1 ? "event" : "events"} in the last minute</span>}
    </div>
  );
}
