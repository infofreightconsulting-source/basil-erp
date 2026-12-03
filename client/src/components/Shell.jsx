import { NavLink, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useAuth, MODULES } from '../auth.jsx';
import { api } from '../api.js';
import Pulse from './Pulse.jsx';
import { useTour } from './Tour.jsx';
import { useLive } from './live.js';

export default function Shell({ children }) {
  const { me, logout } = useAuth();
  const nav = useNavigate();
  const [menu, setMenu] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [alertDot, setAlertDot] = useState(false);
  const mods = MODULES.filter((m) => me.user.modules.includes(m.key));
  const tour = useTour();
  useLive('alert', (a) => { if (a.severity === 'critical' && !a.status) setAlertDot(true); });
  useLive('system', (s) => setResetting(!!s.resetting));

  const reset = async () => {
    if (!window.confirm('Reset the demo hospital to a fresh state? All demo activity since the last reset will be replaced.')) return;
    setMenu(false);
    setResetting(true);
    try { await api('/admin/reset-demo', { method: 'POST' }); window.location.reload(); } catch (e) { alert(e.message); setResetting(false); }
  };

  return (
    <div className="flex h-full">
      <aside className="hidden w-60 shrink-0 flex-col bg-basil-900 text-basil-100 md:flex">
        <div className="px-5 pb-6 pt-5">
          <div className="text-xl font-semibold tracking-tight text-white">Basil</div>
          <div className="mt-0.5 text-xs text-basil-300">{me.hospital.name}</div>
        </div>
        <nav className="flex-1 space-y-0.5 px-3">
          {mods.map((m) => (
            <NavLink key={m.key} to={m.path} onClick={() => m.key === 'alerts' && setAlertDot(false)}
              className={({ isActive }) => `flex items-center justify-between rounded-md px-3 py-2 text-sm ${isActive ? 'bg-basil-800 text-white' : 'text-basil-100/80 hover:bg-basil-800/60 hover:text-white'}`}>
              {m.label}
              {m.key === 'alerts' && alertDot && <span className="h-2 w-2 rounded-full bg-sev-critical" aria-label="New critical alert" />}
            </NavLink>
          ))}
        </nav>
        <div className="px-5 pb-5 text-[11px] leading-relaxed text-basil-300">
          Demo hospital with synthetic data. No real patient appears anywhere in this system.
          <div className="mt-2 text-basil-300/70">Team PGSN · PGSN Soft Tech Private Limited</div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 bg-basil-950 px-5">
          <div className="flex items-center gap-4">
            <span className="text-base font-semibold text-white md:hidden">Basil</span>
            <div className="hidden sm:block"><Pulse /></div>
          </div>
          <div className="relative">
            <button onClick={() => setMenu((v) => !v)} className="flex items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-basil-900">
              <div className="leading-tight">
                <div className="text-sm font-medium text-white">{me.user.name}</div>
                <div className="text-[11px] text-basil-300">{me.user.title}</div>
              </div>
            </button>
            {menu && (
              <div className="absolute right-0 z-30 mt-2 w-56 rounded-lg border border-ink-line bg-white p-1 shadow-lg">
                {['admin', 'ceo'].includes(me.user.role) && (
                  <button onClick={reset} className="block w-full rounded px-3 py-2 text-left text-sm hover:bg-basil-50">Reset demo hospital</button>
                )}
                <button onClick={() => { logout(); nav('/login'); }} className="block w-full rounded px-3 py-2 text-left text-sm hover:bg-basil-50">Sign out</button>
              </div>
            )}
          </div>
        </header>
        <nav className="flex gap-1 overflow-x-auto border-b border-ink-line bg-white px-3 py-2 md:hidden">
          {mods.map((m) => (
            <NavLink key={m.key} to={m.path} className={({ isActive }) => `whitespace-nowrap rounded px-3 py-1.5 text-sm ${isActive ? 'bg-basil-100 text-basil-900' : 'text-ink-soft'}`}>{m.label}</NavLink>
          ))}
        </nav>
        <main className={`min-h-0 flex-1 overflow-y-auto ${tour?.active ? 'pb-40' : ''}`}>{resetting ? <div className="grid h-full place-items-center text-ink-soft">Resetting the demo hospital…</div> : children}</main>
      </div>
    </div>
  );
}
