import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  User, Lock, Eye, EyeOff, Loader2, Users, BedDouble, Scissors, Receipt, DoorOpen, BellRing, ShieldCheck,
  Crown, IndianRupee, Settings2, Stethoscope, Server, HeartPulse, Syringe, Shield, ConciergeBell, UserCog,
} from 'lucide-react';
import { useAuth, homeFor } from '../auth.jsx';
import { api } from '../api.js';

const DEMO_PASSWORD = 'Basil@2026';
const ROLES = [
  { u: 'ceo', label: 'Chief Executive Officer', cat: 'leadership', icon: Crown, tint: 'bg-indigo-100 text-indigo-700' },
  { u: 'cfo', label: 'Chief Financial Officer', cat: 'leadership', icon: IndianRupee, tint: 'bg-emerald-100 text-emerald-700' },
  { u: 'coo', label: 'Chief Operating Officer', cat: 'leadership', icon: Settings2, tint: 'bg-sky-100 text-sky-700' },
  { u: 'md', label: 'Medical Director', cat: 'leadership', icon: Stethoscope, tint: 'bg-rose-100 text-rose-700' },
  { u: 'cio', label: 'Chief Information Officer', cat: 'leadership', icon: Server, tint: 'bg-violet-100 text-violet-700' },
  { u: 'doctor', label: 'Consultant Cardiologist', cat: 'clinical', icon: HeartPulse, tint: 'bg-red-100 text-red-700' },
  { u: 'nurse', label: 'ICU Nurse In-charge', cat: 'clinical', icon: Syringe, tint: 'bg-pink-100 text-pink-700' },
  { u: 'security', label: 'Security Supervisor', cat: 'operations', icon: Shield, tint: 'bg-amber-100 text-amber-800' },
  { u: 'reception', label: 'Front Office', cat: 'operations', icon: ConciergeBell, tint: 'bg-teal-100 text-teal-700' },
  { u: 'admin', label: 'System Administrator', cat: 'operations', icon: UserCog, tint: 'bg-slate-200 text-slate-700' },
];
const CATS = [['all', 'All'], ['leadership', 'Leadership'], ['clinical', 'Clinical'], ['operations', 'Operations']];
const PILLS = [[Users, 'Patient'], [BedDouble, 'Bed'], [Scissors, 'Theatre'], [Receipt, 'Bill'], [DoorOpen, 'Door']];

function Branding() {
  return (
    <section className="relative flex flex-col justify-between overflow-hidden bg-gradient-to-br from-[#0B1B3F] via-[#0F2554] to-[#13306E] px-8 py-10 text-white sm:px-12">
      <div className="pointer-events-none absolute inset-0 opacity-[0.12]" style={{ backgroundImage: 'radial-gradient(#7DD3FC 1px, transparent 1px)', backgroundSize: '22px 22px' }} aria-hidden />
      <svg viewBox="0 0 100 100" className="pointer-events-none absolute -right-16 top-10 h-[420px] w-[420px] opacity-[0.05]" aria-hidden>
        <path d="M38 8h24v30h30v24H62v30H38V62H8V38h30z" fill="#fff" />
      </svg>

      <div className="relative flex items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-600">
          <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden><path d="M3 13h4l2-5 3 9 2-6 2 2h5" stroke="#7DD3FC" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
        <span className="font-display text-2xl font-semibold">Basil</span>
        <span className="rounded-full border border-brand-300/40 bg-white/10 px-2.5 py-0.5 text-xs font-semibold text-brand-300">Hospital ERP</span>
      </div>

      <div className="relative max-w-xl py-12">
        <h1 className="font-display text-4xl font-semibold leading-[1.1] sm:text-5xl">
          The hospital, watched <span className="text-brand-300">every second.</span>
        </h1>
        <p className="mt-5 text-lg leading-relaxed text-brand-100/90">
          One system for every patient, bed, theatre, bill and door. An AI reads each event as it happens and tells the right person what needs attention. People decide.
        </p>
        <ul className="mt-7 flex flex-wrap gap-2" aria-label="What Basil covers">
          {PILLS.map(([Icon, label]) => (
            <li key={label} className="flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5 text-sm"><Icon className="h-4 w-4 text-brand-300" aria-hidden />{label}</li>
          ))}
        </ul>
        <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm text-brand-100">
          <span className="flex items-center gap-2"><BellRing className="h-4 w-4 text-brand-300" aria-hidden />Real-time AI alerts</span>
          <span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-brand-300" aria-hidden />Role-based access</span>
        </div>

        <div className="mt-8 max-w-md rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm" aria-label="Example alert">
          <div className="flex items-center justify-between text-xs">
            <span className="chip bg-red-500/20 text-red-200 ring-1 ring-red-300/30"><span className="h-1.5 w-1.5 rounded-full bg-red-400" />Critical</span>
            <span className="text-brand-200">Example alert · synthetic data</span>
          </div>
          <p className="mt-2 font-semibold">Heart damage increasing — patient in CCU, bed 07</p>
          <p className="mt-1 text-sm text-brand-100/80">Troponin rose 74 → 157 → 236 ng/L over 18 hours. Sent to the treating cardiologist; moves up to the Medical Director if not acknowledged in 15 minutes.</p>
        </div>
      </div>

      <div className="relative">
        <svg viewBox="0 0 600 60" className="mb-5 w-full opacity-60" aria-hidden="true">
          <path d="M0 40 H170 l10 -6 l8 14 l12 -44 l12 52 l10 -16 H360 l10 -6 l8 14 l12 -44 l12 52 l10 -16 H600" fill="none" stroke="#7DD3FC" strokeWidth="2" />
        </svg>
        <p className="text-xs text-brand-200">Team PGSN · PGSN Soft Tech Private Limited · Hyderabad</p>
      </div>
    </section>
  );
}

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

  return (
    <div className="grid min-h-full lg:grid-cols-[53fr_47fr]">
      <Branding />
      <section className="flex items-start justify-center bg-brand-50 px-4 py-10 sm:px-8 lg:items-center">
        <div className="w-full max-w-[520px]">
          <div className="card p-6 sm:p-8">
            <h2 className="font-display text-2xl font-semibold">Sign in</h2>
            <p className="mt-1 text-sm text-ink-soft">Use your hospital username and password.</p>
            <form className="mt-6 space-y-4" onSubmit={submit} noValidate>
              <label className="block">
                <span className="text-sm font-medium">Username</span>
                <span className="relative mt-1.5 block">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
                  <input className="input pl-10" value={username} onChange={(e) => { setUsername(e.target.value); setPicked(null); }} autoComplete="username" required aria-invalid={!!error} />
                </span>
              </label>
              <label className="block">
                <span className="text-sm font-medium">Password</span>
                <span className="relative mt-1.5 block">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
                  <input className="input pl-10 pr-11" type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required aria-invalid={!!error} />
                  <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-ink-faint hover:text-ink" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
                    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </span>
              </label>
              <label className="flex items-center gap-2.5 text-sm">
                <input type="checkbox" className="h-4 w-4 rounded border-ink-line accent-brand-600" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                Keep me signed in
              </label>
              {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-sev-critical" role="alert">{error}</p>}
              <button className="btn btn-primary w-full py-3 text-[15px]" disabled={busy || !username.trim() || !password} aria-disabled={busy || !username.trim() || !password}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{busy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          </div>

          {demo && (
            <div className="mt-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="font-display text-base font-semibold">Demo sign-in</p>
                  <p className="mt-0.5 text-[13px] text-ink-soft">Pick a role to fill in the form, then press Sign in. Demo password: {DEMO_PASSWORD}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Role category">
                {CATS.map(([k, l]) => (
                  <button key={k} role="tab" aria-selected={cat === k} onClick={() => setCat(k)}
                    className={`rounded-full px-3.5 py-1.5 text-sm font-medium ${cat === k ? 'bg-brand-900 text-white' : 'border border-ink-line bg-white text-ink-soft hover:border-brand-600'}`}>{l}</button>
                ))}
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ROLES.filter((r) => cat === 'all' || r.cat === cat).map((r) => (
                  <button key={r.u} type="button" onClick={() => pick(r)} aria-pressed={picked === r.u}
                    className={`flex items-center gap-3 rounded-xl border bg-white px-3 py-2.5 text-left transition ${picked === r.u ? 'border-brand-600 ring-2 ring-brand-600/25' : 'border-ink-line hover:border-brand-600'}`}>
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${r.tint}`}><r.icon className="h-4 w-4" aria-hidden /></span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{r.label}</span>
                      <span className="block text-xs text-ink-faint">{r.u}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
