import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine, Legend } from 'recharts';
import { FlaskConical, Activity, Stethoscope, History, BellRing, UserRound } from 'lucide-react';
import { SevTag, StatusTag, Empty } from './Bits.jsx';
import { date, dateTime, time } from '../util.js';

const FLAG = {
  critical: ['Critical', 'text-sev-critical font-semibold', 'bg-[#FDECEE] text-sev-critical'],
  high: ['High', 'text-sev-high font-semibold', 'bg-[#FFF3E0] text-sev-high'],
  low: ['Low', 'text-sev-medium font-semibold', 'bg-blue-50 text-sev-medium'],
  normal: ['Normal', '', 'bg-[#E9F6EC] text-sev-ok'],
};

function Spark({ values }) {
  if (values.length < 3) return <span className="text-xs text-ink-faint">—</span>;
  const w = 72, h = 22, min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - ((v - min) / span) * (h - 4) - 2}`).join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Trend: ${values.join(', ')}`}>
      <polyline points={pts} fill="none" stroke="#2563EB" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

// Latest result per test with the one before it, the normal range and a small trend line.
export function LabTable({ labs }) {
  const byTest = new Map();
  for (const l of labs) (byTest.get(l.test_code) || byTest.set(l.test_code, []).get(l.test_code)).push(l);
  if (!byTest.size) return <Empty>No lab results on file.</Empty>;
  return (
    <div className="overflow-x-auto rounded-xl border border-ink-line">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="table-head bg-brand-50"><tr><th>Test</th><th>Previous</th><th>Latest</th><th>Unit</th><th>Normal range</th><th>Status</th><th>Trend</th><th>Tested</th></tr></thead>
        <tbody className="divide-y divide-ink-line">
          {[...byTest.values()].map((list) => {
            const [latest, prev] = list;
            const [label, cls, pill] = FLAG[latest.flag] || FLAG.normal;
            return (
              <tr key={latest.test_code}>
                <td className="px-4 py-2.5 font-medium">{latest.test_name}</td>
                <td className="num px-4 py-2.5 text-ink-soft">{prev ? prev.value : '—'}</td>
                <td className={`num px-4 py-2.5 ${cls}`}>{latest.value}</td>
                <td className="px-4 py-2.5 text-ink-soft">{latest.unit || '—'}</td>
                <td className="num px-4 py-2.5 text-ink-soft">{latest.ref_low}–{latest.ref_high}</td>
                <td className="px-4 py-2.5"><span className={`chip ${pill}`}>{label}</span></td>
                <td className="px-4 py-2.5"><Spark values={list.slice(0, 6).reverse().map((x) => Number(x.value))} /></td>
                <td className="whitespace-nowrap px-4 py-2.5 text-ink-soft">{dateTime(latest.resulted_at)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function VitalsChart({ vitals }) {
  if (vitals.length < 2) return null;
  const data = [...vitals].reverse().map((v) => ({ ...v, t: time(v.recorded_at) }));
  return (
    <div className="h-60">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid stroke="#E5EDF9" vertical={false} />
          <XAxis dataKey="t" tick={{ fontSize: 12, fill: '#475C7A' }} tickLine={false} axisLine={false} />
          <YAxis yAxisId="hr" tick={{ fontSize: 12, fill: '#475C7A' }} tickLine={false} axisLine={false} label={{ value: 'Heart rate / BP', angle: -90, position: 'insideLeft', fill: '#475C7A', fontSize: 12, dx: 14 }} />
          <YAxis yAxisId="n" orientation="right" domain={[0, 14]} tick={{ fontSize: 12, fill: '#475C7A' }} tickLine={false} axisLine={false} label={{ value: 'Warning score', angle: 90, position: 'insideRight', fill: '#475C7A', fontSize: 12 }} />
          <Tooltip contentStyle={{ fontSize: 13, borderRadius: 10, borderColor: '#D5E2F5' }} />
          <Legend wrapperStyle={{ fontSize: 13 }} />
          <ReferenceLine yAxisId="n" y={5} stroke="#F59E0B" strokeDasharray="4 4" />
          <Line yAxisId="hr" dataKey="hr" name="Heart rate" stroke="#2563EB" dot={false} strokeWidth={2} />
          <Line yAxisId="hr" dataKey="sbp" name="Systolic BP" stroke="#94A3B8" dot={false} strokeWidth={2} />
          <Line yAxisId="n" dataKey="news2" name="Early warning score (NEWS2)" stroke="#DC2626" dot={{ r: 2.5 }} strokeWidth={2.2} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function Field({ label, value }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-ink-soft">{label}</dt>
      <dd className="mt-0.5 break-words text-[13.5px]">{value || <span className="text-ink-faint">Not recorded</span>}</dd>
    </div>
  );
}

function Block({ icon: Icon, title, children }) {
  return (
    <div className="rounded-card border border-ink-line bg-white p-4">
      <h4 className="mb-2.5 flex items-center gap-2 text-[14px] font-semibold"><Icon className="h-4 w-4 text-ink-soft" strokeWidth={1.8} aria-hidden />{title}</h4>
      {children}
    </div>
  );
}

const midSentence = (t) => t.split(' ').map((w, i) => (i === 0 && !/^[A-Z0-9-]{2,}$/.test(w) ? w.toLowerCase() : /^[A-Z0-9-]{2,}$/.test(w) ? w : w.toLowerCase())).join(' ');
export function PatientInfo({ data }) {
  const { patient: p, admission: a } = data;
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
      <Field label="Name" value={p.name} />
      <Field label="UHID" value={p.uhid} />
      <Field label="ABHA ID" value={p.abha || 'Not linked'} />
      <Field label="Age and gender" value={`${p.age} years, ${p.gender === 'F' ? 'female' : 'male'}`} />
      <Field label="Blood group" value={p.blood_group} />
      <Field label="Preferred language" value={p.language} />
      <Field label="Contact number" value={p.phone} />
      <Field label="Payer / insurance" value={p.insurer ? `${p.insurer} (${p.payer})` : p.payer} />
      <Field label="Department" value={a?.department} />
      <Field label="Ward and bed" value={a ? `${a.ward}, bed ${a.bed}` : 'Not admitted now'} />
      <Field label="Treating doctor" value={a?.doctor} />
      <Field label="Admission" value={a ? `${a.ip_no}, admitted ${dateTime(a.admitted_at)} for ${midSentence(a.diagnosis)}` : null} />
    </dl>
  );
}

export function History_({ data }) {
  const items = [
    ...data.admissions.map((x) => ({ at: x.admitted_at, kind: 'Admission', text: `${x.department} · ${x.doctor} · ${x.diagnosis} (discharged ${date(x.discharged_at)})` })),
    ...data.er.map((x) => ({ at: x.arrived_at, kind: 'Emergency', text: `${x.complaint} · triage ${x.triage}` })),
    ...data.visits.map((x) => ({ at: x.visit_at, kind: 'Outpatient visit', text: `${x.department} · ${x.doctor}` })),
  ];
  if (data.admission) items.push({ at: data.admission.admitted_at, kind: 'Current admission', text: `${data.admission.department} · ${data.admission.doctor} · ${data.admission.diagnosis}` });
  items.sort((x, y) => new Date(y.at) - new Date(x.at));
  if (!items.length) return <Empty>No earlier visits on file.</Empty>;
  return (
    <ol className="relative space-y-3 border-l-2 border-brand-100 pl-5">
      {items.map((it, i) => (
        <li key={i} className="relative">
          <span className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-brand-600" aria-hidden />
          <div className="text-xs text-ink-faint">{dateTime(it.at)}</div>
          <div className="text-[14px]"><span className="font-semibold">{it.kind}</span> · {it.text}</div>
        </li>
      ))}
    </ol>
  );
}

export function PatientAlerts({ alerts, currentIds = [] }) {
  if (!alerts.length) return <Empty>No AI alerts for this patient.</Empty>;
  return (
    <ul className="divide-y divide-ink-line">
      {alerts.map((x) => {
        const current = currentIds.includes(x.id);
        return (
          <li key={x.id} className={`py-3 ${current ? '-mx-3 rounded-lg bg-brand-50 px-3' : ''}`}>
            <div className="flex flex-wrap items-center gap-2">
              <SevTag severity={x.severity} /><StatusTag status={x.status} />
              {current && <span className="chip bg-brand-600 text-white">This alert</span>}
              <span className="ml-auto text-xs text-ink-faint">Raised {dateTime(x.created_at)}</span>
            </div>
            <p className="mt-1 text-[14px] font-medium">{x.title}</p>
            {(x.closed_at || x.outcome_note) && (
              <p className="mt-0.5 text-sm text-ink-soft">
                {x.closed_at ? `${x.status === 'dismissed' ? 'Marked not useful' : 'Resolved'} ${dateTime(x.closed_at)}${x.closed_by ? ` by ${x.closed_by}` : ''}. ` : ''}
                {x.outcome_note ? `Recorded outcome: ${x.outcome_note}.` : ''}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// The whole report: same component inside alert cards and on the patient page, so both always match.
export default function PatientReport({ data, currentAlertIds = [] }) {
  return (
    <div className="space-y-4">
      <Block icon={UserRound} title="Patient information"><PatientInfo data={data} /></Block>
      <Block icon={FlaskConical} title="Laboratory report"><LabTable labs={data.labs} /></Block>
      {data.vitals.length > 1 && <Block icon={Activity} title="Vitals and early warning score"><VitalsChart vitals={data.vitals} /></Block>}
      <Block icon={Stethoscope} title="Treatment and actions taken">
        {data.treatments?.length ? null : <p className="text-[14px] text-ink-soft">No treatment or intervention details recorded. Medicines and orders are recorded once the pharmacy and orders modules are built.</p>}
      </Block>
      <Block icon={History} title="Patient history"><History_ data={data} /></Block>
      <Block icon={BellRing} title="AI alerts for this patient"><PatientAlerts alerts={data.alerts} currentIds={currentAlertIds} /></Block>
    </div>
  );
}


