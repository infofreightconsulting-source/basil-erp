import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Loader2, Briefcase, Pill, IndianRupee, Settings2, Stethoscope, Server, HeartPulse, Syringe, Shield, ConciergeBell, UserCog, Smartphone, ScanLine, Package, Users, Landmark, BedDouble, FlaskConical, Scissors, Siren, ArrowRight, Route } from 'lucide-react';
import { useAuth, homeFor } from '../auth.jsx';
import { api } from '../api.js';

const DEMO_PASSWORD = 'Basil@2026';
// Demo roles grouped the way a hospital is organised, each with what that person sees, so a visitor can pick
// without knowing hospital job titles. One click signs in; real staff use the form.
const GROUPS = [
  ['Leadership', 'The whole hospital at a glance', [
    ['ceo', 'Chief Executive Officer', 'Revenue, beds, who is paying, doctors, escalations', Briefcase],
    ['cfo', 'Chief Financial Officer', 'Live income, pending bills, hospital costs, pay review', IndianRupee],
    ['coo', 'Chief Operating Officer', 'Beds, patient flow, theatres, waiting, staffing', Settings2],
    ['md', 'Medical Director', 'Patient safety, critical alerts, quality measures', Stethoscope],
    ['cio', 'Chief Information Officer', 'Systems sending data, failed sign-ins, accounts', Server],
  ]],
  ['Doctors and nurses', 'Care at the bedside and in clinic', [
    ['doctor', 'Consultant Cardiologist', 'Clinic queue, my inpatients, abnormal results', HeartPulse],
    ['nurse', 'ICU Nurse In-charge', 'Critical care units, early-warning scores, vitals due', Syringe],
  ]],
  ['Tests and medicines', 'Labs, scans and pharmacy', [
    ['lab', 'Lab Technician', 'Samples to collect, results to enter', FlaskConical],
    ['radiology', 'Consultant Radiologist', 'Scans to report, critical findings', ScanLine],
    ['pharmacy', 'Chief Pharmacist', 'Prescriptions to dispense, stock running low', Pill],
  ]],
  ['Patient flow', 'Getting patients in, through and out', [
    ['reception', 'Front Office', 'Register, app bookings, admit, bill and discharge', ConciergeBell],
    ['theatre', 'Theatre Coordinator', "Today's theatre list: start and finish cases", Scissors],
    ['housekeeping', 'Housekeeping Supervisor', 'Beds to clean after discharge, mark ready', BedDouble],
  ]],
  ['Back office', 'Supplies, people and money', [
    ['stores', 'Stores and Purchase Manager', 'Ward requests, stock, orders, vendors', Package],
    ['hr', 'HR Manager', 'Attendance, nurses by ward, leave, pay review', Users],
    ['accounts', 'Accounts Manager', 'Ledger, vendor bills, what is owed', Landmark],
  ]],
  ['Safety and systems', 'Security and administration', [
    ['security', 'Security Supervisor', 'Door alerts, restricted areas, send a guard', Shield],
    ['guard', 'Security Guard', 'Tasks from the supervisor: go, check, report', Siren],
    ['admin', 'System Administrator', 'Users, roles, audit trail, every module', UserCog],
  ]],
];

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const [demo, setDemo] = useState(null);

  useEffect(() => { api('/meta').then((m) => setDemo(!!m.demo)).catch(() => setDemo(false)); }, []);

  const go = async (u, p, keep, to) => {
    setBusy(u); setError('');
    try {
      const user = await login(u, p, keep);
      nav(to && user.modules.includes(to.slice(1)) ? to : homeFor(user.modules), { replace: true });
    } catch (err) {
      setError(err.status === 503 ? 'Basil is starting up. Please try again in a minute.' : err.message);
    } finally { setBusy(null); }
  };
  const submit = (e) => { e.preventDefault(); if (username.trim() && password) go(username.trim(), password, remember); };

  const form = (
    <form className="card space-y-3.5 p-5" onSubmit={submit} noValidate>
      <label className="block">
        <span className="text-[12.5px] font-medium text-ink-soft">Username</span>
        <input className="input mt-1 h-9" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required aria-invalid={!!error} />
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
      <button className="btn btn-primary h-9 w-full" disabled={!!busy || !username.trim() || !password}>
        {busy === username.trim() && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Sign in
      </button>
    </form>
  );
  const errorBox = error && <p className="rounded-md bg-[#FDECEE] px-3 py-2 text-[13px] text-sev-critical" role="alert">{error}</p>;
  const logo = (
    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-brand-600" aria-hidden>
      <svg viewBox="0 0 24 24" className="h-6 w-6"><path d="M3 13h4l2-5 3 9 2-6 2 2h5" stroke="white" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </span>
  );

  // A hospital's own install: just the sign-in, and the patient app link.
  if (demo === false || demo === null) {
    return (
      <div className="flex min-h-full flex-col items-center bg-surface-app px-4 py-12 sm:py-16">
        <div className="w-full max-w-[380px] space-y-5">
          <div className="flex flex-col items-center text-center">{logo}<h1 className="mt-3 text-[22px] font-semibold">Sign in to Basil</h1></div>
          {errorBox}
          {form}
          <a href="/app" className="block text-center text-[13.5px] font-medium text-brand-600">Patient or family member? Open the patient app</a>
        </div>
      </div>
    );
  }

  const Start = ({ n, title, text, action, onClick, href, icon: Icon, who, u }) => {
    const inner = (
      <>
        <span className="flex items-center gap-2 text-[12px] font-medium text-ink-soft"><span className="grid h-5 w-5 place-items-center rounded-full bg-brand-600 text-[11px] font-semibold text-white">{n}</span>{who}</span>
        <span className="mt-2 flex items-center gap-2 text-[16px] font-semibold"><Icon className="h-5 w-5 text-brand-600" strokeWidth={1.8} aria-hidden />{title}</span>
        <span className="mt-1 block flex-1 text-[13px] leading-snug text-ink-soft">{text}</span>
        <span className="mt-3 inline-flex items-center gap-1 text-[13.5px] font-semibold text-brand-600">{busy && u && busy === u ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{action}<ArrowRight className="h-4 w-4" aria-hidden /></span>
      </>
    );
    const cls = 'card flex flex-col p-4 text-left hover:bg-surface-hover';
    return href ? <a href={href} className={cls}>{inner}</a> : <button type="button" className={cls} disabled={!!busy} onClick={onClick}>{inner}</button>;
  };

  return (
    <div className="min-h-full bg-surface-app">
      <div className="mx-auto w-full max-w-[1120px] px-4 py-8 sm:px-6 sm:py-10">
        <header className="flex flex-wrap items-center gap-3">
          {logo}
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] font-semibold leading-tight">Basil hospital ERP — demo</h1>
            <p className="text-[13.5px] text-ink-soft">One connected system: the patient’s app in front, every department behind it, AI watching for risk. Every person and number here is made up.</p>
          </div>
        </header>

        <section className="mt-7" aria-labelledby="start-h">
          <h2 id="start-h" className="text-[15px] font-semibold">New here? Start with these three</h2>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <Start n="1" who="The patient’s side" icon={Smartphone} title="Patient app" href="/app?demo=1" action="Open the patient app"
              text="Book a token, see when to leave home, get reports and bills on the phone. Signs in as the demo family (phone 9000000001)." />
            <Start n="2" u="md" who="Patient and hospital together" icon={Route} title="Both sides, live" onClick={() => go('md', DEMO_PASSWORD, false, '/journey')} action="Play the patient journey"
              text="One visit from booking to monitoring: what the patient sees on one side, what every department does on the other." />
            <Start n="3" u="ceo" who="Management" icon={Briefcase} title="The whole hospital" onClick={() => go('ceo', DEMO_PASSWORD, false)} action="Sign in as the CEO"
              text="Revenue, beds, who is paying, every doctor, and what has been escalated to leadership." />
          </div>
          {errorBox && <div className="mt-3">{errorBox}</div>}
        </section>

        <div className="mt-9 grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section aria-labelledby="roles-h">
            <h2 id="roles-h" className="text-[15px] font-semibold">Or sign in as anyone in the hospital</h2>
            <p className="mt-0.5 text-[13px] text-ink-soft">Each person sees only their own work. One click signs you in; password for all is {DEMO_PASSWORD}.</p>
            <div className="mt-4 grid gap-5 md:grid-cols-2">
              {GROUPS.map(([g, sub, list]) => (
                <div key={g}>
                  <h3 className="text-[13px] font-semibold">{g} <span className="font-normal text-ink-soft">· {sub}</span></h3>
                  <ul className="card mt-1.5 divide-y divide-ink-line overflow-hidden">
                    {list.map(([u, label, sees, Icon]) => (
                      <li key={u}>
                        <button type="button" disabled={!!busy} onClick={() => go(u, DEMO_PASSWORD, false)} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-surface-hover disabled:opacity-60">
                          <Icon className="h-[18px] w-[18px] shrink-0 text-ink-soft" strokeWidth={1.8} aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="block text-[13.5px] font-medium">{label}</span>
                            <span className="block text-[12.5px] leading-snug text-ink-soft">{sees}</span>
                          </span>
                          {busy === u ? <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-label="Signing in" /> : <span className="shrink-0 text-[12.5px] font-medium text-brand-600">Sign in</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>

          <aside className="space-y-3 lg:pt-[52px]">
            <h2 className="text-[13px] font-semibold">Hospital staff with an account</h2>
            {form}
            <div className="card space-y-2 p-4 text-[12.5px] text-ink-soft">
              <p className="font-medium text-ink">How the demo works</p>
              <p>The hospital runs by itself: patients arrive, tests come back, beds are cleaned. Whatever you do as a person comes first, and every action reaches the right screens within seconds.</p>
              <p>Open two roles in two browser windows (for example front office and doctor) to watch one action appear on the other.</p>
            </div>
          </aside>
        </div>

        <p className="mt-10 text-center text-[11.5px] text-ink-faint">Team PGSN · PGSN Soft Tech Private Limited · Hyderabad · Demo data is synthetic</p>
      </div>
    </div>
  );
}
