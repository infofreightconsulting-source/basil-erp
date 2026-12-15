import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Smartphone, Monitor, ArrowRight } from 'lucide-react';
import { api } from '../api.js';
import { useAutoRefresh } from '../components/live.js';
import { PageHead, Loading, Empty } from '../components/Bits.jsx';
import { useAuth } from '../auth.jsx';

const LANES = ['Patient', 'Front desk', 'Nursing', 'Doctor', 'Pharmacy', 'Laboratory', 'Billing', 'Wards'];
const fast = (ms) => (ms < 1000 ? `${Math.max(1, ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const time = (d) => new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

// Two sides of one story: the patient's phone on the left, and on the right every step as it reaches the
// hospital — which team got it, how fast, and what the AI did with it.
export default function Journey() {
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

  const now = Date.now();
  const lit = new Set((feed || []).filter((e) => now - new Date(e.at).getTime() < 12000).map((e) => e.lane));
  const count = (t) => (feed || []).filter((e) => e.type === t).length;
  const timed = (feed || []).filter((e) => e.ms != null);
  const median = timed.length ? timed.map((e) => e.ms).sort((a, b) => a - b)[Math.floor(timed.length / 2)] : null;

  return (
    <div className="space-y-5">
      <PageHead title="Patient journey, live" sub="Left: the Basil app as the patient sees it (signed in as the demo family). Right: each step the moment it reaches the hospital — the team that received it, how long it took, and what the AI did. Book a token on the phone and watch both sides move.">
        <a href="/display" target="_blank" rel="noreferrer" className="btn btn-line"><Monitor className="h-4 w-4" />Waiting-hall screen</a>
      </PageHead>

      <div className="grid gap-5 lg:grid-cols-[400px_minmax(0,1fr)]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-[390px] max-w-full overflow-hidden rounded-[44px] border-[10px] border-ink bg-white shadow-pop">
            <iframe src="/app?demo=1" title="Patient app" className="block h-[760px] w-full" />
          </div>
          <a href="/app" target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-[13px] text-brand-600 hover:underline"><Smartphone className="h-4 w-4" />Open the patient app on its own (or on a phone)</a>
        </div>

        <div className="min-w-0 space-y-4">
          <div className="card p-4">
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Hospital teams">
              {LANES.map((l, i) => (
                <span key={l} className="flex items-center gap-1.5">
                  <span className={`rounded-full px-3 py-1 text-[12.5px] font-medium transition-colors ${lit.has(l) ? 'bg-brand-600 text-white' : 'bg-surface-side text-ink-soft'}`}>{l}</span>
                  {i < LANES.length - 1 && <ArrowRight className="h-3.5 w-3.5 text-ink-faint" aria-hidden />}
                </span>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[['Booked on the app', count('op.booked')], ['Checked in by QR or desk', count('op.checkin')], ['Seen by the doctor', count('op.completed')], ['Typical time to reach a team', median == null ? '–' : fast(median)]].map(([k, v]) => (
                <div key={k}><p className="text-[12px] text-ink-soft">{k}</p><p className="num text-[22px] font-semibold">{v}</p></div>
              ))}
            </div>
            <p className="mt-2 text-[12px] text-ink-faint">Last 3 hours. The same events update the command centre, the home screens and Ask Basil — nothing is typed twice.</p>
          </div>

          <section className="card overflow-hidden">
            <h2 className="h-section border-b border-ink-line px-5 py-3">What reached the hospital</h2>
            {!feed ? <Loading rows={5} /> : !feed.length ? <Empty>Nothing yet. Book a token on the phone to start.</Empty> : (
              <ol className="divide-y divide-ink-line">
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
                          <span className="text-ink-faint">Reached</span>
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
          <StaffSide />
        </div>
      </div>
    </div>
  );
}

function StaffSide() {
  const { me } = useAuth();
  const has = (m) => me.user.modules.includes(m);
  const links = [['desk', '/desk?tab=app', 'front desk (app bookings)'], ['clinic', '/clinic', 'my clinic'], ['pharmacy', '/pharmacy', 'pharmacy queue'], ['command', '/command', 'command centre']].filter(([m]) => has(m));
  return (
    <p className="text-[12.5px] text-ink-soft">
      The staff side of the same visit is in the front desk (login <b>reception</b>), the doctor’s clinic (login <b>doctor</b>) and the pharmacy (login <b>pharmacy</b>).
      {links.length > 0 && <> Open: {links.map(([m, to, label], i) => <span key={m}>{i ? ', ' : ''}<Link className="text-brand-600 hover:underline" to={to}>{label}</Link></span>)}.</>}
    </p>
  );
}
