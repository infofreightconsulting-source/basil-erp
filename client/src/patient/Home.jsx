import { Link } from 'react-router-dom';
import { CalendarPlus, FileText, ChevronRight, Phone, MessageCircle, Users, Siren } from 'lucide-react';
import { usePatient } from './PatientApp.jsx';
import { papi } from './papi.js';
import { dateLabel, useData } from './ui.jsx';

// The live queue for the next visit, so the home screen answers "when do I leave?" without a tap.
function NextLive({ id }) {
  const { data } = useData(() => papi(`/visits/${id}`), [id], { every: 15000 });
  const l = data?.live;
  if (!l || l.inConsult) return null;
  return (
    <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-white/15 p-2 text-center text-[12px] text-white/85">
      <div><p className="text-[18px] font-semibold text-white num">{l.ahead}</p>ahead</div>
      <div><p className="text-[14px] font-semibold leading-[27px] text-white">{l.window || '–'}</p>likely seen</div>
      <div><p className="text-[14px] font-semibold leading-[27px] text-white">{data.visit.checkedInAt ? 'Here' : l.cannotMakeIt ? 'Too soon' : l.leaveBy}</p>{data.visit.checkedInAt ? 'checked in' : l.cannotMakeIt ? 'open to move' : 'leave by'}</div>
    </div>
  );
}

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
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const admitted = me.members.filter((m) => m.admission);
  const others = me.members.filter((m) => !m.admission);

  return (
    <div className="space-y-6 px-4 pt-6 lg:px-0">
      <div>
        <p className="text-[14px] text-ink-soft">{greet}</p>
        <h1 className="text-[26px] font-semibold leading-tight">{first}</h1>
        <p className="text-[13px] text-ink-faint">{me.hospital?.name}</p>
      </div>


      {admitted.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-[13px] font-medium text-ink-soft">In hospital</h2>
          <div className="divide-y divide-ink-line rounded-2xl border border-ink-line bg-white">
            {admitted.map((m) => (
              <div key={m.id} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{m.name}</span><span className="text-[12.5px] text-ink-soft">{m.admission.ward}, bed {m.admission.bed}</span></span>
                <Link to={`/app/admission/${m.admission.id}`} className="text-[13.5px] font-medium text-brand-600">Stay</Link>
                <Link to={`/app/book?for=${m.id}`} className="text-[13.5px] font-medium text-brand-600">Ask a specialist</Link>
              </div>
            ))}
          </div>
        </section>
      )}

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
          {v === active[0] && v.visit_date === today && <NextLive id={v.id} />}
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

      <div className="grid grid-cols-4 gap-2">
        {[['/app/book', 'Book', CalendarPlus], ['/app/records', 'Reports', FileText], ['/app/messages', 'Messages', MessageCircle], ['/app/me', 'Family', Users]].map(([to, l, Icon]) => (
          <Link key={to} to={to} className="flex flex-col items-center gap-1.5 rounded-2xl border border-ink-line bg-white py-3 text-[13px] font-medium hover:bg-surface-hover"><Icon className="h-5 w-5 text-brand-600" />{l}{l === 'Messages' && me.unread > 0 ? ` (${me.unread})` : ''}</Link>
        ))}
      </div>


      <section className="space-y-2">
        <div className="flex items-baseline justify-between px-1"><h2 className="text-[13px] font-medium text-ink-soft">{admitted.length ? 'Outpatient care' : 'Family on this account'}</h2><Link to="/app/me" className="text-[13px] font-medium text-brand-600">Add</Link></div>
        <div className="divide-y divide-ink-line rounded-2xl border border-ink-line bg-white">
          {others.map((m) => (
            <Link key={m.id} to={`/app/records/${m.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-hover">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-sel text-[15px] font-semibold text-ink-soft">{m.name[0]}</span>
              <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium">{m.name}</span><span className="text-[12.5px] text-ink-soft">{m.relation} · {m.age} years · {m.uhid}</span></span>
              <ChevronRight className="h-4 w-4 text-ink-faint" />
            </Link>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-sev-critical/30 bg-white p-4">
        <p className="flex items-center gap-2 text-[15px] font-semibold"><Siren className="h-5 w-5 text-sev-critical" />Need help urgently?</p>
        <p className="mt-1 text-[13px] text-ink-soft">Chest pain, trouble breathing, signs of a stroke, a serious injury: do not book a token. Emergency is open 24 × 7.</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <a href={`tel:${me.help?.ambulance || '108'}`} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-sev-critical text-[15px] font-semibold text-white"><Phone className="h-4 w-4" />Call 108</a>
          <a href={`tel:${(me.help?.emergency || '').replace(/\s/g, '')}`} className="flex h-11 items-center justify-center rounded-xl border border-ink-line text-[14px] font-medium">Emergency desk</a>
        </div>
        {me.help?.note && <p className="mt-2 text-[11.5px] text-ink-faint">{me.help.note}</p>}
      </section>
    </div>
  );
}
