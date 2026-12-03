import { useEffect, useRef, useState } from 'react';
import { fmtNum } from '../util.js';
import { prefersReducedMotion } from './useCommandCharts.js';

const ROW = 34;
const LABEL_W = 170;

// A number that glides to its new value (instant when reduced motion is on).
export function AnimatedNumber({ value, format = fmtNum, ms = 450 }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (prefersReducedMotion() || from.current === value) { from.current = value; setShown(value); return undefined; }
    const start = performance.now();
    const a = from.current;
    let raf;
    const step = (t) => {
      const k = Math.min(1, (t - start) / ms);
      const eased = 1 - (1 - k) ** 3;
      setShown(Math.round(a + (value - a) * eased));
      if (k < 1) raf = requestAnimationFrame(step); else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); from.current = value; };
  }, [value, ms]);
  return <>{format(shown)}</>;
}

function niceMax(v) {
  if (v <= 5) return 5;
  const mag = 10 ** Math.floor(Math.log10(v));
  const n = v / mag;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * mag;
}

// Horizontal bars ranked by today's outpatients. Rows are keyed by department, so when the order
// changes each row slides to its new place instead of the labels swapping under fixed bars.
export default function DeptBars({ departments, limit = 12 }) {
  const [all, setAll] = useState(false);
  const [tip, setTip] = useState(null);
  const max = niceMax(Math.max(1, ...departments.map((d) => d.total)));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));
  const visible = all ? departments.length : Math.min(limit, departments.length);
  const rank = new Map(departments.map((d, i) => [d.id, i]));
  const ordered = [...departments].sort((a, b) => a.id - b.id); // stable DOM order: only positions change

  return (
    <div>
      <div className="relative">
      <div className="relative overflow-hidden transition-[height] duration-300 motion-reduce:transition-none" style={{ height: visible * ROW }}
        onMouseLeave={() => setTip(null)}>
        <div className="pointer-events-none absolute inset-y-0 right-10" style={{ left: LABEL_W }} aria-hidden>
          {ticks.map((t) => <div key={t} className="absolute inset-y-0 border-l border-[#E5EDF9]" style={{ left: `${(t / max) * 100}%` }} />)}
        </div>
        <ul aria-label="Outpatients by department today">
          {ordered.map((d) => {
            const i = rank.get(d.id);
            const hiddenRow = i >= visible;
            return (
              <li key={d.id} tabIndex={hiddenRow ? -1 : 0} aria-hidden={hiddenRow}
                aria-label={`${d.name}: ${d.total} patients, ${d.waiting} waiting, ${d.in_consult} in consultation, ${d.done} completed`}
                onMouseEnter={() => setTip({ d, i })} onFocus={() => setTip({ d, i })} onBlur={() => setTip(null)}
                className={`absolute inset-x-0 flex items-center rounded-lg outline-none transition-[transform,opacity] duration-500 ${hiddenRow ? 'opacity-0' : 'opacity-100'} ease-out hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-brand-600 motion-reduce:transition-none`}
                style={{ height: ROW, transform: `translateY(${i * ROW}px)` }}>
                <span className="shrink-0 truncate pr-3 text-right text-[13px] text-ink" style={{ width: LABEL_W }}>{d.name}</span>
                <span className="relative mr-10 h-[18px] flex-1">
                  <span className="absolute inset-y-0 left-0 rounded-r-md bg-[#2563EB] transition-[width] duration-500 ease-out motion-reduce:transition-none"
                    style={{ width: `${(d.total / max) * 100}%` }} />
                  <span className="num absolute top-1/2 -translate-y-1/2 pl-1.5 text-xs font-semibold text-ink transition-[left] duration-500 ease-out motion-reduce:transition-none"
                    style={{ left: `${(d.total / max) * 100}%` }}><AnimatedNumber value={d.total} /></span>
                </span>
              </li>
            );
          })}
        </ul>
        {tip && tip.i < visible && (
          <div role="tooltip" className="pointer-events-none absolute z-10 w-56 rounded-xl border border-ink-line bg-white p-3 text-[13px] shadow-pop"
            style={{ top: Math.min(tip.i * ROW + ROW, visible * ROW - 70), left: LABEL_W + 16 }}>
            <div className="font-semibold">{tip.d.name}</div>
            <dl className="mt-1.5 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-ink-soft">
              <dt>Total today</dt><dd className="num text-right font-semibold text-ink">{fmtNum(tip.d.total)}</dd>
              <dt>Waiting</dt><dd className="num text-right">{fmtNum(tip.d.waiting)}</dd>
              <dt>In consultation</dt><dd className="num text-right">{fmtNum(tip.d.in_consult)}</dd>
              <dt>Completed</dt><dd className="num text-right">{fmtNum(tip.d.done)}</dd>
            </dl>
          </div>
        )}
      </div>
      <div className="relative mr-10 h-5" style={{ marginLeft: LABEL_W }} aria-hidden>
        {ticks.map((t) => <span key={t} className="num absolute top-1 -translate-x-1/2 text-xs text-ink-soft" style={{ left: `${(t / max) * 100}%` }}>{fmtNum(t)}</span>)}
      </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
        <span>Patients registered today (seen or waiting), excluding no-shows. Resets at midnight IST.</span>
        {departments.length > limit && (
          <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={() => setAll((v) => !v)} aria-expanded={all}>
            {all ? `Show top ${limit}` : `Show all ${departments.length} departments`}
          </button>
        )}
      </div>
    </div>
  );
}
