import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell, Settings, HeartPulse, BedDouble, CalendarCheck, FlaskConical, IndianRupee, Wrench, ShieldAlert, KeyRound, TrendingUp, Server,
  CheckCheck, Loader2, X,
} from 'lucide-react';
import { api } from '../api.js';
import { useLive, useSocketStatus, alertsChanged } from './live.js';
import { useToast } from './Toast.jsx';
import { ErrorState } from './Bits.jsx';
import { ago, dateTime, SEV } from '../util.js';

export const NOTIF_CATEGORY = {
  clinical_alert: ['Patient alerts', HeartPulse, 'bg-red-50 text-sev-critical'],
  adt: ['Admissions and discharges', BedDouble, 'bg-brand-100 text-brand-700'],
  appointment: ['Appointments', CalendarCheck, 'bg-brand-100 text-brand-700'],
  lab: ['Lab results', FlaskConical, 'bg-violet-50 text-violet-700'],
  billing: ['Billing and payments', IndianRupee, 'bg-emerald-50 text-emerald-700'],
  operations: ['Operations', Wrench, 'bg-amber-50 text-amber-800'],
  security: ['Security', ShieldAlert, 'bg-rose-50 text-rose-700'],
  login: ['Sign-in security', KeyRound, 'bg-rose-50 text-rose-700'],
  business: ['Business performance', TrendingUp, 'bg-sky-50 text-sky-700'],
  system: ['System', Server, 'bg-slate-100 text-slate-700'],
};
export const PRIORITY_LABEL = { critical: 'Critical', high: 'High', medium: 'Medium', info: 'Informational' };

// ---------- Shared unread state: one source for the bell, the centre and every tab ----------
const Ctx = createContext(null);
export const useNotifications = () => useContext(Ctx);

export function NotificationsProvider({ children }) {
  const toast = useToast();
  const connected = useSocketStatus();
  const [counts, setCounts] = useState({ unread: null, critical: 0 });
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => api('/notifications/count').then((c) => setCounts({ unread: c.unread, critical: c.critical })).catch(() => {}), []);

  useEffect(() => { refresh(); }, [refresh]);
  // Live first; polling keeps the count right if the live connection drops (slower when live is up).
  useEffect(() => {
    const t = setInterval(refresh, connected ? 60000 : 15000);
    if (connected) refresh();
    return () => clearInterval(t);
  }, [connected, refresh]);
  useLive('notifications', (m) => {
    if (typeof m.unread === 'number') setCounts({ unread: m.unread, critical: m.critical || 0 });
    setVersion((v) => v + 1);
    if (m.latest?.priority === 'critical') toast(`New critical notification: ${m.latest.title}`, 'error');
  });
  const apply = useCallback((c) => { if (typeof c?.unread === 'number') setCounts({ unread: c.unread, critical: c.critical || 0 }); }, []);
  return <Ctx.Provider value={{ ...counts, version, refresh, apply, bump: () => setVersion((v) => v + 1) }}>{children}</Ctx.Provider>;
}

// ---------- One notification ----------
function AlertState({ n }) {
  if (!n.alert_id || !n.alert_status) return null;
  const map = {
    open: ['Needs action', 'bg-red-50 text-sev-critical ring-1 ring-red-200'],
    acknowledged: [`Being handled${n.alert_ack_by ? ` by ${n.alert_ack_by}` : ''}`, 'bg-amber-50 text-sev-high ring-1 ring-amber-200'],
    resolved: ['Resolved', 'bg-green-50 text-sev-ok ring-1 ring-green-200'],
    dismissed: ['Closed as not useful', 'bg-slate-50 text-ink-soft ring-1 ring-slate-200'],
  };
  const [l, c] = map[n.alert_status] || [];
  return l ? <span className={`chip ${c}`}>{l}</span> : null;
}

export function NotificationItem({ n, onOpen, onAck, acking, compact, selectable, selected, onSelect }) {
  const [label, Icon, tint] = NOTIF_CATEGORY[n.category] || ['Notification', Bell, 'bg-slate-100 text-slate-700'];
  const unread = !n.read_at;
  const sev = SEV[n.priority] || SEV.info;
  return (
    <li className={`group relative flex gap-3 ${compact ? 'px-4 py-3' : 'px-4 py-4 sm:px-5'} ${unread ? 'bg-brand-50/70' : 'bg-white'} hover:bg-brand-50`}>
      {selectable && (
        <input type="checkbox" className="relative z-10 mt-2.5 h-4 w-4 shrink-0 rounded border-ink-line accent-brand-600" checked={selected} onChange={onSelect}
          aria-label={`Select: ${n.title}`} />
      )}
      <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full ${tint}`} aria-hidden><Icon className="h-[18px] w-[18px]" /></span>
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => onOpen(n)} className="block w-full text-left focus:outline-none" aria-label={`${unread ? 'Unread. ' : ''}${PRIORITY_LABEL[n.priority]} priority. ${n.title}`}>
          <span className="absolute inset-0" aria-hidden />
          <span className={`block text-[14px] leading-snug ${unread ? 'font-semibold text-ink' : 'font-medium text-ink-soft'}`}>{n.title}</span>
          {n.body && <span className={`mt-0.5 block text-[13px] leading-snug text-ink-soft ${compact ? 'line-clamp-2' : ''}`}>{n.body}</span>}
        </button>
        <div className="relative mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-soft">
          <span className={`chip ${sev.pill}`}>{PRIORITY_LABEL[n.priority]}</span>
          <AlertState n={n} />
          {!compact && <span className="chip bg-slate-50 text-ink-soft ring-1 ring-slate-200">{label}</span>}
          <time dateTime={n.updated_at} title={dateTime(n.updated_at)}>{ago(n.updated_at)}</time>
          {n.group_count > 1 && <span>· {n.group_count} updates</span>}
          {n.archived_at && <span>· Archived</span>}
          {n.can_act && onAck && (
            <button type="button" onClick={(e) => { e.stopPropagation(); onAck(n); }} disabled={acking}
              className="relative z-10 ml-auto inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
              {acking && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}I'm on it
            </button>
          )}
        </div>
      </div>
      {unread && <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-brand-600" aria-hidden title="Unread" />}
    </li>
  );
}

// Shared actions: open (mark read + go), acknowledge an alert. Both optimistic with rollback.
export function useNotificationActions(setItems) {
  const nav = useNavigate();
  const toast = useToast();
  const n = useNotifications();
  const [acking, setAcking] = useState(null);

  const patch = (id, change) => setItems((list) => list.map((x) => (x.id === id ? { ...x, ...change } : x)));

  const open = async (item, after) => {
    if (!item.read_at) {
      patch(item.id, { read_at: new Date().toISOString() });
      try { n.apply(await api('/notifications/read', { method: 'POST', body: { ids: [item.id] } })); }
      catch (e) { patch(item.id, { read_at: null }); toast(`Could not mark it as read: ${e.message}`, 'error'); return; }
    }
    if (item.link) { after?.(); nav(item.link, { state: { from: 'notifications' } }); }
    else if (item.link_module) toast('Your role cannot open the record behind this notification.', 'error');
  };

  const ack = async (item) => {
    setAcking(item.id);
    const before = { alert_status: item.alert_status, can_act: item.can_act, read_at: item.read_at };
    patch(item.id, { alert_status: 'acknowledged', can_act: false, read_at: item.read_at || new Date().toISOString() });
    try {
      await api(`/alerts/${item.alert_id}/acknowledge`, { method: 'POST', body: { via: 'notification' } });
      if (!item.read_at) n.apply(await api('/notifications/read', { method: 'POST', body: { ids: [item.id] } }));
      toast('Marked as being handled. The alert stays open until it is resolved.');
      alertsChanged();
    } catch (e) {
      patch(item.id, before);
      toast(`That did not save: ${e.message}`, 'error');
    } finally { setAcking(null); }
  };
  return { open, ack, acking };
}

// ---------- Bell and dropdown ----------
export function NotificationBell() {
  const n = useNotifications();
  const toast = useToast();
  const nav = useNavigate();
  const [openMenu, setOpenMenu] = useState(false);
  const [tab, setTab] = useState('all');
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  const wrapRef = useRef(null);
  const btnRef = useRef(null);
  const reqRef = useRef(0);
  const actions = useNotificationActions(setItems);

  const load = useCallback(async (view = tab) => {
    const id = ++reqRef.current;
    setErr('');
    try {
      const r = await api(`/notifications?view=${view === 'unread' ? 'unread' : 'inbox'}&pageSize=20`);
      if (id === reqRef.current) { setItems(r.items); n.apply(r); }
    } catch (e) { if (id === reqRef.current) setErr(e.message); }
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (openMenu) load(); }, [openMenu, n.version, load]);

  useEffect(() => {
    if (!openMenu) return undefined;
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpenMenu(false); };
    const onKey = (e) => { if (e.key === 'Escape') { setOpenMenu(false); btnRef.current?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [openMenu]);

  const markAll = async () => {
    const before = items;
    const prev = { unread: n.unread, critical: n.critical };
    setItems((l) => l?.map((x) => ({ ...x, read_at: x.read_at || new Date().toISOString() })));
    n.apply({ unread: 0, critical: 0 });
    try { n.apply(await api('/notifications/read', { method: 'POST', body: { all: true } })); if (tab === 'unread') setItems([]); }
    catch (e) { setItems(before); n.apply(prev); toast(`Could not mark all as read: ${e.message}`, 'error'); }
  };

  const badge = n.unread > 99 ? '99+' : n.unread;
  const close = () => setOpenMenu(false);

  return (
    <div className="relative" ref={wrapRef}>
      <button ref={btnRef} type="button" onClick={() => setOpenMenu((v) => !v)} className="relative rounded-xl p-2.5 text-ink hover:bg-brand-50"
        aria-haspopup="dialog" aria-expanded={openMenu} aria-label={`Notifications${n.unread ? `, ${n.unread} unread` : ''}`}>
        <Bell className="h-5 w-5" aria-hidden />
        {n.unread > 0 && (
          <span className={`num absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-semibold text-white ${n.critical ? 'bg-sev-critical' : 'bg-red-500'}`} aria-hidden>{badge}</span>
        )}
      </button>
      {openMenu && (
        <div role="dialog" aria-label="Notifications"
          className="fixed inset-x-2 top-[68px] z-[60] flex max-h-[calc(100vh-84px)] flex-col overflow-hidden rounded-2xl border border-ink-line bg-white shadow-pop sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[420px] sm:max-h-[min(640px,calc(100vh-96px))]">
          <div className="flex items-center justify-between gap-2 border-b border-ink-line px-4 py-3">
            <h2 className="flex items-center gap-2 whitespace-nowrap font-display text-base font-semibold">Notifications{n.unread ? <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs text-brand-700">{n.unread} unread</span> : null}</h2>
            <div className="flex items-center gap-1">
              <button type="button" onClick={markAll} disabled={!n.unread} title="Mark all as read" className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:text-ink-faint disabled:hover:bg-transparent">
                <CheckCheck className="h-4 w-4" aria-hidden /><span className="sr-only sm:not-sr-only">Mark all as read</span>
              </button>
              <button type="button" onClick={() => { close(); nav('/notifications?settings=1'); }} className="rounded-lg p-1.5 text-ink-soft hover:bg-brand-50" aria-label="Notification settings"><Settings className="h-4 w-4" /></button>
              <button type="button" onClick={close} className="rounded-lg p-1.5 text-ink-soft hover:bg-brand-50 sm:hidden" aria-label="Close notifications"><X className="h-4 w-4" /></button>
            </div>
          </div>
          <div className="flex gap-1 px-4 pt-2" role="tablist" aria-label="Show">
            {[['all', 'All'], ['unread', 'Unread']].map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setItems(null); load(k); }}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === k ? 'bg-brand-900 text-white' : 'text-ink-soft hover:bg-brand-50'}`}>{l}</button>
            ))}
          </div>
          <div className="mt-2 min-h-0 flex-1 overflow-y-auto border-t border-ink-line">
            {err ? <div className="p-4"><ErrorState message={`Could not load notifications. ${err}`} onRetry={() => load()} /></div>
              : !items ? <div className="space-y-2 p-4" aria-busy="true"><div className="skeleton h-14" /><div className="skeleton h-14" /><div className="skeleton h-14" /></div>
              : items.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <Bell className="mx-auto h-8 w-8 text-ink-faint" aria-hidden />
                  <p className="mt-2 font-semibold">{tab === 'unread' ? 'You are all caught up' : 'No notifications yet'}</p>
                  <p className="mt-1 text-sm text-ink-soft">New alerts and updates for your role will appear here as they happen.</p>
                </div>
              ) : (
                <ul className="divide-y divide-ink-line">
                  {items.map((x) => <NotificationItem key={x.id} n={x} compact onOpen={(it) => actions.open(it, close)} onAck={actions.ack} acking={actions.acking === x.id} />)}
                </ul>
              )}
          </div>
          <div className="border-t border-ink-line p-2">
            <button type="button" onClick={() => { close(); nav('/notifications'); }} className="w-full rounded-lg py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50">View all notifications</button>
          </div>
        </div>
      )}
    </div>
  );
}
