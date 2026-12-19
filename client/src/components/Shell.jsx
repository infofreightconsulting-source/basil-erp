import { NavLink, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { Home, LayoutDashboard, Mic, BellRing, Users, ShieldCheck, ScrollText, UserCog, ClipboardList, Pill, Route, Stethoscope, ScanLine, Package, Contact, Landmark, BadgePlus, IndianRupee, BadgePercent, BedDouble, FlaskConical, Scissors, Siren, LogOut, Menu, X, RotateCcw, ChevronDown } from 'lucide-react';
import { useAuth, MODULES } from '../auth.jsx';
import { api } from '../api.js';
import Pulse from './Pulse.jsx';
import { useTour } from './Tour.jsx';
import { useLive } from './live.js';
import { useToast } from './Toast.jsx';
import { NotificationBell } from './Notifications.jsx';
import AskBasil from './AskBasil.jsx';
import { Info } from './Bits.jsx';
import { initials } from '../util.js';

export const ICONS = { home: Home, command: LayoutDashboard, briefing: Mic, alerts: BellRing, patients: Users, desk: ClipboardList, pharmacy: Pill, journey: Route, clinic: Stethoscope, radiology: ScanLine, stores: Package, hr: Contact, accounts: Landmark, doctors: BadgePlus, finance: IndianRupee, pay: BadgePercent, housekeeping: BedDouble, lab: FlaskConical, theatre: Scissors, guard: Siren, access: ShieldCheck, audit: ScrollText, users: UserCog };

function NavItems({ mods, onNavigate }) {
  return mods.map((m) => {
    const Icon = ICONS[m.key];
    return (
      <NavLink key={m.key} to={m.path} onClick={onNavigate}
        className={({ isActive }) => `group flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13.5px] ${isActive ? 'bg-white font-medium text-ink shadow-sel' : 'text-ink hover:bg-black/[0.04]'}`}>
        {({ isActive }) => (<><Icon className={`h-4 w-4 ${isActive ? 'text-brand-600' : 'text-ink-soft'}`} strokeWidth={1.8} aria-hidden />{m.label}</>)}
      </NavLink>
    );
  });
}

function Sidebar({ me, mods, onNavigate, onSignOut }) {
  return (
    <div className="flex h-full flex-col border-r border-ink-line bg-surface-side">
      <div className="flex items-center gap-2.5 px-4 pb-4 pt-4">
        <span className="grid h-7 w-7 place-items-center rounded-[7px] bg-brand-600" aria-hidden>
          <svg viewBox="0 0 24 24" className="h-4 w-4"><path d="M3 13h4l2-5 3 9 2-6 2 2h5" stroke="white" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
        <div className="min-w-0 leading-tight">
          <div className="text-[14px] font-semibold text-ink">Basil</div>
          <div className="truncate text-[11.5px] text-ink-soft">{me.hospital.name}</div>
        </div>
      </div>
      <nav className="flex-1 space-y-px px-2.5" aria-label="Main">
        <NavItems mods={mods} onNavigate={onNavigate} />
      </nav>
      <div className="px-2.5 pb-2">
        <button onClick={onSignOut} className="flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-[13.5px] text-ink hover:bg-black/[0.04]">
          <LogOut className="h-4 w-4 text-ink-soft" strokeWidth={1.8} aria-hidden />Sign out
        </button>
      </div>
      <div className="flex items-center gap-1 border-t border-ink-line px-4 py-2.5 text-[11px] text-ink-faint">
        <span className="flex-1">Synthetic demo data</span>
        <Info label="About this demo">A demonstration hospital with synthetic data. No real patient appears in this system. Built by PGSN Soft Tech Private Limited, Hyderabad.</Info>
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
  const mods = MODULES.filter((m) => me.user.modules.includes(m.key));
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
      <aside className="hidden w-[232px] shrink-0 md:block"><Sidebar me={me} mods={mods} onSignOut={signOut} /></aside>

      {drawer && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-black/30" aria-label="Close menu" onClick={() => setDrawer(false)} />
          <div className="relative h-full w-[260px] shadow-pop">
            <Sidebar me={me} mods={mods} onNavigate={() => setDrawer(false)} onSignOut={signOut} />
            <button className="absolute right-2 top-3.5 rounded-md p-1.5 text-ink-soft hover:bg-black/5" aria-label="Close menu" onClick={() => setDrawer(false)}><X className="h-5 w-5" /></button>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="relative z-30 flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-ink-line bg-white/90 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button className="rounded-md p-1.5 text-ink hover:bg-surface-hover md:hidden" aria-label="Open menu" onClick={() => setDrawer(true)}><Menu className="h-5 w-5" /></button>
            <Pulse />
          </div>
          <div className="flex items-center gap-1 sm:gap-2">
            <NotificationBell />
            <div className="relative">
              <button onClick={() => setMenu((v) => !v)} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-surface-hover" aria-haspopup="menu" aria-expanded={menu}>
                <span className="grid h-7 w-7 place-items-center rounded-full bg-surface-sel text-[11px] font-semibold text-ink">{initials(me.user.name)}</span>
                <span className="hidden text-left leading-tight sm:block">
                  <span className="block text-[13px] font-medium text-ink">{me.user.name}</span>
                  <span className="block text-[11.5px] text-ink-soft">{me.user.title}</span>
                </span>
                <ChevronDown className="hidden h-4 w-4 text-ink-faint sm:block" aria-hidden />
              </button>
              {menu && (
                <div className="absolute right-0 z-40 mt-1.5 w-56 rounded-lg bg-white p-1 shadow-pop" role="menu">
                  {['admin', 'ceo'].includes(me.user.role) && (
                    <button role="menuitem" onClick={reset} className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] hover:bg-brand-600 hover:text-white"><RotateCcw className="h-4 w-4" aria-hidden />Reset demo hospital</button>
                  )}
                  <button role="menuitem" onClick={signOut} className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] hover:bg-brand-600 hover:text-white"><LogOut className="h-4 w-4" aria-hidden />Sign out</button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className={`min-h-0 flex-1 overflow-y-auto ${tour?.active ? 'pb-44' : ''}`} id="main">
          {resetting
            ? <div className="grid h-full place-items-center text-ink-soft">Resetting the demo hospital…</div>
            : <div className="mx-auto w-full max-w-[1440px] px-4 py-5 pb-20 sm:px-6 lg:px-8 lg:py-6 lg:pb-20">{children}</div>}
        </main>
      </div>
      <AskBasil />
    </div>
  );
}
