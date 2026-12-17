import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { Home as HomeIcon, CalendarPlus, FileText, MessageCircle, UserRound } from 'lucide-react';
import { papi, getPToken, setPToken, closePatientSocket, patientSocket } from './papi.js';
import { BigButton, LineButton, DemoNote } from './ui.jsx';
import Home from './Home.jsx';
import Book from './Book.jsx';
import Visit from './Visit.jsx';
import Records from './Records.jsx';
import Admission from './Admission.jsx';
import Inbox from './Inbox.jsx';
import Me, { AddMember } from './Me.jsx';
import Receipt from './Receipt.jsx';

const Ctx = createContext(null);
export const usePatient = () => useContext(Ctx);

export default function PatientApp() {
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(!!getPToken());
  const refresh = useCallback(async () => {
    if (!getPToken()) { setMe(null); setLoading(false); return; }
    try { setMe(await papi('/me')); } catch { setMe(null); } finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!me) return undefined;
    const s = patientSocket();
    const on = () => refresh();
    s?.on('inbox', on);
    return () => s?.off('inbox', on);
  }, [me, refresh]);
  const signOut = () => { setPToken(null); closePatientSocket(); setMe(null); };

  return (
    <div className="min-h-full bg-surface-app">
      <div className={`mx-auto min-h-full max-w-md bg-surface-app pb-24 ${me?.members.length ? 'lg:grid lg:max-w-5xl lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10 lg:px-8 lg:pb-12' : ''}`}>
        {loading ? <div className="grid h-[60vh] place-items-center text-ink-soft">Opening…</div>
          : !me ? <SignIn onDone={refresh} />
            : !me.members.length ? <Welcome me={me} onDone={refresh} />
              : (
                <Ctx.Provider value={{ me, refresh, signOut }}>
                  <SideNav me={me} />
                  <main className="min-w-0 lg:max-w-2xl lg:pt-4">
                  <Routes>
                    <Route path="/app" element={<Home />} />
                    <Route path="/app/book" element={<Book />} />
                    <Route path="/app/visit/:id" element={<Visit />} />
                    <Route path="/app/records" element={<Records />} />
                    <Route path="/app/records/:pid" element={<Records />} />
                    <Route path="/app/admission/:id" element={<Admission />} />
                    <Route path="/app/messages" element={<Inbox />} />
                    <Route path="/app/me" element={<Me />} />
                    <Route path="/app/receipt/:id" element={<Receipt />} />
                    <Route path="*" element={<Navigate to="/app" replace />} />
                  </Routes>
                  </main>
                  <Tabs unread={me.unread} />
                </Ctx.Provider>
              )}
      </div>
    </div>
  );
}

const TABS = [['/app', 'Home', HomeIcon, true], ['/app/book', 'Book', CalendarPlus], ['/app/records', 'Records', FileText], ['/app/messages', 'Messages', MessageCircle], ['/app/me', 'Family', UserRound]];

// On a laptop or tablet the same app gets a side menu instead of the bottom tabs.
function SideNav({ me }) {
  return (
    <aside className="hidden lg:block">
      <div className="sticky top-6 space-y-6 pt-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-[18px] font-semibold text-white">B</span>
          <span><span className="block text-[15px] font-semibold">{me.hospital?.name}</span><span className="text-[12px] text-ink-soft">Patient app</span></span>
        </div>
        <nav className="space-y-0.5" aria-label="Patient app">
          {TABS.map(([to, label, Icon, end]) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `flex h-10 items-center gap-3 rounded-lg px-3 text-[14.5px] font-medium ${isActive ? 'bg-brand-100 text-brand-700' : 'text-ink hover:bg-surface-hover'}`}>
              <Icon className="h-[18px] w-[18px]" aria-hidden />{label}
              {label === 'Messages' && me.unread > 0 && <span className="ml-auto rounded-full bg-sev-critical px-1.5 text-[11px] text-white">{me.unread}</span>}
            </NavLink>
          ))}
        </nav>
        <a href="tel:108" className="block rounded-xl border border-sev-critical/30 p-3 text-[13px]"><span className="block font-semibold text-sev-critical">Emergency</span>Call 108 for an ambulance</a>
      </div>
    </aside>
  );
}

function Tabs({ unread }) {
  const tabs = TABS;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-ink-line bg-white/95 backdrop-blur lg:hidden" aria-label="Patient app tabs">
      <div className="mx-auto grid max-w-md grid-cols-5 px-1 pb-[env(safe-area-inset-bottom)]">
        {tabs.map(([to, label, Icon, end]) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `relative flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${isActive ? 'text-brand-600' : 'text-ink-soft'}`}>
            <Icon className="h-[22px] w-[22px]" aria-hidden />
            {label}
            {label === 'Messages' && unread > 0 && <span className="absolute right-[22%] top-2 min-w-[16px] rounded-full bg-sev-critical px-1 text-center text-[10px] leading-4 text-white">{unread}</span>}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

function SignIn({ onDone }) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (e) => {
    e?.preventDefault();
    setErr(''); setBusy(true);
    try { setSent(await papi('/otp', { method: 'POST', body: { phone } })); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  // /app?demo=1 (used by the staff journey screen) signs straight in as the demo family. The server only
  // returns a code to the screen in demo mode, so this does nothing in a real hospital.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('demo') !== '1') return;
    (async () => {
      try {
        const o = await papi('/otp', { method: 'POST', body: { phone: '9000000001' } });
        if (!o.demoCode) return;
        const r = await papi('/verify', { method: 'POST', body: { phone: '9000000001', code: o.demoCode } });
        setPToken(r.token);
        window.history.replaceState(null, '', '/app');
        await onDone();
      } catch { /* fall back to the normal sign-in */ }
    })();
  }, [onDone]);
  const verify = async (e) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      const r = await papi('/verify', { method: 'POST', body: { phone, code } });
      setPToken(r.token);
      await onDone();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <div className="flex min-h-[100vh] flex-col justify-center px-6">
      <div className="mb-10">
        <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-[26px] font-semibold text-white">B</div>
        <h1 className="text-[28px] font-semibold leading-tight">Your hospital,<br />on your phone</h1>
        <p className="mt-2 text-[15px] text-ink-soft">Book a token, wait at home, and get prescriptions, reports and bills here.</p>
      </div>
      {!sent ? (
        <form onSubmit={send} className="space-y-3">
          <label htmlFor="p-phone" className="text-[13px] font-medium text-ink-soft">Mobile number</label>
          <div className="flex h-12 items-center rounded-xl border border-ink-line bg-white px-3 focus-within:border-brand-600">
            <span className="mr-2 text-[16px] text-ink-soft">+91</span>
            <input id="p-phone" inputMode="numeric" autoComplete="tel-national" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} className="h-full flex-1 bg-transparent text-[17px] outline-none" placeholder="10-digit number" />
          </div>
          {err && <p className="text-[13px] text-sev-critical">{err}</p>}
          <BigButton disabled={phone.length !== 10 || busy}>Send code</BigButton>
          <button type="button" onClick={() => setPhone('9000000001')} className="w-full py-2 text-[13px] text-brand-600">Use the demo family (Srinivas and his mother)</button>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-3">
          <label htmlFor="p-otp" className="text-[13px] font-medium text-ink-soft">Enter the 6-digit code sent to +91 {phone}</label>
          <input id="p-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className="h-12 w-full rounded-xl border border-ink-line bg-white px-3 text-center text-[22px] tracking-[0.4em] outline-none focus:border-brand-600" />
          {sent.demoCode && <DemoNote>Demo: no SMS is sent. Your code is <button type="button" className="font-semibold text-brand-600" onClick={() => setCode(sent.demoCode)}>{sent.demoCode}</button> (tap to fill).</DemoNote>}
          {err && <p className="text-[13px] text-sev-critical">{err}</p>}
          <BigButton disabled={code.length !== 6 || busy}>Continue</BigButton>
          <LineButton type="button" onClick={() => { setSent(null); setCode(''); }}>Change number</LineButton>
        </form>
      )}
    </div>
  );
}

// First sign-in: link the records the hospital already has for this number, or create one.
function Welcome({ me, onDone }) {
  const [adding, setAdding] = useState(!me.linkable.length);
  const link = async (id) => { await papi('/members/link', { method: 'POST', body: { patientId: id, relation: 'Self' } }); await onDone(); };
  return (
    <div className="px-5 pt-10">
      <h1 className="text-[24px] font-semibold">Welcome</h1>
      {me.linkable.length > 0 && !adding && (
        <div className="mt-4 space-y-3">
          <p className="text-[15px] text-ink-soft">The hospital already has records with this number. Which one is you?</p>
          {me.linkable.map((p) => (
            <button key={p.id} onClick={() => link(p.id)} className="flex w-full items-center justify-between rounded-2xl border border-ink-line bg-white p-4 text-left hover:bg-surface-hover">
              <span><span className="block text-[16px] font-semibold">{p.name}</span><span className="text-[13px] text-ink-soft">{p.age} years · {p.uhid}</span></span>
              <span className="text-[14px] font-medium text-brand-600">This is me</span>
            </button>
          ))}
          <LineButton onClick={() => setAdding(true)}>None of these — create my record</LineButton>
        </div>
      )}
      {adding && <div className="mt-4"><p className="mb-4 text-[15px] text-ink-soft">Tell us about yourself. This creates your hospital ID, the same one the front desk uses.</p><AddMember self onDone={onDone} /></div>}
    </div>
  );
}

export function useGo() { return useNavigate(); }
