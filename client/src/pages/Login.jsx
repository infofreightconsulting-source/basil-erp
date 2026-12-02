import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth, homeFor } from '../auth.jsx';

const DEMO = [
  ['ceo', 'Chief Executive Officer'],
  ['cfo', 'Chief Financial Officer'],
  ['coo', 'Chief Operating Officer'],
  ['md', 'Medical Director'],
  ['cio', 'Chief Information Officer'],
  ['doctor', 'Consultant Cardiologist'],
  ['nurse', 'ICU Nurse In-charge'],
  ['security', 'Security Supervisor'],
  ['reception', 'Front Office'],
  ['admin', 'System Administrator'],
];
const DEMO_PASSWORD = 'Basil@2026';

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const go = async (u, p) => {
    setBusy(true);
    setError('');
    try {
      const user = await login(u, p);
      nav(homeFor(user.modules), { replace: true });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-full lg:grid-cols-[1.1fr_1fr]">
      <section className="relative flex flex-col justify-between overflow-hidden bg-basil-900 px-10 py-10 text-white">
        <div className="text-2xl font-semibold tracking-tight">Basil</div>
        <div className="max-w-lg py-16">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">The hospital, watched every second.</h1>
          <p className="mt-5 text-lg leading-relaxed text-basil-100/85">
            One system for every patient, bed, theatre, bill and door. An AI reads each event as it happens and tells the right person what needs attention. People decide.
          </p>
        </div>
        <svg viewBox="0 0 600 60" className="absolute bottom-24 left-0 w-full opacity-40" aria-hidden="true">
          <path d="M0 40 H170 l10 -6 l8 14 l12 -44 l12 52 l10 -16 H360 l10 -6 l8 14 l12 -44 l12 52 l10 -16 H600" fill="none" stroke="#9CC7AE" strokeWidth="2" />
        </svg>
        <p className="text-xs text-basil-300">Team PGSN · PGSN Soft Tech Private Limited · Hyderabad</p>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md">
          <h2 className="text-xl font-semibold">Sign in</h2>
          <form className="mt-6 space-y-3" onSubmit={(e) => { e.preventDefault(); go(username, password); }}>
            <label className="block text-sm">
              <span className="text-ink-soft">Username</span>
              <input className="input mt-1" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus />
            </label>
            <label className="block text-sm">
              <span className="text-ink-soft">Password</span>
              <input className="input mt-1" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </label>
            {error && <p className="text-sm text-sev-critical" role="alert">{error}</p>}
            <button className="btn btn-primary w-full justify-center py-2.5" disabled={busy || !username || !password}>Sign in</button>
          </form>

          <div className="mt-10">
            <p className="text-sm font-medium">Demo sign-in</p>
            <p className="mt-1 text-xs text-ink-faint">Each role sees only what it is allowed to see. Password for all: {DEMO_PASSWORD}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {DEMO.map(([u, label]) => (
                <button key={u} onClick={() => go(u, DEMO_PASSWORD)} disabled={busy}
                  className="rounded-md border border-ink-line bg-white px-3 py-2 text-left text-sm hover:border-basil-600">
                  <span className="block font-medium">{label}</span>
                  <span className="block text-xs text-ink-faint">{u}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
