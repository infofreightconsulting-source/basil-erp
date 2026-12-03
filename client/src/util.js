export const inr = (n) => `₹${Math.round(Number(n || 0)).toLocaleString('en-IN')}`;
export const crore = (n) => {
  const v = Number(n || 0);
  if (v >= 1e7) return `₹${(v / 1e7).toFixed(2)} Cr`;
  if (v >= 1e5) return `₹${(v / 1e5).toFixed(1)} L`;
  return inr(v);
};
export const fmtNum = (n) => Number(n || 0).toLocaleString('en-IN');
export const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
export const ago = (d) => {
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};
const IST = { timeZone: 'Asia/Kolkata' };
export const time = (d) => new Date(d).toLocaleTimeString('en-IN', { ...IST, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const dateTime = (d) => new Date(d).toLocaleString('en-IN', { ...IST, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const date = (d) => new Date(d).toLocaleDateString('en-IN', { ...IST, day: '2-digit', month: 'short', year: 'numeric' });
export const initials = (name = '') => name.replace(/^(Dr\.|Sr\.)\s*/, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
export const minsBetween = (a, b) => (a && b ? Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000)) : null);
export const duration = (m) => (m == null ? '—' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);
export const SEV = {
  critical: { label: 'Critical', dot: 'bg-sev-critical', text: 'text-sev-critical', pill: 'bg-red-50 text-sev-critical ring-1 ring-red-200', border: 'border-l-sev-critical' },
  high: { label: 'High', dot: 'bg-sev-highDot', text: 'text-sev-high', pill: 'bg-amber-50 text-sev-high ring-1 ring-amber-200', border: 'border-l-sev-highDot' },
  medium: { label: 'Medium', dot: 'bg-sev-medium', text: 'text-sev-medium', pill: 'bg-blue-50 text-sev-medium ring-1 ring-blue-200', border: 'border-l-sev-medium' },
  info: { label: 'Info', dot: 'bg-sev-info', text: 'text-sev-info', pill: 'bg-slate-50 text-sev-info ring-1 ring-slate-200', border: 'border-l-slate-300' },
};
export const CATEGORY = { clinical: 'Clinical', operations: 'Operations', revenue: 'Revenue', security: 'Security' };
