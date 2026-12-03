import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, BedDouble } from 'lucide-react';
import { getPatientReport } from '../api.js';
import { Loading, ErrorState } from '../components/Bits.jsx';
import PatientReport from '../components/PatientReport.jsx';
import { dateTime, initials } from '../util.js';

export default function PatientDetail() {
  const { id } = useParams();
  const { state } = useLocation();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const load = () => { setErr(''); setD(null); getPatientReport(Number(id), { fresh: true }).then(setD).catch((e) => setErr(e.message)); };
  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const back = state?.from === '/alerts' ? ['/alerts', 'Back to alerts'] : state?.from === '/home' ? ['/home', 'Back to Start here'] : ['/patients', 'Back to patients'];
  if (err) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={4} />;
  const { patient: p, admission: a } = d;
  return (
    <div className="space-y-6">
      <Link to={back[0]} className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />{back[1]}</Link>
      <div className="card card-pad flex flex-wrap items-center gap-5">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-brand-600 font-display text-lg font-semibold text-white" aria-hidden>{initials(p.name)}</span>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-[28px] font-semibold leading-tight">{p.name}</h1>
          <p className="mt-1 text-[15px] text-ink-soft">{p.age} years, {p.gender === 'F' ? 'female' : 'male'} · UHID {p.uhid} · ABHA {p.abha || 'not linked'} · synthetic record</p>
        </div>
        {a && (
          <div className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm">
            <div className="flex items-center gap-2 font-semibold"><BedDouble className="h-4 w-4 text-brand-600" aria-hidden />{a.ward}, bed {a.bed}</div>
            <div className="mt-0.5 text-ink-soft">{a.department} · {a.doctor}</div>
            <div className="text-ink-soft">Admitted {dateTime(a.admitted_at)}</div>
          </div>
        )}
      </div>
      <PatientReport data={d} />
    </div>
  );
}
