import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Loader2, Check, Briefcase, Pill, IndianRupee, Settings2, Stethoscope, Server, HeartPulse, Syringe, Shield, ConciergeBell, UserCog, Smartphone, ChevronRight, ScanLine, Package, Users, Landmark, BedDouble, FlaskConical, Scissors, Siren } from 'lucide-react';
import { useAuth, homeFor } from '../auth.jsx';
import { api } from '../api.js';

const DEMO_PASSWORD = 'Basil@2026';
const ROLES = [
  { u: 'ceo', label: 'Chief Executive Officer', cat: 'leadership', icon: Briefcase, tint: 'bg-indigo-100 text-indigo-700' },
  { u: 'cfo', label: 'Chief Financial Officer', cat: 'leadership', icon: IndianRupee, tint: 'bg-emerald-100 text-emerald-700' },
  { u: 'coo', label: 'Chief Operating Officer', cat: 'leadership', icon: Settings2, tint: 'bg-sky-100 text-sky-700' },
  { u: 'md', label: 'Medical Director', cat: 'leadership', icon: Stethoscope, tint: 'bg-rose-100 text-rose-700' },
  { u: 'cio', label: 'Chief Information Officer', cat: 'leadership', icon: Server, tint: 'bg-violet-100 text-violet-700' },
  { u: 'doctor', label: 'Consultant Cardiologist', cat: 'clinical', icon: HeartPulse, tint: 'bg-red-100 text-red-700' },
  { u: 'nurse', label: 'ICU Nurse In-charge', cat: 'clinical', icon: Syringe, tint: 'bg-pink-100 text-pink-700' },
  { u: 'security', label: 'Security Supervisor', cat: 'operations', icon: Shield, tint: 'bg-amber-100 text-amber-800' },
  { u: 'reception', label: 'Front Office', cat: 'operations', icon: ConciergeBell, tint: 'bg-teal-100 text-teal-700' },
  { u: 'admin', label: 'System Administrator', cat: 'operations', icon: UserCog, tint: 'bg-slate-200 text-slate-700' },
  { u: 'pharmacy', label: 'Chief Pharmacist', cat: 'operations', icon: Pill },
  { u: 'radiology', label: 'Consultant Radiologist', cat: 'clinical', icon: ScanLine },
  { u: 'stores', label: 'Stores and Purchase Manager', cat: 'operations', icon: Package },
  { u: 'hr', label: 'HR Manager', cat: 'operations', icon: Users },
  { u: 'accounts', label: 'Accounts Manager', cat: 'operations', icon: Landmark },
  { u: 'lab', label: 'Lab Technician', cat: 'clinical', icon: FlaskConical },
  { u: 'theatre', label: 'Theatre Coordinator', cat: 'clinical', icon: Scissors },
  { u: 'housekeeping', label: 'Housekeeping Supervisor', cat: 'operations', icon: BedDouble },
  { u: 'guard', label: 'Security Guard', cat: 'operations', icon: Siren },
];
const CATS = [['all', 'All'], ['leadership', 'Leadership'], ['clinical', 'Clinical'], ['operations', 'Operations']];

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false);
  const [cat, setCat] = useState('all');
  const [picked, setPicked] = useState(null);

  useEffect(() => { api('/meta').then((m) => setDemo(!!m.demo)).catch(() => setDemo(false)); }, []);

  const submit = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setBusy(true);
    setError('');
    try {
      const user = await login(username.trim(), password, remember);
      nav(homeFor(user.modules), { replace: true });
    } catch (err) {
      setError(err.status === 503 ? 'Basil is starting up. Please try again in a minute.' : err.message);
    } finally {
      setBusy(false);
    }
  };
  const pick = (r) => { setPicked(r.u); setUsername(r.u); setPassword(DEMO_PASSWORD); setError(''); };

  const roles = ROLES.filter((r) => cat === 'all' || r.cat === cat);
  return (
    <div className="flex min-h-full flex-col items-center bg-surface-app px-4 py-12 sm:py-16">
      <div className="w-full max-w-[400px]">
        <div className="flex flex-col items-center text-center">
          <span className="grid h-11 w-11 place-items-center rounded-[11px] bg-brand-600" aria-hidden>
            <svg viewBox="0 0 24 24" className="h-6 w-6"><path d="M3 13h4l2-5 3 9 2-6 2 2h5" stroke="white" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <h1 className="mt-4 text-[22px] font-semibold">Basil</h1>
          <p className="mt-1 text-[13.5px] text-ink-soft">Comfort for patients. One connected hospital behind it.</p>
        </div>

        <a href="/app" className="card mt-6 flex items-center gap-4 p-5 hover:bg-surface-hover sm:p-6">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-700"><Smartphone className="h-5 w-5" strokeWidth={1.8} aria-hidden /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">Patients and families</span>
            <span className="mt-0.5 block text-[13px] text-ink-soft">Book a token, wait at home, follow the visit and a family member’s stay.</span>
            {demo && <span className="mt-1.5 block text-[12px] text-ink-faint">Demo family phone 9000000001; the code shows on screen.</span>}
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-ink-faint" aria-hidden />
        </a>

        <h2 className="mt-8 text-[13px] font-semibold text-ink">Hospital staff</h2>
        <p className="text-[12.5px] text-ink-soft">Sign in with your hospital username and password.</p>
        <form className="card mt-2 space-y-3.5 p-5 sm:p-6" onSubmit={submit} noValidate>
          <label className="block">
            <span className="text-[12.5px] font-medium text-ink-soft">Username</span>
            <input className="input mt-1 h-9" value={username} onChange={(e) => { setUsername(e.target.value); setPicked(null); }} autoComplete="username" required aria-invalid={!!error} />
          </label>
          <label className="block">
            <span className="text-[12.5px] font-medium text-ink-soft">Password</span>
            <span className="relative mt-1 block">
              <input className="input h-9 pr-10" type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required aria-invalid={!!error} />
              <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-faint hover:text-ink" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </span>
          </label>
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" className="h-4 w-4 rounded border-ink-line accent-brand-600" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Keep me signed in
          </label>
          {error && <p className="rounded-md bg-[#FDECEE] px-3 py-2 text-[13px] text-sev-critical" role="alert">{error}</p>}
          <button className="btn btn-primary h-9 w-full" disabled={busy || !username.trim() || !password} aria-disabled={busy || !username.trim() || !password}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        {demo && (
          <section className="mt-8" aria-labelledby="demo-h">
            <h2 id="demo-h" className="text-[13px] font-semibold">Demo accounts</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-soft">Choose a role to fill in the form, then select Sign in. Password: {DEMO_PASSWORD}</p>
            <div className="seg mt-3" role="tablist" aria-label="Role category">
              {CATS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={cat === k} onClick={() => setCat(k)}>{l}</button>)}
            </div>
            <ul className="card mt-2 divide-y divide-ink-line overflow-hidden">
              {roles.map((r) => (
                <li key={r.u}>
                  <button type="button" onClick={() => pick(r)} aria-pressed={picked === r.u}
                    className={`flex w-full items-center gap-3 px-3.5 py-2 text-left ${picked === r.u ? 'bg-brand-100' : 'hover:bg-surface-hover'}`}>
                    <r.icon className="h-4 w-4 shrink-0 text-ink-soft" strokeWidth={1.8} aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-[13.5px]">{r.label}</span>
                    <span className="text-[12px] text-ink-faint">{r.u}</span>
                    {picked === r.u && <Check className="h-4 w-4 text-brand-600" aria-hidden />}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="mt-10 text-center text-[11.5px] text-ink-faint">PGSN Soft Tech Private Limited, Hyderabad · Demo data is synthetic</p>
      </div>
    </div>
  );
}
