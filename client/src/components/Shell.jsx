import { NavLink, useNavigate } from 'react-router-dom';
import { useEffect, useState, useCallback } from 'react';
import { Home, LayoutDashboard, Mic, BellRing, Users, ShieldCheck, ScrollText, UserCog, LogOut, Bell, Menu, X, RotateCcw, ChevronDown } from 'lucide-react';
import { useAuth, MODULES } from '../auth.jsx';
import { api } from '../api.js';
import Pulse from './Pulse.jsx';
import { useTour } from './Tour.jsx';
import { useLive, useAlertsChanged } from './live.js';
import { useToast } from './Toast.jsx';
import { initials } from '../util.js';

export const ICONS = { home: Home, command: LayoutDashboard, briefing: Mic, alerts: BellRing, patients: Users, access: ShieldCheck, audit: ScrollText, users: UserCog };

function NavItems({ mods, onNavigate }) {
  return mods.map((m) => {
    const Icon = ICONS[m.key];
    return (
      <NavLink key={m.key} to={m.path} onClick={onNavigate}
        className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] font-medium transition ${isActive ? 'bg-brand-600/30 text-white ring-1 ring-brand-300/30' : 'text-brand-100/80 hover:bg-white/10 hover:text-white'}`}>
        <Icon className="h-[18px] w-[18px]" aria-hidden />{m.label}
      </NavLink>
    );
  });
}

function Sidebar({ me, mods, onNavigate, onSignOut }) {
  return (
    <div className="flex h-full flex-col bg-brand-900 text-brand-100">
      <div className="flex items-center gap-3 px-5 pb-6 pt-5">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600">
          <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden><path d="M3 13h4l2-5 3 9 2-6 2 2h5" stroke="#7DD3FC" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
        <div className="min-w-0">
          <div className="font-display text-lg font-semibold leading-tight text-white">Basil</div>
          <div className="truncate text-xs text-brand-200">{me.hospital.name}</div>
        </div>
      </div>
      <nav className="flex-1 space-y-1 px-3" aria-label="Main">
        <NavItems mods={mods} onNavigate={onNavigate} />
      </nav>
      <div className="px-3 pb-3">
        <button onClick={onSignOut} className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] font-medium text-brand-100/80 hover:bg-white/10 hover:text-white">
          <LogOut className="h-[18px] w-[18px]" aria-hidden />Sign out
        </button>
      </div>
      <div className="border-t border-white/10 px-5 py-4 text-xs leading-relaxed text-brand-200">
        Demo hospital with synthetic data. No real patient appears anywhere in this system.
        <div className="mt-2 text-brand-200/70">Team PGSN · PGSN Soft Tech Private Limited · Hyderabad</div>
      </div>
    </div>
  );
}

export default function Shell({ children }) {
  const { me, logout } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const tour = useTour();
  const [menu, setMenu] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [summary, setSummary] = useState(null);
  const mods = MODULES.filter((m) => me.user.modules.includes(m.key));
  const hasAlerts = me.user.modules.includes('alerts');

  const loadSummary = useCallback(() => {
    if (hasAlerts) api('/alerts/summary').then(setSummary).catch(() => {});
  }, [hasAlerts]);
  useEffect(() => { loadSummary(); }, [loadSummary]);
  useAlertsChanged(loadSummary);
  useLive('system', (s) => setResetting(!!s.resetting));

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { setDrawer(false); setMenu(false); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const signOut = () => { logout(); nav('/login'); };
  const reset = async () => {
    if (!window.confirm('Reset the demo hospital to a fresh state? All demo activity since the last reset will be replaced.')) return;
    setMenu(false);
    setResetting(true);
    try { await api('/admin/reset-demo', { method: 'POST' }); window.location.reload(); } catch (e) { toast(e.message, 'error'); setResetting(false); }
  };

  return (
    <div className="flex h-full">
      <aside className="hidden w-[248px] shrink-0 md:block"><Sidebar me={me} mods={mods} onSignOut={signOut} /></aside>

      {drawer && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-brand-950/50" aria-label="Close menu" onClick={() => setDrawer(false)} />
          <div className="relative h-full w-[272px] shadow-pop">
            <Sidebar me={me} mods={mods} onNavigate={() => setDrawer(false)} onSignOut={signOut} />
            <button className="absolute right-3 top-5 rounded-lg p-1.5 text-white hover:bg-white/10" aria-label="Close menu" onClick={() => setDrawer(false)}><X className="h-5 w-5" /></button>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-ink-line bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button className="rounded-lg p-2 text-ink hover:bg-brand-50 md:hidden" aria-label="Open menu" onClick={() => setDrawer(true)}><Menu className="h-5 w-5" /></button>
            <Pulse />
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            {hasAlerts && (
              <button onClick={() => nav('/alerts')} className="relative rounded-xl p-2.5 text-ink hover:bg-brand-50"
                aria-label={`${summary?.critical ?? 0} critical alerts open. Open AI alerts`}>
                <Bell className="h-5 w-5" aria-hidden />
                {summary?.critical > 0 && (
                  <span className="num absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-sev-critical px-1 text-[11px] font-semibold text-white">{summary.critical}</span>
                )}
              </button>
            )}
            <div className="relative">
              <button onClick={() => setMenu((v) => !v)} className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-brand-50" aria-haspopup="menu" aria-expanded={menu}>
                <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-600 text-sm font-semibold text-white">{initials(me.user.name)}</span>
                <span className="hidden text-left leading-tight sm:block">
                  <span className="block text-sm font-semibold text-ink">{me.user.name}</span>
                  <span className="block text-xs text-ink-soft">{me.user.title}</span>
                </span>
                <ChevronDown className="hidden h-4 w-4 text-ink-faint sm:block" aria-hidden />
              </button>
              {menu && (
                <div className="absolute right-0 z-40 mt-2 w-60 rounded-xl border border-ink-line bg-white p-1.5 shadow-pop" role="menu">
                  {['admin', 'ceo'].includes(me.user.role) && (
                    <button role="menuitem" onClick={reset} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-brand-50"><RotateCcw className="h-4 w-4" aria-hidden />Reset demo hospital</button>
                  )}
                  <button role="menuitem" onClick={signOut} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-brand-50"><LogOut className="h-4 w-4" aria-hidden />Sign out</button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className={`min-h-0 flex-1 overflow-y-auto ${tour?.active ? 'pb-44' : ''}`} id="main">
          {resetting
            ? <div className="grid h-full place-items-center text-ink-soft">Resetting the demo hospital…</div>
            : <div className="mx-auto w-full max-w-[1480px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</div>}
        </main>
      </div>
    </div>
  );
}
