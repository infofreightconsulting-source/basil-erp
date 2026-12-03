import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Users, BedDouble, Stethoscope, IndianRupee, X, Compass, Check, Loader2, ArrowRight } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAutoRefresh, alertsChanged } from '../components/live.js';
import { useTour } from '../components/Tour.jsx';
import { useToast } from '../components/Toast.jsx';
import { SevTag, KpiCard, Loading, ErrorState } from '../components/Bits.jsx';
import { crore, fmtNum, ago, time } from '../util.js';

const FACT_STYLE = [
  [Users, 'bg-blue-100 text-blue-700'], [BedDouble, 'bg-sky-100 text-sky-700'],
  [Stethoscope, 'bg-indigo-100 text-indigo-700'], [IndianRupee, 'bg-emerald-100 text-emerald-700'],
];
const BANNER_KEY = 'basil.tourBannerHidden';
const bannerHidden = () => { try { return sessionStorage.getItem(BANNER_KEY) === '1'; } catch { return false; } };

// Where "View" goes for an alert that is not about a patient.
const moduleFor = (a, modules) => {
  if (a.category === 'security' && modules.includes('access')) return '/access';
  if (a.category === 'operations' && modules.includes('command')) return '/command';
  return `/alerts?focus=${a.id}`;
};

function NeedCard({ a, n, modules, onAck, pending }) {
  const nav = useNavigate();
  const acked = a.status === 'acknowledged';
  return (
    <li className={`card card-pad flex gap-4 transition ${acked ? 'opacity-80' : ''}`}>
      <span className="num grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-900 text-sm font-semibold text-white" aria-label={`Item ${n}`}>{n}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-soft"><SevTag severity={a.severity} /><span>{ago(a.created_at)}</span></div>
        <h3 className="mt-1.5 font-display text-lg font-semibold leading-snug">{a.title}</h3>
        {a.why && <p className="mt-1 text-[15px] leading-relaxed text-ink-soft">{a.why}</p>}
        {a.action && (
          <div className="mt-3 rounded-xl bg-brand-100/70 px-4 py-3">
            <div className="text-xs font-semibold text-brand-700">What to do</div>
            <p className="mt-0.5 text-[15px] font-medium">{a.action}</p>
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {acked ? (
            <button className="btn cursor-default bg-[#E6F6EC] text-[#1B7F4B]" disabled aria-disabled="true"><Check className="h-4 w-4" aria-hidden />Acknowledged</button>
          ) : (
            <button className="btn btn-primary hover:-translate-y-px" onClick={() => onAck(a)} disabled={pending} aria-disabled={pending}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Acknowledge
            </button>
          )}
          {a.patient_id
            ? <button className="btn btn-line" onClick={() => nav(`/patients/${a.patient_id}`, { state: { from: '/home' } })}>View patient<ArrowRight className="h-4 w-4" aria-hidden /></button>
            : <button className="btn btn-line" onClick={() => nav(moduleFor(a, modules))}>View details<ArrowRight className="h-4 w-4" aria-hidden /></button>}
        </div>
        {acked && a.ack_by && <p className="mt-2 text-[13px] text-sev-ok">Acknowledged by {a.ack_by} at {time(a.ack_at)}. Not yet resolved.</p>}
      </div>
    </li>
  );
}

export default function Home() {
  const { me } = useAuth();
  const tour = useTour();
  const toast = useToast();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [pending, setPending] = useState(null);
  const [hideBanner, setHideBanner] = useState(bannerHidden);
  const load = async () => {
    try { setD(await api('/home')); setErr(''); } catch (e) { setErr(e.message); }
  };
  useAutoRefresh(load, 20000, ['alert']);

  const ack = async (a) => {
    if (pending) return;
    setPending(a.id);
    const before = d;
    setD({ ...d, needs: d.needs.map((x) => (x.id === a.id ? { ...x, status: 'acknowledged', ack_by: me.user.name, ack_at: new Date().toISOString() } : x)) });
    try {
      const saved = await api(`/alerts/${a.id}/acknowledge`, { method: 'POST' });
      setD((cur) => ({ ...cur, needs: cur.needs.map((x) => (x.id === a.id ? { ...x, ...saved } : x)) }));
      toast('Acknowledged. The alert stays open until it is resolved.');
      alertsChanged();
    } catch (e) {
      setD(before);
      toast(`Could not acknowledge: ${e.message}`, 'error');
    } finally {
      setPending(null);
    }
  };
  const dismissBanner = () => { try { sessionStorage.setItem(BANNER_KEY, '1'); } catch { /* ignore */ } setHideBanner(true); };

  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={4} />;
  const first = me.user.name.replace(/^(Dr\.|Sr\.)\s*/, '').split(' ')[0];
  const needs = [...d.needs].sort((x, y) => (x.status === 'acknowledged') - (y.status === 'acknowledged'));
  const stillOpen = needs.filter((x) => x.status === 'open').length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[30px] font-semibold leading-tight tracking-tight sm:text-[32px]">{d.greeting}, {first}.</h1>
        <p className="mt-1.5 text-[16px] text-ink-soft">
          {needs.length ? `Here is what matters most at ${d.hospital} right now.` : `Nothing needs you right now at ${d.hospital}.`}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 min-[600px]:grid-cols-2 min-[900px]:grid-cols-4">
        {d.facts.map((f, i) => (
          <KpiCard key={f.label} icon={FACT_STYLE[i][0]} tint={FACT_STYLE[i][1]} label={f.label} value={f.money ? crore(f.value) : fmtNum(f.value)} />
        ))}
      </div>

      {!tour.active && !hideBanner && (
        <div className="relative flex flex-wrap items-center gap-4 overflow-hidden rounded-card bg-gradient-to-r from-[#0B1B3F] to-[#1D4ED8] px-6 py-5 text-white shadow-card">
          <Compass className="h-8 w-8 shrink-0 text-brand-300" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="font-display text-lg font-semibold">New to Basil? Take the 2-minute guided tour.</div>
            <div className="text-sm text-brand-100">It walks you through each screen with one sentence at each stop.</div>
          </div>
          <button className="btn bg-white px-5 py-2.5 text-brand-900 hover:bg-brand-100" onClick={() => tour.start({ patientId: d.tourPatientId })}>Start the tour</button>
          <button className="rounded-lg p-1.5 text-brand-100 hover:bg-white/10" aria-label="Hide the tour banner" onClick={dismissBanner}><X className="h-5 w-5" /></button>
        </div>
      )}

      <section aria-labelledby="needs-title">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="needs-title" className="h-section">Needs your attention</h2>
          {needs.length > 0 && <span className="text-sm text-ink-soft" aria-live="polite">{stillOpen} of {needs.length} still open</span>}
        </div>
        <ol className="space-y-4">
          {needs.map((a) => <NeedCard key={a.id} a={a} n={d.needs.findIndex((x) => x.id === a.id) + 1} modules={me.user.modules} onAck={ack} pending={pending === a.id} />)}
        </ol>
        {d.openCount > stillOpen && me.user.modules.includes('alerts') && (
          <Link to="/alerts" className="mt-4 inline-flex items-center gap-1.5 font-medium text-brand-700 hover:underline">The AI is tracking {d.openCount} open items in total. See them all<ArrowRight className="h-4 w-4" aria-hidden /></Link>
        )}
      </section>
    </div>
  );
}
