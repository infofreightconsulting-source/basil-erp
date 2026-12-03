import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, X, Settings, CheckCheck, Mail, Archive, ArchiveRestore, ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import { PageHead, Loading, ErrorState, Empty } from '../components/Bits.jsx';
import { NotificationItem, NOTIF_CATEGORY, PRIORITY_LABEL, useNotifications, useNotificationActions } from '../components/Notifications.jsx';

const VIEWS = [['inbox', 'All'], ['unread', 'Unread'], ['read', 'Read'], ['archived', 'Archived']];
const BLANK = { q: '', category: '', priority: '', from: '', to: '' };
const PAGE_SIZE = 25;

function Preferences({ onClose }) {
  const toast = useToast();
  const [p, setP] = useState(null);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const load = () => { setErr(''); api('/notifications/prefs').then(setP).catch((e) => setErr(e.message)); };
  useEffect(load, []);
  const save = async () => {
    setSaving(true);
    try { setP(await api('/notifications/prefs', { method: 'PUT', body: { muted: p.muted, group_similar: p.group_similar } })); toast('Notification settings saved.'); }
    catch (e) { toast(`Settings not saved: ${e.message}`, 'error'); }
    finally { setSaving(false); }
  };
  const toggle = (c) => setP((x) => ({ ...x, muted: x.muted.includes(c) ? x.muted.filter((m) => m !== c) : [...x.muted, c] }));
  return (
    <section className="card card-pad" aria-labelledby="prefs-h">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="prefs-h" className="h-section flex items-center gap-2"><Settings className="h-5 w-5 text-brand-600" aria-hidden />Notification settings</h2>
          <p className="mt-1 text-sm text-ink-soft">Choose which updates reach your bell. Critical notifications always arrive, and patient and security alerts cannot be switched off.</p>
        </div>
        <button className="rounded-lg p-1.5 text-ink-soft hover:bg-brand-50" onClick={onClose} aria-label="Close settings"><X className="h-4 w-4" /></button>
      </div>
      {err ? <div className="mt-4"><ErrorState message={err} onRetry={load} /></div> : !p ? <div className="mt-4"><Loading rows={2} /></div> : (
        <>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {Object.entries(p.categories).map(([k, label]) => {
              const locked = p.unmutable.includes(k);
              const on = locked || !p.muted.includes(k);
              const Icon = NOTIF_CATEGORY[k]?.[1];
              return (
                <li key={k}>
                  <label className={`flex items-center gap-3 rounded-xl border border-ink-line px-3.5 py-2.5 ${locked ? 'bg-slate-50' : 'cursor-pointer hover:border-brand-600'}`}>
                    {Icon && <Icon className="h-4 w-4 text-ink-soft" aria-hidden />}
                    <span className="flex-1 text-sm font-medium">{label}{locked && <span className="block text-xs font-normal text-ink-soft">Always on</span>}</span>
                    {locked ? <Lock className="h-4 w-4 text-ink-faint" aria-hidden /> : null}
                    <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={on} disabled={locked} onChange={() => toggle(k)} aria-label={`${label} notifications`} />
                  </label>
                </li>
              );
            })}
          </ul>
          <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-ink-line px-3.5 py-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={p.group_similar} onChange={(e) => setP({ ...p, group_similar: e.target.checked })} />
            <span className="text-sm"><span className="font-medium">Group similar updates</span><span className="block text-ink-soft">Routine updates of the same kind (admissions, check-ins, lab results for one patient) are combined into one line per hour. Alerts are never grouped.</span></span>
          </label>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</button>
            {p.updated_at && <span className="text-xs text-ink-soft">Last changed {new Date(p.updated_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}</span>}
          </div>
        </>
      )}
    </section>
  );
}

export default function Notifications() {
  const toast = useToast();
  const notif = useNotifications();
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState('inbox');
  const [f, setF] = useState(BLANK);
  const [qInput, setQInput] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [items, setItems] = useState([]);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const reqRef = useRef(0);
  const actions = useNotificationActions(setItems);
  const showPrefs = params.get('settings') === '1';

  const load = async (v = view, ff = f, pg = page) => {
    const id = ++reqRef.current;
    const qs = new URLSearchParams({ view: v, page: pg, pageSize: PAGE_SIZE });
    for (const [k, val] of Object.entries(ff)) if (val) qs.set(k, val);
    try {
      const r = await api(`/notifications?${qs}`);
      if (id !== reqRef.current) return;
      setData(r); setItems(r.items); setErr(''); notif.apply(r);
      setSel((s) => new Set([...s].filter((x) => r.items.some((i) => i.id === x))));
    } catch (e) { if (id === reqRef.current) setErr(e.message); }
  };
  useEffect(() => { load(); }, [notif.version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(() => setFilter({ q: qInput }), 300); return () => clearTimeout(t); }, [qInput]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (v, ff, pg) => { setData(null); setSel(new Set()); load(v, ff, pg); };
  const setFilter = (patch) => { const nf = { ...f, ...patch }; if (JSON.stringify(nf) === JSON.stringify(f)) return; setF(nf); setPage(1); go(view, nf, 1); };
  const switchView = (v) => { setView(v); setPage(1); go(v, f, 1); };
  const toPage = (p) => { setPage(p); go(view, f, p); };
  const clear = () => { setQInput(''); setF(BLANK); setPage(1); go(view, BLANK, 1); };
  const filtered = Object.values(f).some(Boolean);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const allOnPage = items.length > 0 && items.every((i) => sel.has(i.id));

  // Bulk actions: read/unread are optimistic and roll back on error; archive waits for the server's answer.
  const bulk = async (kind) => {
    const ids = [...sel];
    if (!ids.length) return;
    setBusy(true);
    const before = items;
    const now = new Date().toISOString();
    if (kind === 'read') setItems((l) => l.map((x) => (sel.has(x.id) ? { ...x, read_at: x.read_at || now } : x)));
    if (kind === 'unread') setItems((l) => l.map((x) => (sel.has(x.id) ? { ...x, read_at: null } : x)));
    try {
      const r = await api(`/notifications/${kind}`, { method: 'POST', body: { ids } });
      notif.apply(r);
      if (kind === 'archive') toast(r.kept ? `${r.changed} archived. ${r.kept} kept because the alert behind them is still open.` : `${r.changed} archived.`);
      else if (kind === 'unarchive') toast(`${r.changed} restored to your inbox.`);
      setSel(new Set());
      if (kind === 'archive' || kind === 'unarchive' || view !== 'inbox') load();
    } catch (e) {
      setItems(before);
      toast(`That did not save: ${e.message}`, 'error');
    } finally { setBusy(false); }
  };
  const markAll = async () => {
    setBusy(true);
    const before = items;
    setItems((l) => l.map((x) => ({ ...x, read_at: x.read_at || new Date().toISOString() })));
    try { notif.apply(await api('/notifications/read', { method: 'POST', body: { all: true } })); toast('All notifications marked as read.'); if (view === 'unread') load(); }
    catch (e) { setItems(before); toast(`Could not mark all as read: ${e.message}`, 'error'); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-6">
      <PageHead title="Notifications" sub="Everything sent to you: alerts for your patients and areas, updates for your role, and system messages. Reading a notification does not acknowledge or resolve the alert behind it.">
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-line" onClick={markAll} disabled={busy || !notif.unread}><CheckCheck className="h-4 w-4" aria-hidden />Mark all as read</button>
          <button className="btn btn-line" onClick={() => setParams(showPrefs ? {} : { settings: '1' })} aria-expanded={showPrefs}><Settings className="h-4 w-4" aria-hidden />Settings</button>
        </div>
      </PageHead>

      {showPrefs && <Preferences onClose={() => setParams({})} />}

      <div className="card p-4 sm:p-5">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Show">
          {VIEWS.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={view === k} onClick={() => switchView(k)}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold ${view === k ? 'bg-brand-900 text-white' : 'text-ink-soft hover:bg-brand-50'}`}>
              {l}{k === 'unread' && notif.unread > 0 && <span className={`num rounded-full px-2 py-0.5 text-xs ${view === k ? 'bg-white/20' : 'bg-brand-100 text-brand-700'}`}>{notif.unread}</span>}
            </button>
          ))}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="relative col-span-full">
            <span className="sr-only">Search notifications</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
            <input className="input pl-9" placeholder="Search notification text" value={qInput} onChange={(e) => setQInput(e.target.value)} />
          </label>
          <select className="input" aria-label="Category" value={f.category} onChange={(e) => setFilter({ category: e.target.value })}>
            <option value="">All categories</option>{Object.entries(NOTIF_CATEGORY).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <select className="input" aria-label="Priority" value={f.priority} onChange={(e) => setFilter({ priority: e.target.value })}>
            <option value="">All priorities</option>{Object.entries(PRIORITY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <input className="input" type="date" aria-label="From date" value={f.from} onChange={(e) => setFilter({ from: e.target.value })} />
          <input className="input" type="date" aria-label="To date" value={f.to} onChange={(e) => setFilter({ to: e.target.value })} />
        </div>
        {filtered && <button className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700" onClick={clear}><X className="h-4 w-4" aria-hidden />Clear filters</button>}
      </div>

      <section className="card overflow-hidden" aria-label="Notification list">
        <div className="flex flex-wrap items-center gap-3 border-b border-ink-line bg-brand-50 px-4 py-3 sm:px-5">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={allOnPage} disabled={!items.length}
              onChange={() => setSel(allOnPage ? new Set() : new Set(items.map((i) => i.id)))} />
            {sel.size ? `${sel.size} selected` : 'Select all on this page'}
          </label>
          {sel.size > 0 && (
            <div className="flex flex-wrap gap-2">
              {view !== 'archived' && <button className="btn btn-line px-3 py-1.5 text-sm" disabled={busy} onClick={() => bulk('read')}><CheckCheck className="h-4 w-4" aria-hidden />Mark as read</button>}
              {view !== 'archived' && <button className="btn btn-line px-3 py-1.5 text-sm" disabled={busy} onClick={() => bulk('unread')}><Mail className="h-4 w-4" aria-hidden />Mark as unread</button>}
              {view !== 'archived'
                ? <button className="btn btn-line px-3 py-1.5 text-sm" disabled={busy} onClick={() => bulk('archive')}><Archive className="h-4 w-4" aria-hidden />Archive</button>
                : <button className="btn btn-line px-3 py-1.5 text-sm" disabled={busy} onClick={() => bulk('unarchive')}><ArchiveRestore className="h-4 w-4" aria-hidden />Restore</button>}
            </div>
          )}
          {data && <span className="ml-auto text-sm text-ink-soft">{data.total.toLocaleString('en-IN')} {data.total === 1 ? 'notification' : 'notifications'}</span>}
        </div>
        {err && !data ? <div className="p-5"><ErrorState message={`Could not load notifications. ${err}`} onRetry={() => load()} /></div>
          : !data ? <div className="p-5"><Loading rows={5} /></div>
          : items.length === 0 ? <Empty>{filtered ? 'No notifications match these filters.' : view === 'unread' ? 'You are all caught up.' : view === 'archived' ? 'Nothing archived.' : 'No notifications yet. Alerts and updates for your role will appear here.'}</Empty>
          : (
            <ul className="divide-y divide-ink-line">
              {items.map((x) => (
                <NotificationItem key={x.id} n={x} selectable selected={sel.has(x.id)}
                  onSelect={() => setSel((s) => { const nx = new Set(s); if (nx.has(x.id)) nx.delete(x.id); else nx.add(x.id); return nx; })}
                  onOpen={(it) => actions.open(it)} onAck={actions.ack} acking={actions.acking === x.id} />
              ))}
            </ul>
          )}
        {data && data.total > PAGE_SIZE && (
          <div className="flex items-center justify-between gap-3 border-t border-ink-line px-4 py-3 sm:px-5">
            <button className="btn btn-line px-3 py-1.5 text-sm" disabled={page <= 1} onClick={() => toPage(page - 1)}><ChevronLeft className="h-4 w-4" aria-hidden />Previous</button>
            <span className="text-sm text-ink-soft">Page {page} of {pages}</span>
            <button className="btn btn-line px-3 py-1.5 text-sm" disabled={page >= pages} onClick={() => toPage(page + 1)}>Next<ChevronRight className="h-4 w-4" aria-hidden /></button>
          </div>
        )}
      </section>
    </div>
  );
}
