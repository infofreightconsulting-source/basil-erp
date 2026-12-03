import { useEffect, useMemo, useRef, useState } from 'react';
import { Fragment } from 'react';
import { Search, ShieldCheck, ShieldAlert, Lock, DoorOpen, Ban, LogIn, ChevronDown, X, Radio, Building2 } from 'lucide-react';
import { api } from '../api.js';
import { useAutoRefresh, useLive, useSocketStatus } from '../components/live.js';
import { KpiCard, Loading, ErrorState, Empty, Section } from '../components/Bits.jsx';
import { dateTime, time, fmtNum } from '../util.js';

const LEVEL = {
  critical: ['Critical', 'bg-red-50 text-sev-critical ring-1 ring-red-200'],
  restricted: ['Restricted', 'bg-amber-50 text-sev-high ring-1 ring-amber-200'],
  general: ['General', 'bg-blue-50 text-brand-700 ring-1 ring-blue-200'],
};
const RESULT = {
  granted: ['Granted', 'bg-green-50 text-sev-ok ring-1 ring-green-200'],
  denied: ['Denied', 'bg-red-50 text-sev-critical ring-1 ring-red-200'],
  held_open: ['Held open', 'bg-amber-50 text-sev-high ring-1 ring-amber-200'],
  forced: ['Forced open', 'bg-red-50 text-sev-critical ring-1 ring-red-200'],
};
const ROLE = { doctor: 'Doctors', nurse: 'Nurses', technician: 'Technicians', pharmacist: 'Pharmacists', admin_staff: 'IT and admin staff', security: 'Security', support: 'Support staff' };
const ROLE_FILTER = [['', 'All roles'], ['doctor', 'Doctor'], ['nurse', 'Nurse'], ['technician', 'Technician'], ['pharmacist', 'Pharmacist'], ['support', 'Support staff'], ['security', 'Security'], ['admin_staff', 'Administrative staff']];
const Pill = ({ map, k }) => { const [l, c] = map[k] || [k, 'bg-slate-50']; return <span className={`chip ${c}`}>{l}</span>; };
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();

function ZoneDetail({ id }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const load = () => { setErr(''); api(`/access/zones/${id}`).then(setD).catch((e) => setErr(e.message)); };
  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <div className="skeleton h-28" />;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div>
        <div className="text-xs font-semibold text-ink-soft">Who may enter</div>
        <p className="mt-1 text-[15px]">{d.zone.roles.map((r) => ROLE[r] || r).join(', ')}</p>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-white p-2"><div className="num text-lg font-semibold text-sev-ok">{d.today.granted}</div><div className="text-xs text-ink-soft">Entries today</div></div>
          <div className="rounded-lg bg-white p-2"><div className="num text-lg font-semibold text-sev-critical">{d.today.denied}</div><div className="text-xs text-ink-soft">Denied</div></div>
          <div className="rounded-lg bg-white p-2"><div className="num text-lg font-semibold text-sev-high">{d.today.door_warnings}</div><div className="text-xs text-ink-soft">Door warnings</div></div>
        </div>
      </div>
      <div>
        <div className="text-xs font-semibold text-ink-soft">Recent exceptions</div>
        {d.exceptions.length === 0 ? <p className="mt-1 text-sm text-ink-soft">None recorded.</p> : (
          <ul className="mt-1 space-y-1.5 text-sm">{d.exceptions.map((e, i) => <li key={i}><Pill map={RESULT} k={e.result} /> {dateTime(e.at)} · {e.staff || 'unknown card'}{e.role ? ` (${e.role})` : ''}</li>)}</ul>
        )}
      </div>
      <div>
        <div className="text-xs font-semibold text-ink-soft">Recent door activity</div>
        <ul className="mt-1 space-y-1 text-sm">{d.recent.map((e, i) => <li key={i} className="flex gap-2"><span className="num text-ink-soft">{time(e.at)}</span><span className={e.result === 'granted' ? '' : 'font-semibold text-sev-critical'}>{RESULT[e.result]?.[0]}</span><span className="truncate text-ink-soft">{e.staff || 'unknown card'}</span></li>)}</ul>
      </div>
    </div>
  );
}

function Zones({ zones, buildings }) {
  const [q, setQ] = useState('');
  const [level, setLevel] = useState('');
  const [block, setBlock] = useState('');
  const [sort, setSort] = useState('level');
  const [open, setOpen] = useState({});
  const rows = useMemo(() => {
    let r = zones.filter((z) => (!q || z.name.toLowerCase().includes(q.toLowerCase())) && (!level || z.level === level) && (!block || String(z.building_id) === block));
    if (sort === 'entries') r = [...r].sort((a, b) => b.granted - a.granted);
    if (sort === 'exceptions') r = [...r].sort((a, b) => b.exceptions - a.exceptions);
    return r;
  }, [zones, q, level, block, sort]);
  return (
    <Section title="Zones today" icon={Lock}>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="relative"><span className="sr-only">Search zones</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden /><input className="input pl-9" placeholder="Search zone name" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <select className="input" aria-label="Security level" value={level} onChange={(e) => setLevel(e.target.value)}><option value="">All security levels</option><option value="critical">Critical</option><option value="restricted">Restricted</option><option value="general">General</option></select>
        <select className="input" aria-label="Hospital block" value={block} onChange={(e) => setBlock(e.target.value)}><option value="">All blocks</option>{buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        <select className="input" aria-label="Sort zones" value={sort} onChange={(e) => setSort(e.target.value)}><option value="level">Sort: security level</option><option value="entries">Sort: most entries</option><option value="exceptions">Sort: most exceptions</option></select>
      </div>
      <div className="overflow-x-auto rounded-xl border border-ink-line">
        <table className="w-full min-w-[880px] text-sm">
          <thead className="table-head bg-brand-50"><tr><th>Zone</th><th>Hospital block</th><th>Security level</th><th>Who may enter</th><th className="text-right">Entries today</th><th className="text-right">Exceptions today</th><th><span className="sr-only">Details</span></th></tr></thead>
          <tbody className="divide-y divide-ink-line">
            {rows.map((z) => (
              <Fragment key={z.id}>
                <tr className="hover:bg-brand-50">
                  <td className="px-4 py-3 font-semibold">{z.name}</td>
                  <td className="px-4 py-3 text-ink-soft">{z.building}</td>
                  <td className="px-4 py-3"><Pill map={LEVEL} k={z.level} /></td>
                  <td className="px-4 py-3 text-ink-soft">{z.roles.map((r) => ROLE[r] || r).join(', ')}</td>
                  <td className="num px-4 py-3 text-right">{fmtNum(z.granted)}</td>
                  <td className={`num px-4 py-3 text-right ${z.exceptions ? 'font-semibold text-sev-critical' : 'text-ink-faint'}`}>{z.exceptions ? <span className="rounded-md bg-red-50 px-2 py-0.5">{z.exceptions}</span> : 0}</td>
                  <td className="px-4 py-3 text-right">
                    <button className="btn btn-ghost px-2.5 py-1.5" onClick={() => setOpen((o) => ({ ...o, [z.id]: !o[z.id] }))} aria-expanded={!!open[z.id]} aria-label={`${open[z.id] ? 'Hide' : 'Show'} details for ${z.name}`}>
                      <ChevronDown className={`h-4 w-4 transition ${open[z.id] ? 'rotate-180' : ''}`} />
                    </button>
                  </td>
                </tr>
                {open[z.id] && <tr><td colSpan={7} className="bg-brand-50/70 px-4 py-4"><ZoneDetail id={z.id} /></td></tr>}
              </Fragment>
            ))}
            {rows.length === 0 && <tr><td colSpan={7}><Empty>No zones match these filters.</Empty></td></tr>}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function ExceptionCard({ e }) {
  const [open, setOpen] = useState(false);
  const isDenied = e.result === 'denied' || e.result === 'forced';
  const what = e.result === 'denied' ? 'Entry refused: the card holder is not allowed in this zone.' : e.result === 'held_open' ? 'The door was held open for over 60 seconds.' : 'The door was opened without a valid card.';
  return (
    <li className={`rounded-xl border border-l-[5px] border-ink-line bg-white ${isDenied ? 'border-l-sev-critical' : 'border-l-sev-highDot'}`}>
      <div className="flex flex-wrap items-start gap-4 p-4">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${isDenied ? 'bg-red-50 text-sev-critical' : 'bg-amber-50 text-sev-high'}`} aria-hidden>{isDenied ? <Ban className="h-5 w-5" /> : <DoorOpen className="h-5 w-5" />}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><Pill map={RESULT} k={e.result} /><span className="text-[13px] text-ink-soft">{dateTime(e.at)}</span><span className="chip bg-slate-50 text-ink-soft ring-1 ring-slate-200">Logged</span></div>
          <p className="mt-1 font-semibold">{e.zone}</p>
          <p className="text-sm text-ink-soft">{e.staff ? `${e.staff}${e.designation ? `, ${e.designation}` : ''}${e.role ? ` · ${e.role}` : ''}` : 'Unknown card'}{e.reason ? ` · ${e.reason}` : ''}</p>
        </div>
        <button className="btn btn-line shrink-0" onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? 'Hide details' : 'Show details'}<ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} aria-hidden /></button>
      </div>
      {open && (
        <dl className="grid gap-3 border-t border-ink-line bg-brand-50/60 p-4 text-sm sm:grid-cols-2">
          <div><dt className="text-xs font-semibold text-ink-soft">What happened</dt><dd className="mt-0.5">{what}</dd></div>
          <div><dt className="text-xs font-semibold text-ink-soft">Where</dt><dd className="mt-0.5">{e.zone}, {e.building}</dd></div>
          <div><dt className="text-xs font-semibold text-ink-soft">Who was involved</dt><dd className="mt-0.5">{e.staff ? `${e.staff}${e.role ? ` (${e.role})` : ''}` : 'Unknown card'}</dd></div>
          <div><dt className="text-xs font-semibold text-ink-soft">Recorded reason</dt><dd className="mt-0.5">{e.reason || 'None recorded'}</dd></div>
          <div><dt className="text-xs font-semibold text-ink-soft">Policy for this zone</dt><dd className="mt-0.5">Only {e.zone_roles.map((r) => (ROLE[r] || r).toLowerCase()).join(', ')} may enter ({e.level} zone).</dd></div>
          <div><dt className="text-xs font-semibold text-ink-soft">Security response</dt><dd className="mt-0.5">No security response has been recorded for this event.</dd></div>
        </dl>
      )}
    </li>
  );
}

function Filters({ value, onChange, zones, types, withRole }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
      <label className="relative lg:col-span-2"><span className="sr-only">Search</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden /><input className="input pl-9" placeholder="Search zone or staff member" value={value.q} onChange={set('q')} /></label>
      <select className="input" aria-label="Zone" value={value.zone} onChange={set('zone')}><option value="">All zones</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select>
      <select className="input" aria-label="Event type" value={value.type} onChange={set('type')}>{types.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      {withRole && <select className="input" aria-label="Staff role" value={value.role} onChange={set('role')}>{ROLE_FILTER.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
      <input className="input" type="date" aria-label="From date" value={value.from} onChange={set('from')} />
      <input className="input" type="date" aria-label="To date" value={value.to} onChange={set('to')} />
    </div>
  );
}

function usePaged(path, filters, pageSize) {
  const [items, setItems] = useState(null);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const load = async (append = false) => {
    try {
      append ? setLoadingMore(true) : setItems(null);
      const r = await api(`${path}?${qs({ ...filters, limit: pageSize, offset: append ? items?.length || 0 : 0 })}`);
      setItems((cur) => (append ? [...(cur || []), ...r.items] : r.items));
      setMore(r.more);
      setErr('');
    } catch (e) { setErr(e.message); } finally { setLoadingMore(false); }
  };
  useEffect(() => { const t = setTimeout(() => load(false), 250); return () => clearTimeout(t); }, [JSON.stringify(filters)]); // eslint-disable-line react-hooks/exhaustive-deps
  return { items, more, err, load, loadingMore };
}

const BLANK = { q: '', zone: '', type: '', role: '', from: '', to: '' };

export default function Access() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [exF, setExF] = useState(BLANK);
  const [evF, setEvF] = useState(BLANK);
  const [fresh, setFresh] = useState(0);
  const connected = useSocketStatus();
  const evRef = useRef(null);
  const loadOverview = async () => { try { setD(await api('/access')); setErr(''); } catch (e) { setErr(e.message); } };
  useAutoRefresh(loadOverview, 30000, []);
  const ex = usePaged('/access/exceptions', exF, 10);
  const ev = usePaged('/access/events', evF, 25);
  // New door events are counted, not pushed into the table, so the page never jumps while someone reads.
  useLive('event', (e) => { if (e.type?.startsWith('door.')) setFresh((n) => n + 1); });
  const showFresh = () => { setFresh(0); ev.load(false); loadOverview(); if (exF === BLANK) ex.load(false); };

  if (err && !d) return <ErrorState message={err} onRetry={loadOverview} />;
  if (!d) return <Loading rows={4} />;
  const o = d.overview;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[30px] font-semibold leading-tight tracking-tight">Access & security</h1>
        <p className="mt-1.5 text-[15px] text-ink-soft">Who may enter each area comes from their role. Every door event is recorded and watched by the AI. Permissions cannot be changed from this page.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 min-[600px]:grid-cols-2 min-[900px]:grid-cols-3 2xl:grid-cols-6">
        <KpiCard icon={Building2} label="Monitored zones" value={o.zones} />
        <KpiCard icon={ShieldAlert} tint="bg-red-100 text-red-700" label="Critical zones" value={o.critical} />
        <KpiCard icon={Lock} tint="bg-amber-100 text-amber-800" label="Restricted zones" value={o.restricted} />
        <KpiCard icon={LogIn} tint="bg-green-100 text-green-700" label="Entries today" value={fmtNum(o.entries_today)} />
        <KpiCard icon={DoorOpen} tint="bg-orange-100 text-orange-700" label="Exceptions today" value={o.exceptions_today} tone={o.exceptions_today ? 'text-sev-critical' : ''} />
        <KpiCard icon={Ban} tint="bg-rose-100 text-rose-700" label="Denied attempts today" value={o.denied_today} />
      </div>

      <Zones zones={d.zones} buildings={d.buildings} />

      <Section title="Security exceptions" icon={ShieldCheck} action={JSON.stringify(exF) !== JSON.stringify(BLANK) && <button className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700" onClick={() => setExF(BLANK)}><X className="h-4 w-4" aria-hidden />Clear filters</button>}>
        <Filters value={exF} onChange={setExF} zones={d.zones} withRole types={[['', 'All exception types'], ['denied', 'Denied entry'], ['held_open', 'Door held open'], ['forced', 'Door forced']]} />
        {ex.err ? <ErrorState message={ex.err} onRetry={() => ex.load(false)} /> : !ex.items ? <Loading rows={3} /> : ex.items.length === 0 ? <Empty>No exceptions match these filters.</Empty> : (
          <>
            <ul className="space-y-3">{ex.items.map((e) => <ExceptionCard key={e.id} e={e} />)}</ul>
            {ex.more && <button className="btn btn-line mt-4" onClick={() => ex.load(true)} disabled={ex.loadingMore}>{ex.loadingMore ? 'Loading…' : 'Load more'}</button>}
          </>
        )}
      </Section>

      <Section title="Live door events" icon={Radio} action={
        <span className={`inline-flex items-center gap-1.5 text-sm font-medium ${connected ? 'text-sev-ok' : 'text-sev-high'}`}><span className={`h-2 w-2 rounded-full ${connected ? 'animate-pulse bg-sev-ok' : 'bg-sev-highDot'}`} aria-hidden />{connected ? 'Live' : 'Reconnecting…'}</span>
      }>
        <Filters value={evF} onChange={setEvF} zones={d.zones} types={[['', 'All event types'], ['granted', 'Granted'], ['denied', 'Denied'], ['held_open', 'Held open'], ['forced', 'Forced open']]} />
        {fresh > 0 && <button onClick={showFresh} className="mb-3 w-full rounded-lg bg-brand-100 py-2 text-sm font-semibold text-brand-700">{fresh} new door {fresh === 1 ? 'event' : 'events'} · show</button>}
        {ev.err ? <ErrorState message={ev.err} onRetry={() => ev.load(false)} /> : !ev.items ? <Loading rows={3} /> : ev.items.length === 0 ? <Empty>No door events match these filters.</Empty> : (
          <>
            <div ref={evRef} className="overflow-x-auto rounded-xl border border-ink-line">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="table-head bg-brand-50"><tr><th>Time</th><th>Event</th><th>Zone</th><th>Staff member</th><th>Role</th><th>Access</th></tr></thead>
                <tbody className="divide-y divide-ink-line">
                  {ev.items.map((e) => (
                    <tr key={e.id} className="hover:bg-brand-50">
                      <td className="num whitespace-nowrap px-4 py-2.5 text-ink-soft">{dateTime(e.at)}</td>
                      <td className="px-4 py-2.5">{e.result === 'granted' ? 'Card entry' : e.result === 'denied' ? 'Entry attempt' : 'Door warning'}</td>
                      <td className="px-4 py-2.5 font-medium">{e.zone}</td>
                      <td className="px-4 py-2.5">{e.staff || 'Unknown card'}</td>
                      <td className="px-4 py-2.5 text-ink-soft">{e.role || '—'}</td>
                      <td className="px-4 py-2.5"><Pill map={RESULT} k={e.result} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {ev.more && <button className="btn btn-line mt-4" onClick={() => ev.load(true)} disabled={ev.loadingMore}>{ev.loadingMore ? 'Loading…' : 'Load more'}</button>}
          </>
        )}
      </Section>
    </div>
  );
}
