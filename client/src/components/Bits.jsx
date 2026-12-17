import { cloneElement, isValidElement, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, RotateCw, X, Info as InfoIcon, TrendingUp, TrendingDown } from 'lucide-react';
import { SEV } from '../util.js';

// Severity is always shown as words plus colour, never colour alone.
export function SevTag({ severity }) {
  const s = SEV[severity] || SEV.info;
  return <span className={`chip ${s.pill}`}><span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden />{s.label}</span>;
}

const STATUS = {
  open: ['Needs action', 'bg-[#FDECEE] text-sev-critical'],
  acknowledged: ['Being handled', 'bg-brand-100 text-brand-700'],
  resolved: ['Resolved', 'bg-[#E9F6EC] text-sev-ok'],
  dismissed: ['Marked not useful', 'bg-surface-hover text-ink-soft'],
};
export function StatusTag({ status }) {
  const [label, cls] = STATUS[status] || [status, 'bg-surface-hover text-ink-soft'];
  return <span className={`chip ${cls}`}>{label}</span>;
}


// Extra explanation kept out of the way: a small (i) that opens on hover, keyboard focus or tap.
// The popover is placed on the page itself, so a card's edges never cut it off.
export function Info({ children, label = 'More information', className = '' }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const btn = useRef(null);
  const id = useId();
  const timer = useRef(null);
  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const w = Math.min(300, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
    const below = r.bottom + 8 + 160 < window.innerHeight;
    setPos({ left, width: w, top: below ? r.bottom + 6 : undefined, bottom: below ? undefined : window.innerHeight - r.top + 6 });
  };
  const show = () => { clearTimeout(timer.current); place(); setOpen(true); };
  const hide = () => { timer.current = setTimeout(() => setOpen(false), 120); };
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const onScroll = () => setOpen(false);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => { document.removeEventListener('keydown', onKey); window.removeEventListener('scroll', onScroll, true); };
  }, [open]);
  if (!children) return null;
  return (
    <>
      <button ref={btn} type="button" aria-label={label} aria-describedby={open ? id : undefined} aria-expanded={open}
        onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onClick={(e) => { e.stopPropagation(); e.preventDefault(); if (open) setOpen(false); else show(); }}
        className={`inline-grid h-5 w-5 shrink-0 place-items-center rounded-full align-middle text-ink-faint hover:text-ink focus-visible:text-ink ${className}`}>
        <InfoIcon className="h-[15px] w-[15px]" strokeWidth={1.8} aria-hidden />
      </button>
      {open && pos && createPortal(
        <div id={id} role="tooltip" onMouseEnter={show} onMouseLeave={hide}
          className="fixed z-[80] rounded-lg bg-white px-3 py-2 text-[12.5px] font-normal leading-relaxed text-ink shadow-pop"
          style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom }}>
          {children}
        </div>, document.body)}
    </>
  );
}

// A change against a comparison period, as a small arrow and percentage.
export function Delta({ value, goodWhenUp = true, label }) {
  if (value == null || Number.isNaN(Number(value))) return null;
  const up = Number(value) >= 0;
  const good = up === goodWhenUp;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[12px] font-medium ${Math.abs(value) < 0.5 ? 'text-ink-soft' : good ? 'text-sev-ok' : 'text-sev-critical'}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden />{up ? '+' : '−'}{Math.abs(Number(value)).toLocaleString('en-IN', { maximumFractionDigits: 1 })}%{label && <span className="ml-1 font-normal text-ink-soft">{label}</span>}
    </span>
  );
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pb-5">
      <h1 className="flex items-center gap-1.5 text-[24px] font-semibold leading-tight text-ink">{title}{sub && <Info label={`About ${title}`}>{sub}</Info>}</h1>
      {children}
    </div>
  );
}

// A figure with its label. The number and its trend stay visible; the explanation sits behind (i).
export function KpiCard({ label, value, unit, note, tone = '', delta, deltaLabel, goodWhenUp = true }) {
  return (
    <div className="card min-w-0 px-4 py-3.5">
      <div className="flex items-center justify-between gap-1 text-[12.5px] text-ink-soft"><span className="truncate">{label}</span>{note && <Info label={`About ${label}`}>{note}</Info>}</div>
      <div className={`num mt-1 text-[26px] font-semibold leading-none tracking-tight ${tone || 'text-ink'}`}>{value}{unit && <span className="ml-1 text-[13px] font-normal text-ink-soft">{unit}</span>}</div>
      {delta != null && <div className="mt-1.5"><Delta value={delta} label={deltaLabel} goodWhenUp={goodWhenUp} /></div>}
    </div>
  );
}

export function Empty({ children, icon: Icon }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-[13.5px] text-ink-soft">
      {Icon && <Icon className="h-6 w-6 text-ink-faint" aria-hidden />}
      {children}
    </div>
  );
}

export function Loading({ rows = 3 }) {
  return (
    <div className="space-y-3 py-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-12" />)}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#F6C9CE] bg-[#FDECEE] px-3.5 py-3 text-[13px] text-sev-critical" role="alert">
      <AlertCircle className="h-4 w-4" aria-hidden /> <span className="flex-1">{message || 'Could not load this.'}</span>
      {onRetry && <button className="btn btn-line" onClick={onRetry}><RotateCw className="h-4 w-4" aria-hidden />Retry</button>}
    </div>
  );
}

export function Section({ title, info, action, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-line px-4 py-3 sm:px-5">
          <h2 className="h-section flex items-center gap-1.5">{title}{info && <Info label={`About ${title}`}>{info}</Info>}</h2>
          {action}
        </div>
      )}
      <div className="px-4 py-4 sm:px-5">{children}</div>
    </section>
  );
}

// A dialog: Escape and the close button dismiss it; focus moves into it and back to where it came from.
export function Modal({ title, onClose, children, footer, wide }) {
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.querySelector('input, select, textarea, button:not([data-close])')?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/25 p-3" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`flex max-h-[calc(100vh-24px)] w-full flex-col overflow-hidden rounded-xl bg-white shadow-pop ${wide ? 'max-w-2xl' : 'max-w-lg'}`}>
        <div className="flex items-center justify-between border-b border-ink-line px-5 py-3">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          <button data-close className="rounded-md p-1 text-ink-soft hover:bg-surface-hover" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

// A labelled form control. Use group for a set of buttons: a <label> would give every button inside it the label's name.
export function Field({ label, hint, children, className = '', group = false }) {
  if (group) {
    return (
      <div className={`block ${className}`} role="group" aria-label={label}>
        <span className="text-[12.5px] font-medium text-ink-soft">{label}</span>
        <span className="mt-1 block">{children}</span>
        {hint && <span className="mt-1 block text-[11.5px] text-ink-faint">{hint}</span>}
      </div>
    );
  }
  const id = useId();
  // The control is named by the label text alone (not the label's whole content, which would include option text and hints).
  const control = isValidElement(children) && ['input', 'select', 'textarea'].includes(children.type)
    ? cloneElement(children, { 'aria-labelledby': id }) : children;
  return (
    <label className={`block ${className}`}>
      <span id={id} className="text-[12.5px] font-medium text-ink-soft">{label}</span>
      <span className="mt-1 block">{control}</span>
      {hint && <span className="mt-1 block text-[11.5px] text-ink-faint">{hint}</span>}
    </label>
  );
}

// Page controls for long lists: "21–40 of 312", previous and next, and a page jump.
export function Pager({ page, size, total, onPage, noun = 'items' }) {
  if (!total || total <= size) return total ? <p className="px-1 py-2 text-[12.5px] text-ink-soft">{total} {noun}</p> : null;
  const pages = Math.ceil(total / size);
  const from = (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  const near = [...new Set([1, page - 1, page, page + 1, pages])].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
  return (
    <nav className="flex flex-wrap items-center justify-between gap-3 px-1 py-2" aria-label="Pages">
      <p className="text-[12.5px] text-ink-soft"><span className="num">{from.toLocaleString('en-IN')}–{to.toLocaleString('en-IN')}</span> of <span className="num">{total.toLocaleString('en-IN')}</span> {noun}</p>
      <div className="flex items-center gap-1">
        <button className="btn btn-line h-8 px-3 text-[13px]" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        {near.map((p, i) => (
          <span key={p} className="flex items-center">
            {i > 0 && p - near[i - 1] > 1 && <span className="px-1 text-ink-faint">…</span>}
            <button className={`h-8 min-w-8 rounded-md px-2 text-[13px] num ${p === page ? 'bg-brand-600 text-white' : 'hover:bg-surface-hover'}`} aria-current={p === page ? 'page' : undefined} onClick={() => onPage(p)}>{p}</button>
          </span>
        ))}
        <button className="btn btn-line h-8 px-3 text-[13px]" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </nav>
  );
}
