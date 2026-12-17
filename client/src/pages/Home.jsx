import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { X, Check, Loader2, ChevronRight, ChevronDown, Search } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAutoRefresh, alertsChanged } from '../components/live.js';
import { useTour } from '../components/Tour.jsx';
import { useToast } from '../components/Toast.jsx';
import { KpiCard, Loading, ErrorState, Info } from '../components/Bits.jsx';
import { crore, fmtNum, ago, time, SEV } from '../util.js';
import OpsDashboard from './OpsDashboard.jsx';
import { Tile, GaugeBlock, LineBlock, DonutBlock, TableBlock, NowBlock, MeasuresBlock, StepsBlock } from '../components/Blocks.jsx';

const BANNER_KEY = 'basil.tourBannerHidden';
const bannerHidden = () => { try { return sessionStorage.getItem(BANNER_KEY) === '1'; } catch { return false; } };

const fmt = (v, f) => {
  if (f === 'money') return crore(v);
  if (f === 'pct') return `${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 1 })}%`;
  if (f === 'days') return `${v} days`;
  if (f === 'num') return fmtNum(v);
  return v;
};
const greetingNow = () => { const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date())); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const TONE = { bad: 'text-sev-critical', warn: 'text-sev-high' };

function Panel({ title, more, note, children, className = '' }) {
  return (
    <section className={`card flex min-w-0 flex-col overflow-hidden ${className}`}>
      <div className="flex items-center justify-between gap-2 border-b border-ink-line px-4 py-3 sm:px-5">
        <h2 className="h-section flex items-center gap-1.5">{title}{note && <Info label={`About ${title}`}>{note}</Info>}</h2>
        {more && <Link to={more.to} className="inline-flex shrink-0 items-center text-[12.5px] text-brand-600 hover:underline">{more.label}<ChevronRight className="h-3.5 w-3.5" aria-hidden /></Link>}
      </div>
      {children}
    </section>
  );
}

function Bars({ b }) {
  const max = b.max || Math.max(1, ...b.items.map((i) => i.value));
  const total = b.items.reduce((s, i) => s + i.value, 0);
  return (
    <Panel title={b.title} note={b.note}>
      {b.items.length === 0 ? <p className="px-5 py-6 text-[13px] text-ink-soft">Nothing recorded yet.</p> : (
        <ul className="space-y-2 px-4 py-4 sm:px-5" aria-label={b.title}>
          {b.items.map((i) => (
            <li key={i.label} className="grid grid-cols-[minmax(0,150px)_1fr_auto] items-center gap-3 text-[12.5px]">
              <span className="truncate text-ink" title={i.label}>{i.label}</span>
              <span className="h-2 rounded-full bg-surface-sel"><span className="block h-2 rounded-full bg-brand-600" style={{ width: `${(i.value / max) * 100}%` }} /></span>
              <span className="num w-24 text-right text-ink">{fmt(i.value, b.format)}{b.share && total ? <span className="text-ink-soft"> · {Math.round((i.value / total) * 100)}%</span> : null}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Trend({ b }) {
  const max = Math.max(1, ...b.points.map((p) => p.value));
  return (
    <Panel title={b.title} note={b.note}>
      <div className="flex h-48 items-end gap-3 px-4 pb-2 pt-5 sm:px-5" role="img" aria-label={`${b.title}: ${b.points.map((p) => `${p.label} ${fmt(p.value, b.format)}`).join(', ')}`}>
        {b.points.map((p) => (
          <div key={p.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
            <span className="num hidden whitespace-nowrap text-[11.5px] text-ink sm:block">{fmt(p.value, b.format)}</span>
            <span className={`w-full max-w-[56px] rounded-t-[3px] ${p.partial ? 'border border-dashed border-brand-600 bg-brand-100' : 'bg-brand-600'}`} style={{ height: `${Math.max(2, (p.value / max) * 100)}%` }} />
            <span className="text-[11.5px] text-ink-soft">{p.label}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function ListBlock({ b }) {
  return (
    <Panel title={b.title} more={b.more}>
      {b.items.length === 0 ? <p className="px-5 py-6 text-[13px] text-ink-soft">{b.empty}</p> : (
        <ul className="divide-y divide-ink-line">
          {b.items.map((i, k) => {
            const body = (
              <>
                {i.severity ? <span className={`mt-[6px] h-2 w-2 shrink-0 rounded-full ${SEV[i.severity]?.dot}`} aria-hidden /> : <span className="w-2 shrink-0" aria-hidden />}
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="text-[13.5px] font-medium text-ink">{i.title}</span>
                    {(i.meta || i.at) && <span className="text-[12px] text-ink-soft">{i.meta}{i.at ? ` · ${ago(i.at)}` : ''}</span>}
                  </span>
                  {i.sub && <span className="mt-0.5 block truncate text-[12.5px] leading-snug text-ink-soft" title={i.sub}>{i.sub}</span>}
                </span>
              </>
            );
            return (
              <li key={k}>
                {i.link
                  ? <Link to={i.link} state={{ from: '/home' }} className="flex gap-3 px-4 py-2.5 hover:bg-surface-hover sm:px-5">{body}</Link>
                  : <div className="flex gap-3 px-4 py-2.5 sm:px-5">{body}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function AlertRow({ a, onAck, pending }) {
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  return (
    <li className="px-4 py-3 sm:px-5">
      <div className="flex gap-3">
        <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${SEV[a.severity]?.dot}`} aria-hidden />
        <div className="min-w-0 flex-1">
          <button type="button" className="flex w-full items-start justify-between gap-3 text-left" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            <span className="text-[13.5px] font-semibold leading-snug">{a.title}</span>
            <span className="flex shrink-0 items-center gap-1 text-[12px] text-ink-soft">{SEV[a.severity]?.label} · {ago(a.created_at)}{a.escalated ? ' · moved up' : ''}<ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} aria-hidden /></span>
          </button>
          {open && (
            <div className="mt-1.5 space-y-1 text-[12.5px] leading-relaxed">
              {a.why && <p className="text-ink-soft">{a.why}</p>}
              {a.action && <p><span className="text-ink-soft">Recommended: </span>{a.action}</p>}
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {a.status === 'acknowledged'
              ? <span className="inline-flex items-center gap-1 text-[12.5px] text-sev-ok"><Check className="h-3.5 w-3.5" aria-hidden />Being handled by {a.ack_by}{a.ack_at ? ` since ${time(a.ack_at)}` : ''}</span>
              : (
                <button className="btn btn-primary h-7 px-2.5 text-[12.5px]" onClick={() => onAck(a)} disabled={pending === a.id} aria-disabled={pending === a.id}>
                  {pending === a.id && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}Acknowledge
                </button>
              )}
            <button className="btn btn-line h-7 px-2.5 text-[12.5px]" onClick={() => nav(a.patient_id ? `/patients/${a.patient_id}` : `/alerts?focus=${a.id}`, { state: { from: '/home' } })}>
              {a.patient_id ? 'View patient' : 'View details'}
            </button>
          </div>
        </div>
      </div>
    </li>
  );
}

function AlertsBlock({ b, onAck, pending }) {
  return (
    <Panel title={b.title} more={b.more} note="Select an alert to see why it matters and what is recommended.">
      {b.items.length === 0 ? <p className="px-5 py-6 text-[13px] text-ink-soft">{b.empty}</p> : (
        <ul className="divide-y divide-ink-line">
          {b.items.map((a) => <AlertRow key={a.id} a={a} onAck={onAck} pending={pending} />)}
        </ul>
      )}
    </Panel>
  );
}

function PatientSearch() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  return (
    <form className="card flex items-center gap-2 px-3 py-2.5" onSubmit={(e) => { e.preventDefault(); nav(`/patients?q=${encodeURIComponent(q.trim())}`); }} role="search">
      <Search className="h-4 w-4 text-ink-faint" aria-hidden />
      <input className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-ink-faint" placeholder="Find a patient by name, UHID, IP number or phone" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a patient" />
      <button className="btn btn-primary" disabled={!q.trim()}>Search</button>
    </form>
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
    if (me.user.role === 'coo') return;
    try { setD(await api('/home')); setErr(''); } catch (e) { setErr(e.message); }
  };
  useAutoRefresh(load, 30000, ['alert']);

  // Optimistic: the alert shows as being handled straight away and goes back if the server refuses.
  const ack = async (a) => {
    if (pending) return;
    setPending(a.id);
    const before = d;
    const patch = (x) => (x.id === a.id ? { ...x, status: 'acknowledged', ack_by: me.user.name, ack_at: new Date().toISOString() } : x);
    setD({ ...d, blocks: d.blocks.map((b) => (b.type === 'alerts' ? { ...b, items: b.items.map(patch) } : b)) });
    try {
      await api(`/alerts/${a.id}/acknowledge`, { method: 'POST' });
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

  if (me.user.role === 'coo') return <OpsDashboard me={me} greeting={greetingNow()} />;
  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={4} />;
  const first = me.user.name.replace(/^(Dr\.|Sr\.)\s*/, '').split(' ')[0];
  const kpis = d.blocks.find((b) => b.type === 'kpis');
  const rest = d.blocks.filter((b) => b.type !== 'kpis' && b.type !== 'note');
  const note = d.blocks.find((b) => b.type === 'note');
  const leadership = me.user.modules.includes('command');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-1.5 text-[24px] font-semibold leading-tight">{d.greeting}, {first}{note && <Info label="About these figures">{note.text}</Info>}</h1>
          <p className="mt-1 text-[13.5px] text-ink-soft">{d.title} · updated {time(d.asOf)}</p>
        </div>
      </div>

      {kpis && d.layout === 3 && (
        <div className={`grid grid-cols-2 gap-3 md:grid-cols-3 ${kpis.items.length >= 6 ? 'xl:grid-cols-6' : kpis.items.length === 5 ? 'xl:grid-cols-5' : 'xl:grid-cols-4'}`}>
          {kpis.items.map((k) => <Tile key={k.label} k={k} />)}
        </div>
      )}
      {kpis && d.layout !== 3 && (
        <div className={`grid grid-cols-2 gap-3 ${{ 5: 'min-[900px]:grid-cols-5', 6: 'min-[900px]:grid-cols-3 xl:grid-cols-6' }[kpis.items.length] || 'min-[900px]:grid-cols-4'}`}>
          {kpis.items.map((k) => <KpiCard key={k.label} label={k.label} value={fmt(k.value, k.format)} note={k.note} tone={TONE[k.tone] || ''} delta={k.delta} deltaLabel={k.deltaLabel} />)}
        </div>
      )}

      {leadership && !tour.active && !hideBanner && (
        <div className="card flex flex-wrap items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1 text-[13.5px]"><span className="font-medium">New to Basil?</span> <span className="text-ink-soft">Take the two-minute tour.</span></div>
          <button className="btn btn-primary" onClick={() => tour.start({ patientId: d.tourPatientId })}>Start tour</button>
          <button className="rounded-md p-1 text-ink-soft hover:bg-surface-hover" aria-label="Hide the tour banner" onClick={dismissBanner}><X className="h-4 w-4" /></button>
        </div>
      )}

      {d.layout === 3 ? (
        <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {rest.map((b, i) => {
            const span = { 2: 'lg:col-span-2', 3: 'lg:col-span-2 xl:col-span-3' }[b.span] || '';
            const C = { gauge: GaugeBlock, line: LineBlock, donut: DonutBlock, table: TableBlock, now: NowBlock, measures: MeasuresBlock, steps: StepsBlock, bars: Bars, list: ListBlock }[b.type];
            if (b.type === 'search') return <div key={i} className="lg:col-span-2 xl:col-span-3"><PatientSearch /></div>;
            if (b.type === 'actions') return <div key={i} className="flex flex-wrap gap-2 lg:col-span-2 xl:col-span-3">{b.items.map((x) => <Link key={x.to} to={x.to} className={`btn ${x.primary ? 'btn-primary' : 'btn-line'}`}>{x.label}</Link>)}</div>;
            if (b.type === 'alerts') return <div key={i} className={span}><AlertsBlock b={b} onAck={ack} pending={pending} /></div>;
            return C ? <div key={i} className={`min-w-0 ${span}`}><C b={b} /></div> : null;
          })}
        </div>
      ) : (
      <div className="grid gap-4 lg:grid-cols-2">
        {rest.map((b, i) => {
          if (b.type === 'search') return <div key={i} className="lg:col-span-2"><PatientSearch /></div>;
          if (b.type === 'actions') return <div key={i} className="flex flex-wrap gap-2 lg:col-span-2">{b.items.map((x) => <Link key={x.to} to={x.to} className={`btn ${x.primary ? 'btn-primary' : 'btn-line'}`}>{x.label}</Link>)}</div>;
          if (b.type === 'bars') return <Bars key={i} b={b} />;
          if (b.type === 'trend') return <Trend key={i} b={b} />;
          if (b.type === 'list') return <ListBlock key={i} b={b} />;
          if (b.type === 'alerts') return <div key={i} className={b.items.length > 2 ? 'lg:col-span-2' : ''}><AlertsBlock b={b} onAck={ack} pending={pending} /></div>;
          return null;
        })}
      </div>
      )}

    </div>
  );
}
