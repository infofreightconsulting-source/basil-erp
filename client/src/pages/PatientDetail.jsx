import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine } from 'recharts';
import { api } from '../api.js';
import { SevTag, Loading, Empty } from '../components/Bits.jsx';
import { date, dateTime, time, maskPhone } from '../util.js';

const FLAG = { critical: 'text-sev-critical font-semibold', high: 'text-sev-high font-medium', low: 'text-sev-medium font-medium', normal: '' };

export default function PatientDetail() {
  const { id } = useParams();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { setD(null); api(`/patients/${id}`).then(setD).catch((e) => setErr(e.message)); }, [id]);
  if (err) return <p className="p-8 text-sev-critical">{err}</p>;
  if (!d) return <Loading />;
  const { patient: p, admission: a } = d;
  const vitals = [...d.vitals].reverse().map((v) => ({ ...v, t: time(v.recorded_at) }));
  const latest = {};
  for (const l of d.labs) if (!latest[l.test_code]) latest[l.test_code] = l;
  const series = (code) => d.labs.filter((l) => l.test_code === code).slice(0, 4).reverse();

  return (
    <div className="pb-12">
      <div className="border-b border-ink-line bg-white px-6 py-5">
        <Link to="/patients" className="text-sm text-basil-700 hover:underline">Patients</Link>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{p.name}</h1>
            <p className="mt-1 text-sm text-ink-soft">
              {p.age} years, {p.gender === 'F' ? 'female' : 'male'} · UHID {p.uhid} · {p.abha ? `ABHA ${p.abha}` : 'ABHA not linked'} · {p.blood_group} · speaks {p.language}
            </p>
            <p className="mt-0.5 text-sm text-ink-faint">{p.city} · phone {maskPhone(p.phone)} · {p.insurer ? `${p.insurer} (${p.payer})` : p.payer} · synthetic record</p>
          </div>
          {a && (
            <div className="rounded-lg border border-basil-300 bg-basil-50 px-4 py-3 text-sm">
              <div className="font-medium">{a.ward}, bed {a.bed}</div>
              <div className="text-ink-soft">{a.ip_no} · {a.department} · {a.doctor}</div>
              <div className="text-ink-soft">Admitted {dateTime(a.admitted_at)} for {a.diagnosis.toLowerCase()}</div>
            </div>
          )}
        </div>
      </div>

      <div className="mx-6 mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          {vitals.length > 0 && (
            <section className="panel p-5">
              <h2 className="panel-title">Vitals and early warning score</h2>
              <div className="mt-3 h-56">
                <ResponsiveContainer>
                  <LineChart data={vitals} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke="#E7ECE9" vertical={false} />
                    <XAxis dataKey="t" tick={{ fontSize: 11, fill: '#7C8A85' }} tickLine={false} axisLine={false} />
                    <YAxis yAxisId="hr" tick={{ fontSize: 11, fill: '#7C8A85' }} tickLine={false} axisLine={false} />
                    <YAxis yAxisId="n" orientation="right" domain={[0, 14]} tick={{ fontSize: 11, fill: '#7C8A85' }} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6 }} />
                    <ReferenceLine yAxisId="n" y={5} stroke="#C9801A" strokeDasharray="4 4" />
                    <Line yAxisId="hr" dataKey="hr" name="Heart rate" stroke="#3A67A8" dot={false} strokeWidth={1.6} />
                    <Line yAxisId="hr" dataKey="sbp" name="Systolic BP" stroke="#7C8A85" dot={false} strokeWidth={1.6} />
                    <Line yAxisId="n" dataKey="news2" name="NEWS2" stroke="#C2372F" dot={{ r: 2.5 }} strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-xs text-ink-faint">Red line: NEWS2 score (right axis). Dashed line: score 5, where the AI asks for urgent review.</p>
            </section>
          )}

          <section className="panel overflow-x-auto">
            <h2 className="panel-title px-5 pt-4">Latest lab results</h2>
            {Object.keys(latest).length === 0 ? <Empty>No lab results on file.</Empty> : (
              <table className="mt-2 w-full min-w-[560px] text-sm">
                <thead className="text-left text-xs text-ink-faint"><tr className="border-b border-ink-line">
                  <th className="px-5 py-2 font-medium">Test</th><th className="py-2 font-medium">Latest</th><th className="py-2 font-medium">Normal range</th><th className="py-2 font-medium">Recent trend</th><th className="py-2 pr-5 font-medium">Resulted</th>
                </tr></thead>
                <tbody className="divide-y divide-ink-line">
                  {Object.values(latest).map((l) => (
                    <tr key={l.test_code}>
                      <td className="px-5 py-2">{l.test_name}</td>
                      <td className={`num py-2 ${FLAG[l.flag]}`}>{l.value} <span className="text-xs font-normal text-ink-faint">{l.unit}</span></td>
                      <td className="num py-2 text-ink-faint">{l.ref_low}–{l.ref_high}</td>
                      <td className="num py-2 text-ink-soft">{series(l.test_code).map((s) => s.value).join(' → ')}</td>
                      <td className="py-2 pr-5 text-ink-faint">{dateTime(l.resulted_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>

        <div className="space-y-5">
          <section className="panel">
            <h2 className="panel-title px-5 pt-4">AI alerts for this patient</h2>
            {d.alerts.length === 0 ? <Empty>No alerts.</Empty> : (
              <ul className="mt-2 divide-y divide-ink-line">
                {d.alerts.map((x) => (
                  <li key={x.id} className="px-5 py-2.5">
                    <div className="flex justify-between gap-2"><SevTag severity={x.severity} /><span className="text-xs text-ink-faint">{x.status} · {dateTime(x.created_at)}</span></div>
                    <p className="mt-0.5 text-sm">{x.title}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="panel">
            <h2 className="panel-title px-5 pt-4">History</h2>
            <ul className="mt-2 divide-y divide-ink-line text-sm">
              {d.admissions.map((x) => <li key={x.ip_no} className="px-5 py-2"><span className="font-medium">Admitted</span> {date(x.admitted_at)}–{date(x.discharged_at)} · {x.department} · <span className="text-ink-soft">{x.diagnosis}</span></li>)}
              {d.er.map((x, i) => <li key={`er${i}`} className="px-5 py-2"><span className="font-medium">Emergency</span> {dateTime(x.arrived_at)} · {x.complaint} · triage {x.triage}</li>)}
              {d.visits.map((x, i) => <li key={`v${i}`} className="px-5 py-2"><span className="font-medium">Outpatient</span> {dateTime(x.visit_at)} · {x.department} · {x.doctor}</li>)}
              {!d.admissions.length && !d.er.length && !d.visits.length && <li className="px-5 py-4 text-ink-faint">No earlier visits.</li>}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
