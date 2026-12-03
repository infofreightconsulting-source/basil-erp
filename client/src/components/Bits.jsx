import { cloneElement, isValidElement, useEffect, useId, useRef } from 'react';
import { AlertCircle, RotateCw, X } from 'lucide-react';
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

export function PageHead({ title, sub, children }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 pb-5">
      <div className="min-w-0">
        <h1 className="text-[24px] font-semibold leading-tight text-ink">{title}</h1>
        {sub && <p className="mt-1 max-w-3xl text-[13.5px] text-ink-soft">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

// A figure with its label. No decorative icon tiles: the number is the point.
// (icon and tint are accepted for compatibility and ignored.)
export function KpiCard({ label, value, unit, note, tone = '' }) {
  return (
    <div className="card min-w-0 px-4 py-3.5">
      <div className="text-[12.5px] text-ink-soft">{label}</div>
      <div className={`num mt-1 text-[26px] font-semibold leading-none tracking-tight ${tone || 'text-ink'}`}>{value}{unit && <span className="ml-1 text-[13px] font-normal text-ink-soft">{unit}</span>}</div>
      {note && <div className="mt-1.5 text-[12px] leading-snug text-ink-soft">{note}</div>}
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

export function Section({ title, action, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-line px-4 py-3 sm:px-5">
          <h2 className="h-section">{title}</h2>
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
