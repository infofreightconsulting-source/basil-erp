import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAutoRefresh } from '../components/live.js';
import { useTour } from '../components/Tour.jsx';
import { SevTag, Loading } from '../components/Bits.jsx';
import { crore, fmtNum, ago } from '../util.js';

export default function Home() {
  const { me } = useAuth();
  const tour = useTour();
  const [d, setD] = useState(null);
  useAutoRefresh(async () => setD(await api('/home')), 20000, ['alert']);
  if (!d) return <Loading />;
  const first = me.user.name.replace(/^Dr\.\s*/, '').split(' ')[0];

  return (
    <div className="mx-auto max-w-4xl px-6 pb-32 pt-10">
      <h1 className="text-3xl font-semibold tracking-tight">{d.greeting}, {first}.</h1>
      <p className="mt-2 text-lg text-ink-soft">
        {d.needs.length
          ? `${d.needs.length === 1 ? 'This is the one thing' : `These are the ${d.needs.length} things`} at ${d.hospital} that matter most right now.`
          : `Nothing needs you right now at ${d.hospital}.`}
      </p>

      {!tour.active && (
        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-lg border border-basil-300 bg-basil-100 px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="font-semibold">New to Basil? Take the 2-minute guided tour.</div>
            <div className="text-sm text-ink-soft">It walks you through each screen with one sentence at each stop.</div>
          </div>
          <button className="btn btn-primary px-5 py-2.5" onClick={() => tour.start({ patientId: d.tourPatientId })}>Start the tour</button>
        </div>
      )}

      <ol className="mt-8 space-y-4">
        {d.needs.map((a, i) => (
          <li key={a.id} className="panel flex gap-4 p-5">
            <span className="num grid h-8 w-8 shrink-0 place-items-center rounded-full bg-basil-900 text-sm font-semibold text-white">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-3 text-xs text-ink-faint"><SevTag severity={a.severity} /><span>{ago(a.created_at)}</span></div>
              <p className="mt-1 text-lg font-medium leading-snug">{a.title}</p>
              {a.why && <p className="mt-1 text-[15px] text-ink-soft">{a.why}</p>}
              {a.action && <p className="mt-2 text-[15px]"><span className="font-medium">What to do: </span>{a.action}</p>}
            </div>
          </li>
        ))}
      </ol>
      {d.openCount > d.needs.length && me.user.modules.includes('alerts') && (
        <Link to="/alerts" className="mt-4 inline-block text-basil-700 hover:underline">The AI is tracking {d.openCount} open items in total. See them all</Link>
      )}

      <div className="mt-10 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-ink-line bg-ink-line sm:grid-cols-4">
        {d.facts.map((f) => (
          <div key={f.label} className="bg-white px-4 py-4">
            <div className="num text-2xl font-semibold">{f.money ? crore(f.value) : fmtNum(f.value)}</div>
            <div className="mt-1 text-sm text-ink-soft">{f.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
