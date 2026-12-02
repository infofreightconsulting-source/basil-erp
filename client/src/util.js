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
export const maskPhone = (p) => (p ? `${p.slice(0, 2)}xxxxx${p.slice(-3)}` : '');
export const SEV = {
  critical: { label: 'Critical', color: 'bg-sev-critical', text: 'text-sev-critical', ring: 'border-sev-critical' },
  high: { label: 'High', color: 'bg-sev-high', text: 'text-sev-high', ring: 'border-sev-high' },
  medium: { label: 'Medium', color: 'bg-sev-medium', text: 'text-sev-medium', ring: 'border-sev-medium' },
  info: { label: 'Info', color: 'bg-sev-info', text: 'text-sev-info', ring: 'border-sev-info' },
};
export const CATEGORY = { clinical: 'Clinical', operations: 'Operations', revenue: 'Revenue', security: 'Security' };
