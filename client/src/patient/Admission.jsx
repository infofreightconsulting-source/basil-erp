import { Link, useParams } from 'react-router-dom';
import { Check, BedDouble, Stethoscope, ShieldCheck, UserPlus, Clock } from 'lucide-react';
import { papi } from './papi.js';
import { Top, Section, Card, Loading, Err, money, when, useData } from './ui.jsx';

// What a family member sees while someone is in hospital: where they are, how they are, the bill so far,
// and how close the discharge is. Clinical detail stays with the doctors.
export default function Admission() {
  const { id } = useParams();
  const { data: a, error } = useData(() => papi(`/admissions/${id}`), [id], { every: 15000 });
  if (error) return <><Top title="Hospital stay" /><Err error={error} /></>;
  if (!a) return <><Top title="Hospital stay" /><Loading /></>;
  return (
    <div>
      <Top title="Hospital stay" />
      <div className="space-y-5 px-4 pt-4 lg:px-0">
        <Card>
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700"><BedDouble className="h-5 w-5" /></span>
            <div className="min-w-0">
              <p className="text-[18px] font-semibold">{a.name}</p>
              <p className="text-[14px] text-ink-soft">{a.ward}, bed {a.bed}</p>
              <p className="text-[13px] text-ink-faint">Admitted {when(a.admittedAt)} · {a.uhid}</p>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2 border-t border-ink-line pt-3 text-[14px]"><Stethoscope className="h-4 w-4 text-ink-soft" />{a.doctor}, {a.department}</div>
          {a.condition && <p className="mt-2 text-[14px]"><span className="text-ink-soft">Latest check: </span><span className="font-medium">{a.condition}</span>{a.checkedAt && <span className="text-ink-faint"> · {when(a.checkedAt)}</span>}</p>}
        </Card>

        <Section title="Towards going home">
          <Card>
            <ol className="space-y-3">
              {a.stages.map((s, i) => (
                <li key={s} className="flex items-center gap-3">
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold ${i < a.stage || (i === a.stage && a.stage === 4) ? 'bg-sev-ok text-white' : i === a.stage ? 'bg-brand-600 text-white' : 'bg-surface-sel text-ink-faint'}`}>
                    {i < a.stage || (i === a.stage && a.stage === 4) ? <Check className="h-4 w-4" /> : i + 1}
                  </span>
                  <span className={`text-[15px] ${i === a.stage ? 'font-semibold' : i < a.stage ? 'text-ink' : 'text-ink-faint'}`}>{s}</span>
                </li>
              ))}
            </ol>
          </Card>
        </Section>

        <Section title="Another specialist">
          <Card className="space-y-3">
            {a.requests.length ? a.requests.map((r) => (
              <div key={r.id} className="flex items-start justify-between gap-3 text-[14px]">
                <span><span className="block font-medium">{r.department}</span><span className="text-[12.5px] text-ink-soft">{r.status === 'requested' ? `Asked ${when(r.created_at)} · waiting for the treating doctor` : `${r.decided_by}: ${r.decision_note || (r.status === 'accepted' ? 'arranged' : 'not needed now')}`}</span></span>
                <span className={`chip ${r.status === 'accepted' ? 'bg-[#EAF6EC] text-sev-ok' : 'bg-surface-side text-ink-soft'}`}>{r.status === 'requested' ? 'Waiting' : r.status === 'accepted' ? 'Arranged' : 'Declined'}</span>
              </div>
            )) : <p className="text-[14px] text-ink-soft">Want another doctor’s opinion? The request goes to {a.doctor}, who arranges a bedside visit.</p>}
            {a.status === 'admitted' && <Link to={`/app/book?for=${a.patientId}`} className="flex h-10 items-center justify-center gap-2 rounded-xl border border-ink-line text-[14px] font-medium"><UserPlus className="h-4 w-4" />Ask for a specialist</Link>}
          </Card>
        </Section>

        {a.updates.length > 0 && (
          <Section title="Care updates">
            <Card className="space-y-3">
              {a.updates.map((u, i) => (
                <div key={i} className="text-[14px]"><p className="font-medium">{u.title}</p><p className="text-ink-soft">{u.body}</p><p className="text-[12px] text-ink-faint">{when(u.created_at)}</p></div>
              ))}
            </Card>
          </Section>
        )}

        <Section title="Bill">
          <Card>
            {a.bill ? (
              <p className="text-[15px]">Final bill {a.bill.no}: <span className="font-semibold">{money(a.bill.amount)}</span> · {Number(a.bill.paid) >= Number(a.bill.amount) ? 'settled' : `${money(Number(a.bill.amount) - Number(a.bill.paid))} to pay`}</p>
            ) : a.estimate ? (
              <p className="text-[15px]">So far, about <span className="font-semibold">{money(a.estimate.total)}</span> for {a.estimate.days} {a.estimate.days === 1 ? 'day' : 'days'}. It updates as care continues.</p>
            ) : <p className="text-[15px] text-ink-soft">The bill will appear here.</p>}
            {a.payer !== 'cash' && a.insurer && <p className="mt-2 flex items-center gap-2 text-[13.5px] text-ink-soft"><ShieldCheck className="h-4 w-4" />Covered by {a.insurer}. The hospital’s insurance desk handles the approval.</p>}
          </Card>
        </Section>

        <Section title="Visiting">
          <Card><p className="flex gap-2 text-[14px] text-ink-soft"><Clock className="mt-0.5 h-4 w-4 shrink-0" />{a.visiting}</p></Card>
        </Section>
      </div>
    </div>
  );
}
