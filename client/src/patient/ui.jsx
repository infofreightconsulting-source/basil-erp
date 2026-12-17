import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { patientSocket } from './papi.js';

export const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
export const dateLabel = (iso) => {
  const t = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const tm = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + 86400000));
  if (iso === t) return 'Today';
  if (iso === tm) return 'Tomorrow';
  return new Date(`${iso}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
};
export const when = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
export const timeOnly = (d) => new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true });

// Load data, reload on demand, and reload whenever the hospital sends this phone a message.
export function useData(fn, deps = [], { every = 0 } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const load = useCallback(() => fnRef.current().then((d) => { setData(d); setError(null); }).catch(setError), []);
  useEffect(() => { load(); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const s = patientSocket();
    const on = () => load();
    s?.on('inbox', on);
    const t = every ? setInterval(load, every) : null;
    return () => { s?.off('inbox', on); if (t) clearInterval(t); };
  }, [load, every]);
  return { data, error, reload: load };
}

export function Top({ title, back = true, right = null }) {
  const nav = useNavigate();
  return (
    <header className="sticky top-0 z-20 flex h-12 items-center gap-1 border-b border-ink-line bg-white/90 px-2 backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:px-0">
      {back ? <button onClick={() => (window.history.length > 1 ? nav(-1) : nav('/app'))} className="flex h-9 w-9 items-center justify-center rounded-lg text-brand-600 hover:bg-surface-hover" aria-label="Back"><ChevronLeft className="h-6 w-6" /></button> : <span className="w-2" />}
      <h1 className="flex-1 truncate text-[17px] font-semibold">{title}</h1>
      {right}
    </header>
  );
}

export const Section = ({ title, children, action }) => (
  <section className="space-y-2">
    {(title || action) && <div className="flex items-baseline justify-between px-1"><h2 className="text-[13px] font-medium text-ink-soft">{title}</h2>{action}</div>}
    {children}
  </section>
);

export const Card = ({ children, className = '', to }) => (to
  ? <Link to={to} className={`block rounded-2xl border border-ink-line bg-white p-4 hover:bg-surface-hover ${className}`}>{children}</Link>
  : <div className={`rounded-2xl border border-ink-line bg-white p-4 ${className}`}>{children}</div>);

export const Loading = () => <div className="space-y-3 p-4"><div className="skeleton h-24" /><div className="skeleton h-16" /><div className="skeleton h-16" /></div>;
export const Err = ({ error }) => <p className="p-4 text-[14px] text-sev-critical">{error?.message || 'Something went wrong.'}</p>;

export function Sheet({ open, onClose, title, children }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 lg:items-center" onClick={onClose} role="presentation">
      <div className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 pb-8 lg:mb-[6vh] lg:rounded-3xl" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-ink-line" />
        <h2 className="mb-4 text-[19px] font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

export const BigButton = ({ children, className = '', ...p }) => (
  <button {...p} className={`flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-[16px] font-semibold text-white hover:bg-brand-700 disabled:opacity-45 ${className}`}>{children}</button>
);
export const LineButton = ({ children, className = '', ...p }) => (
  <button {...p} className={`flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-ink-line bg-white text-[15px] font-medium text-ink hover:bg-surface-hover disabled:opacity-45 ${className}`}>{children}</button>
);

export const DemoNote = ({ children }) => <p className="rounded-xl bg-surface-side px-3 py-2 text-[12.5px] text-ink-soft">{children}</p>;
