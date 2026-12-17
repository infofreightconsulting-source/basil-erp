import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { FlaskConical, Pill, Receipt, Stethoscope, ScanLine } from 'lucide-react';
import { papi } from './papi.js';
import { usePatient } from './PatientApp.jsx';
import { Top, Section, Loading, Err, money, when, useData } from './ui.jsx';

export default function Records() {
  const { me } = usePatient();
  const { pid } = useParams();
  const nav = useNavigate();
  const id = Number(pid) || me.members[0]?.id;
  const person = me.members.find((m) => m.id === id);
  const { data, error } = useData(() => papi(`/records/${id}`), [id]);
  const [tab, setTab] = useState('reports');
  const TABS = [['reports', 'Reports', data?.results.length], ['scans', 'Scans', data?.scans?.length], ['meds', 'Medicines', data?.meds.length], ['visits', 'Visits', data?.visits.length], ['bills', 'Bills', data?.bills.length]];
  const show = (k) => tab === k;
  return (
    <div>
      <Top title="Reports and bills" back={!!pid} />
      <div className="space-y-5 px-4 pt-4 lg:px-0">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4">
          {me.members.map((m) => (
            <button key={m.id} onClick={() => nav(`/app/records/${m.id}`, { replace: true })} aria-pressed={m.id === id}
              className={`shrink-0 rounded-full border px-4 py-1.5 text-[14px] font-medium ${m.id === id ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-line bg-white'}`}>{m.name.split(' ')[0]}</button>
          ))}
        </div>
        {error ? <Err error={error} /> : !data ? <Loading /> : (
          <>
            <p className="px-1 text-[13px] text-ink-soft">{person?.name} · {person?.uhid}</p>
            <div className="-mx-4 flex gap-1 overflow-x-auto border-b border-ink-line px-4 lg:mx-0 lg:px-0" role="tablist" aria-label="Record type">
              {TABS.map(([k, l, n]) => (
                <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                  className={`-mb-px shrink-0 border-b-2 px-3 pb-2 pt-1 text-[14px] font-medium ${tab === k ? 'border-brand-600 text-ink' : 'border-transparent text-ink-soft'}`}>
                  {l}{n ? <span className="ml-1 text-[12px] text-ink-faint">{n}</span> : null}
                </button>
              ))}
            </div>
            {show('reports') && <Section title="">
              {data.results.length ? (
                <div className="divide-y divide-ink-line rounded-2xl border border-ink-line bg-white">
                  {data.results.map((r) => (
                    <div key={r.id} className="flex items-center gap-3 px-4 py-3">
                      <FlaskConical className="h-5 w-5 shrink-0 text-brand-600" />
                      <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{r.test_name}</span><span className="text-[12.5px] text-ink-soft">{when(r.resulted_at)} · normal {r.ref_low}–{r.ref_high}</span></span>
                      <span className={`text-right text-[15px] font-semibold num ${r.flag === 'normal' ? 'text-ink' : 'text-sev-high'}`}>{r.value}<span className="block text-[11px] font-normal text-ink-soft">{r.unit}</span></span>
                    </div>
                  ))}
                </div>
              ) : <p className="px-1 text-[14px] text-ink-soft">No reports yet.</p>}
            </Section>}
            {show('scans') && (!data.scans?.length ? <p className="px-1 text-[14px] text-ink-soft">No scans yet.</p> : (
              <Section title="">
                <div className="divide-y divide-ink-line rounded-2xl border border-ink-line bg-white">
                  {data.scans.map((o) => (
                    <div key={o.id} className="flex items-start gap-3 px-4 py-3">
                      <ScanLine className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
                      <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{o.name}</span>
                        <span className="text-[13px] text-ink-soft">{o.status === 'reported' ? (o.withDoctor ? 'The doctor is going through this report with you.' : o.impression) : o.status === 'done' ? 'Scan done. The report comes next.' : `Booked · ${o.room}`}</span>
                        <span className="block text-[12px] text-ink-faint">{when(o.at)}</span></span>
                    </div>
                  ))}
                </div>
              </Section>
            ))}
            {show('meds') && <Section title="">
              {data.meds.length ? (
                <div className="divide-y divide-ink-line rounded-2xl border border-ink-line bg-white">
                  {data.meds.map((m) => (
                    <div key={m.id} className="flex items-center gap-3 px-4 py-3">
                      <Pill className="h-5 w-5 shrink-0 text-brand-600" />
                      <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{m.name} {m.strength}</span><span className="text-[12.5px] text-ink-soft">{m.dose} · {when(m.ordered_at)}</span></span>
                      <span className="text-[12px] text-ink-soft">{m.status === 'dispensed' ? 'Given' : m.status === 'stopped' ? 'Stopped' : 'Pending'}</span>
                    </div>
                  ))}
                </div>
              ) : <p className="px-1 text-[14px] text-ink-soft">No medicines yet.</p>}
            </Section>}
            {show('visits') && <Section title="">
              <div className="divide-y divide-ink-line rounded-2xl border border-ink-line bg-white">
                {data.visits.map((v) => (
                  <div key={v.id} className="flex items-center gap-3 px-4 py-3">
                    <Stethoscope className="h-5 w-5 shrink-0 text-ink-soft" />
                    <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{v.department}</span><span className="text-[12.5px] text-ink-soft">{v.doctor} · {when(v.visit_at)}</span></span>
                  </div>
                ))}
                {!data.visits.length && <p className="px-4 py-3 text-[14px] text-ink-soft">No visits yet.</p>}
              </div>
            </Section>}
            {show('bills') && <Section title="">
              <div className="divide-y divide-ink-line rounded-2xl border border-ink-line bg-white">
                {data.bills.map((b) => (
                  <div key={b.id} className="flex items-center gap-3 px-4 py-3">
                    <Receipt className="h-5 w-5 shrink-0 text-ink-soft" />
                    <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{b.department || 'Hospital'}</span><span className="text-[12.5px] text-ink-soft">{b.bill_no} · {when(b.created_at)}</span></span>
                    <span className="text-right text-[15px] font-semibold num">{money(b.amount)}<span className="block text-[11px] font-normal text-ink-soft">{b.status === 'refunded' ? 'Refunded' : Number(b.paid) >= Number(b.amount) ? 'Paid' : `${money(Number(b.amount) - Number(b.paid))} due`}</span></span>
                  </div>
                ))}
                {!data.bills.length && <p className="px-4 py-3 text-[14px] text-ink-soft">No bills yet.</p>}
              </div>
            </Section>}
          </>
        )}
      </div>
    </div>
  );
}
