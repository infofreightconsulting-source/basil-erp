import { SEV } from '../util.js';

export function SevTag({ severity }) {
  const s = SEV[severity] || SEV.info;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${s.text}`}>
      <span className={`h-2 w-2 rounded-full ${s.color}`} />{s.label}
    </span>
  );
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 px-6 pb-4 pt-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {sub && <p className="mt-1 text-sm text-ink-soft">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

export function Empty({ children }) {
  return <div className="px-4 py-10 text-center text-sm text-ink-faint">{children}</div>;
}

export function Loading() {
  return <div className="px-6 py-16 text-sm text-ink-faint">Loading…</div>;
}
