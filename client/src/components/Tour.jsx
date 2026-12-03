import { createContext, useContext, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';

// The guided tour: one plain sentence per stop, with Next and Back. Stops a role cannot open are skipped.
const STOPS = [
  { module: 'home', path: () => '/home', title: 'Your home screen', text: 'Basil watches the whole hospital every second. Each role gets its own home screen: the CEO sees how the hospital is doing, a doctor sees her patients, security sees the doors.' },
  { module: 'briefing', path: () => '/briefing', title: 'The morning briefing', text: 'Every morning the AI briefs leadership: what happened yesterday, what is happening now, and what needs attention. Press “Play briefing”.' },
  { module: 'command', path: () => '/command', title: 'The whole hospital, live', text: 'Every bed (each small square), every theatre, every rupee billed today. The Live marker at the top counts every event as it happens anywhere in the hospital.' },
  { module: 'alerts', path: () => '/alerts', title: 'What the AI found', text: 'Open the top alert. Each one says what happened, why it matters and what to do, and names who it was sent to. If nobody responds in time, it moves up to the next person.' },
  { module: 'patients', path: (ctx) => (ctx.patientId ? `/patients/${ctx.patientId}` : '/patients'), title: 'The patient behind the alert', text: 'Here is the patient the AI flagged: the readings it spotted, before anyone opened the report. Every record opened is logged.' },
  { module: 'access', path: () => '/access', title: 'Doors and security', text: 'Who can enter each area depends on their role. Every door opening is recorded, and the AI flags anything unusual to Security.' },
  { module: 'home', path: () => '/home', title: 'That is the tour', text: 'Sign out and sign in as the cardiologist or the CFO: each role sees only its own work. That is how Basil avoids flooding people with alerts.' },
];

const TourCtx = createContext(null);
export const useTour = () => useContext(TourCtx);

export function TourProvider({ children }) {
  const { me } = useAuth();
  const nav = useNavigate();
  const [step, setStep] = useState(-1);
  const [ctx, setCtx] = useState({});
  const stops = STOPS.filter((s) => me?.user.modules.includes(s.module));
  const go = (i, c = ctx) => {
    if (i < 0 || i >= stops.length) { setStep(-1); return; }
    setStep(i);
    nav(stops[i].path(c));
  };
  const start = (c = {}) => { setCtx(c); go(0, c); };
  const stop = stops[step];
  return (
    <TourCtx.Provider value={{ start, active: step >= 0 }}>
      {children}
      {stop && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t-4 border-brand-600 bg-white shadow-pop md:left-[248px]" role="dialog" aria-label="Guided tour">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-3 px-6 py-4">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-brand-700">Guided tour · step {step + 1} of {stops.length}</div>
              <div className="mt-0.5 text-[15px] font-semibold">{stop.title}</div>
              <p className="mt-0.5 max-w-3xl text-[14px] leading-snug text-ink-soft">{stop.text}</p>
            </div>
            <div className="flex items-center gap-2">
              {step < stops.length - 1 && <button className="btn btn-ghost" onClick={() => setStep(-1)}>Skip</button>}
              {step > 0 && <button className="btn btn-line" onClick={() => go(step - 1)}>Back</button>}
              <button className="btn btn-primary px-6" onClick={() => go(step + 1)} autoFocus>{step === stops.length - 1 ? 'Finish' : 'Next'}</button>
            </div>
          </div>
        </div>
      )}
    </TourCtx.Provider>
  );
}
