import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { X, Check, Loader2, ChevronRight } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAutoRefresh, alertsChanged } from '../components/live.js';
import { useTour } from '../components/Tour.jsx';
import { useToast } from '../components/Toast.jsx';
import { SevTag, KpiCard, Loading, ErrorState } from '../components/Bits.jsx';
import { crore, fmtNum, ago, time, SEV } from '../util.js';

const BANNER_KEY = 'basil.tourBannerHidden';
const bannerHidden = () => { try { return sessionStorage.getItem(BANNER_KEY) === '1'; } catch { return false; } };

// Where "View" goes for an alert that is not about a patient.
const moduleFor = (a, modules) => {
  if (a.category === 'security' && modules.includes('access')) return '/access';
  if (a.category === 'operations' && modules.includes('command')) return '/command';
  return `/alerts?focus=${a.id}`;
};

function NeedCard({ a, modules, onAck, pending }) {
  const nav = useNavigate();
  const acked = a.status === 'acknowledged';
  return (
    <li className="flex gap-3 px-4 py-4 sm:px-5">
      <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${SEV[a.severity]?.dot || 'bg-ink-faint'}`} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 className="text-[14.5px] font-semibold leading-snug">{a.title}</h3>
          <span className="text-[12px] text-ink-soft">{SEV[a.severity]?.label} · {ago(a.created_at)}</span>
        </div>
        {a.why && <p className="mt-1 text-[13.5px] leading-relaxed text-ink-soft">{a.why}</p>}
        {a.action && <p className="mt-2 text-[13.5px]"><span className="text-ink-soft">Recommended: </span>{a.action}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {acked ? (
            <span className="inline-flex items-center gap-1 text-[13px] text-sev-ok"><Check className="h-4 w-4" aria-hidden />Acknowledged by {a.ack_by} at {time(a.ack_at)}. Not yet resolved.</span>
          ) : (
            <button className="btn btn-primary" onClick={() => onAck(a)} disabled={pending} aria-disabled={pending}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Acknowledge
            </button>
          )}
          {a.patient_id
            ? <button className="btn btn-line" onClick={() => nav(`/patients/${a.patient_id}`, { state: { from: '/home' } })}>View patient</button>
            : <button className="btn btn-line" onClick={() => nav(moduleFor(a, modules))}>View details</button>}
        </div>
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
    <div className="space-y-5">
      <div>
        <h1 className="text-[24px] font-semibold leading-tight">{d.greeting}, {first}.</h1>
        <p className="mt-1 text-[13.5px] text-ink-soft">
          {needs.length ? `Here is what matters most at ${d.hospital} right now.` : `Nothing needs you right now at ${d.hospital}.`}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 min-[900px]:grid-cols-4">
        {d.facts.map((f) => (
          <KpiCard key={f.label} label={f.label} value={f.money ? crore(f.value) : fmtNum(f.value)} />
        ))}
      </div>

      {!tour.active && !hideBanner && (
        <div className="card flex flex-wrap items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1 text-[13.5px]"><span className="font-medium">New to Basil?</span> <span className="text-ink-soft">A two-minute tour shows each screen, one sentence at a time.</span></div>
          <button className="btn btn-primary" onClick={() => tour.start({ patientId: d.tourPatientId })}>Start tour</button>
          <button className="rounded-md p-1 text-ink-soft hover:bg-surface-hover" aria-label="Hide the tour banner" onClick={dismissBanner}><X className="h-4 w-4" /></button>
        </div>
      )}

      <section aria-labelledby="needs-title">
        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-line px-4 py-3 sm:px-5">
            <h2 id="needs-title" className="h-section">Needs your attention</h2>
            {needs.length > 0 && <span className="text-[12.5px] text-ink-soft" aria-live="polite">{stillOpen} of {needs.length} still open</span>}
          </div>
          {needs.length === 0 ? <p className="px-5 py-8 text-center text-[13.5px] text-ink-soft">Nothing needs you right now.</p> : (
            <ol className="divide-y divide-ink-line">
              {needs.map((a) => <NeedCard key={a.id} a={a} modules={me.user.modules} onAck={ack} pending={pending === a.id} />)}
            </ol>
          )}
        </div>
        {d.openCount > stillOpen && me.user.modules.includes('alerts') && (
          <Link to="/alerts" className="mt-3 inline-flex items-center gap-0.5 text-[13px] text-brand-600 hover:underline">{d.openCount} open alerts in total<ChevronRight className="h-4 w-4" aria-hidden /></Link>
        )}
      </section>
    </div>
  );
}
