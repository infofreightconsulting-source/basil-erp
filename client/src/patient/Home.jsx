import { Link } from 'react-router-dom';
import { CalendarPlus, FileText, BedDouble, ChevronRight, Phone } from 'lucide-react';
import { usePatient } from './PatientApp.jsx';
import { dateLabel } from './ui.jsx';

const STAGE = {
  booked: 'Booked — stay home, we will tell you when to leave',
  waiting: 'Checked in — waiting for your turn',
  in_consult: 'Your turn — go to the room now',
  done: 'Done — prescription and reports in the app',
};

export default function Home() {
  const { me } = usePatient();
  const hour = Number(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const first = (me.account.name || me.members[0]?.name || '').split(' ')[0];
  const active = me.visits.filter((v) => v.status !== 'done');
  const doneToday = me.visits.filter((v) => v.status === 'done');

  return (
    <div className="space-y-6 px-4 pt-6">
      <div>
        <p className="text-[14px] text-ink-soft">{greet}</p>
        <h1 className="text-[26px] font-semibold leading-tight">{first}</h1>
        <p className="text-[13px] text-ink-faint">{me.hospital?.name}</p>
      </div>

      {me.admissions.map((a) => (
        <Link key={a.id} to={`/app/admission/${a.id}`} className="flex items-center gap-3 rounded-2xl border border-ink-line bg-white p-4 hover:bg-surface-hover">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700"><BedDouble className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-semibold">{a.patient_name} is in hospital</span>
            <span className="block truncate text-[13px] text-ink-soft">{a.ward}, bed {a.bed}{a.discharge_ordered_at ? ' · discharge planned' : ''}</span>
          </span>
          <ChevronRight className="h-5 w-5 text-ink-faint" />
        </Link>
      ))}

      {active.length > 0 ? active.map((v) => (
        <Link key={v.id} to={`/app/visit/${v.id}`} className={`block rounded-2xl p-4 text-white ${v.status === 'in_consult' ? 'bg-sev-ok' : 'bg-brand-600'}`}>
          <div className="flex items-center gap-4">
            <div className="flex h-[68px] w-[68px] shrink-0 flex-col items-center justify-center rounded-xl bg-white text-ink">
              <span className="text-[10px] font-medium text-ink-soft">Token</span>
              <span className="text-[30px] font-semibold leading-none num">{v.token_no}</span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] text-white/80">{dateLabel(v.visit_date)} · {v.sessionLabel}</p>
              <p className="truncate text-[16px] font-semibold">{v.patient_name} · {v.doctor}</p>
              <p className="mt-1 text-[13px] text-white/90">{STAGE[v.status]}</p>
            </div>
            <ChevronRight className="h-5 w-5 text-white/80" />
          </div>
        </Link>
      )) : (
        <Link to="/app/book" className="block rounded-2xl bg-brand-600 p-5 text-white">
          <p className="text-[13px] text-white/80">No waiting in the hall</p>
          <p className="mt-0.5 text-[21px] font-semibold">Book a token</p>
          <p className="mt-1 max-w-[280px] text-[14px] text-white/90">Choose a doctor and a session. Your phone tells you when to leave home.</p>
        </Link>
      )}

      {doneToday.map((v) => (
        <Link key={v.id} to={`/app/visit/${v.id}`} className="flex items-center gap-3 rounded-2xl border border-ink-line bg-white p-4 hover:bg-surface-hover">
          <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">{v.patient_name} saw {v.doctor}</span><span className="text-[13px] text-ink-soft">Prescription, tests and bill</span></span>
          <ChevronRight className="h-5 w-5 text-ink-faint" />
        </Link>
      ))}

      <div className="grid grid-cols-2 gap-3">
        <Link to="/app/book" className="flex flex-col gap-2 rounded-2xl border border-ink-line bg-white p-4 hover:bg-surface-hover"><CalendarPlus className="h-6 w-6 text-brand-600" /><span className="text-[15px] font-semibold">Book a token</span></Link>
        <Link to="/app/records" className="flex flex-col gap-2 rounded-2xl border border-ink-line bg-white p-4 hover:bg-surface-hover"><FileText className="h-6 w-6 text-brand-600" /><span className="text-[15px] font-semibold">Reports and bills</span></Link>
      </div>

      <section className="space-y-2">
        <div className="flex items-baseline justify-between px-1"><h2 className="text-[13px] font-medium text-ink-soft">Family on this account</h2><Link to="/app/me" className="text-[13px] font-medium text-brand-600">Add</Link></div>
        <div className="divide-y divide-ink-line rounded-2xl border border-ink-line bg-white">
          {me.members.map((m) => (
            <Link key={m.id} to={`/app/records/${m.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-hover">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-sel text-[15px] font-semibold text-ink-soft">{m.name[0]}</span>
              <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{m.name}</span><span className="text-[12.5px] text-ink-soft">{m.relation} · {m.age} years · {m.uhid}</span></span>
              <ChevronRight className="h-4 w-4 text-ink-faint" />
            </Link>
          ))}
        </div>
      </section>

      <a href="tel:108" className="flex items-center justify-center gap-2 pb-2 text-[13px] text-ink-soft"><Phone className="h-4 w-4" />Emergency is open 24 × 7 — call 108 for an ambulance</a>
    </div>
  );
}
