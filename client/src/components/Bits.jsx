import { AlertCircle, RotateCw } from 'lucide-react';
import { SEV } from '../util.js';

// Severity is always shown as words plus colour, never colour alone.
export function SevTag({ severity }) {
  const s = SEV[severity] || SEV.info;
  return <span className={`chip ${s.pill}`}><span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden />{s.label}</span>;
}

const STATUS = {
  open: ['Needs action', 'bg-red-50 text-sev-critical ring-1 ring-red-200'],
  acknowledged: ['Being handled', 'bg-blue-50 text-brand-700 ring-1 ring-blue-200'],
  resolved: ['Resolved', 'bg-green-50 text-sev-ok ring-1 ring-green-200'],
  dismissed: ['Marked not useful', 'bg-slate-50 text-ink-soft ring-1 ring-slate-200'],
};
export function StatusTag({ status }) {
  const [label, cls] = STATUS[status] || [status, 'bg-slate-50 text-ink-soft'];
  return <span className={`chip ${cls}`}>{label}</span>;
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-6">
      <div className="min-w-0">
        <h1 className="font-display text-[28px] font-semibold leading-tight tracking-tight sm:text-[30px]">{title}</h1>
        {sub && <p className="mt-1.5 text-[15px] text-ink-soft">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

export function KpiCard({ icon: Icon, tint = 'bg-brand-100 text-brand-700', label, value, unit, note, tone = '' }) {
  return (
    <div className="card card-pad flex min-w-0 items-start gap-4">
      {Icon && <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${tint}`}><Icon className="h-5 w-5" aria-hidden /></span>}
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-ink-soft">{label}</div>
        <div className={`num mt-1 text-[30px] font-semibold leading-none ${tone}`}>{value}{unit && <span className="ml-1.5 text-sm font-medium text-ink-faint">{unit}</span>}</div>
        {note && <div className="mt-2 text-[13px] leading-snug text-ink-soft">{note}</div>}
      </div>
    </div>
  );
}

export function Empty({ children, icon: Icon }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-[15px] text-ink-soft">
      {Icon && <Icon className="h-6 w-6 text-ink-faint" aria-hidden />}
      {children}
    </div>
  );
}

export function Loading({ rows = 3 }) {
  return (
    <div className="space-y-3 py-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-16" />)}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-sev-critical" role="alert">
      <AlertCircle className="h-4 w-4" aria-hidden /> <span className="flex-1">{message || 'Could not load this.'}</span>
      {onRetry && <button className="btn btn-line py-1.5" onClick={onRetry}><RotateCw className="h-4 w-4" aria-hidden />Retry</button>}
    </div>
  );
}

export function Section({ title, icon: Icon, action, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 sm:px-6">
          <h2 className="h-section flex items-center gap-2.5">{Icon && <Icon className="h-5 w-5 text-brand-600" aria-hidden />}{title}</h2>
          {action}
        </div>
      )}
      <div className="px-5 pb-5 pt-4 sm:px-6 sm:pb-6">{children}</div>
    </section>
  );
}
