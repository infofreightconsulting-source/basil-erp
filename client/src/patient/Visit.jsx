import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Check, MapPin, Pill, FlaskConical, Receipt, Navigation, QrCode, Star, HeartPulse, Clock, CalendarPlus, AlertTriangle } from 'lucide-react';
import { papi } from './papi.js';
import { usePatient } from './PatientApp.jsx';
import { Top, Section, Card, Loading, Err, BigButton, LineButton, Sheet, DemoNote, money, dateLabel, timeOnly, useData } from './ui.jsx';

const FREQ = { OD: 'once a day', BD: 'twice a day', TDS: 'three times a day', QID: 'four times a day', HS: 'at bedtime', SOS: 'when needed', STAT: 'once' };

export default function Visit() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { refresh } = usePatient();
  const { data, error, reload } = useData(() => papi(`/visits/${id}`), [id], { every: 8000 });
  const [busy, setBusy] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [scan, setScan] = useState(false);
  const [late, setLate] = useState(false);
  const [move, setMove] = useState(false);
  if (error) return <><Top title="Your token" /><Err error={error} /></>;
  if (!data) return <><Top title="Your token" /><Loading /></>;
  const { visit: v, live } = data;
  const act = async (path, body) => {
    setBusy(true);
    try { await papi(`/visits/${v.id}/${path}`, { method: 'POST', body: body || {} }); await reload(); refresh(); } finally { setBusy(false); }
  };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  return (
    <div>
      <Top title={v.status === 'done' ? 'Visit summary' : 'Your token'} />
      <div className="space-y-5 px-4 pt-4 lg:px-0">
        {sp.get('new') && v.status === 'booked' && (
          <div className="space-y-3 rounded-2xl border border-sev-ok/30 bg-[#EAF6EC] p-4">
            <div className="flex gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sev-ok text-white"><Check className="h-5 w-5" /></span>
              <span><span className="block text-[15px] font-semibold">{v.rescheduledFrom ? 'Booking moved' : 'Booked and paid'} · ref {v.ref}</span><span className="text-[13.5px] text-ink-soft">Stay home. We will message you when it is time to leave.</span></span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => addToCalendar(v, live)} className="flex h-10 items-center justify-center gap-2 rounded-xl border border-ink-line bg-white text-[14px] font-medium"><CalendarPlus className="h-4 w-4" />Add to calendar</button>
              <Link to={`/app/receipt/${v.id}`} className="flex h-10 items-center justify-center gap-2 rounded-xl border border-ink-line bg-white text-[14px] font-medium"><Receipt className="h-4 w-4" />Receipt</Link>
            </div>
          </div>
        )}
        {v.status === 'cancelled' && (
          <div className="rounded-2xl border border-ink-line bg-white p-4 text-[14.5px]">
            {v.rescheduledTo ? <>This booking was moved. <Link className="font-medium text-brand-600" to={`/app/visit/${v.rescheduledTo}`}>See the new token</Link></> : 'This booking was cancelled and the fee refunded.'}
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-ink-line bg-white">
          <div className={`flex items-center gap-4 p-5 text-white ${v.status === 'in_consult' ? 'bg-sev-ok' : v.status === 'done' ? 'bg-ink' : 'bg-brand-600'}`}>
            <div className="flex h-[84px] w-[84px] shrink-0 flex-col items-center justify-center rounded-xl bg-white text-ink">
              <span className="text-[10px] font-medium text-ink-soft">Token</span>
              <span className="text-[40px] font-semibold leading-none num">{v.token}</span>
            </div>
            <div className="min-w-0">
              <p className="truncate text-[18px] font-semibold">{v.patient}</p>
              <p className="text-[14px] text-white/90">{v.doctor}</p>
              <p className="text-[13px] text-white/80">{v.department} · {dateLabel(v.date)} · {v.sessionLabel}</p>
            </div>
          </div>
          <div className="flex items-start gap-2 px-5 py-3 text-[13.5px] text-ink-soft"><MapPin className="mt-0.5 h-4 w-4 shrink-0" />{v.room.label}</div>
        </div>

        {live && <Live v={v} live={live} busy={busy} isToday={v.date === today} onWay={() => act('on-the-way')} onArrive={() => setScan(true)} onLate={() => setLate(true)} onMove={() => setMove(true)} />}
        {v.status !== 'cancelled' && <Journey v={v} />}
        {v.reason && <p className="px-1 text-[13px] text-ink-soft">Reason you gave: “{v.reason}”</p>}

        {data.vitals && (
          <Section title="Today’s checks">
            <Card>
              <div className="grid grid-cols-4 gap-2 text-center">
                {[['Pulse', data.vitals.hr, '/min'], ['BP', `${data.vitals.sbp}/${data.vitals.dbp}`, ''], ['Oxygen', data.vitals.spo2, '%'], ['Temp', Number(data.vitals.temp).toFixed(1), '°C']].map(([k, val, u]) => (
                  <div key={k} className="rounded-xl bg-surface-side py-2"><p className="text-[11.5px] text-ink-soft">{k}</p><p className="text-[16px] font-semibold num">{val}<span className="text-[11px] font-normal text-ink-soft">{u}</span></p></div>
                ))}
              </div>
              <p className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-faint"><HeartPulse className="h-3.5 w-3.5" />Recorded by the clinic nurse at {timeOnly(data.vitals.recorded_at)}</p>
            </Card>
          </Section>
        )}

        {data.meds.length > 0 && (
          <Section title="Prescription">
            <Card className="space-y-3">
              {data.meds.map((m) => (
                <div key={m.id} className="flex gap-3">
                  <Pill className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold">{m.name} {m.strength}</p>
                    <p className="text-[13px] text-ink-soft">{m.dose}, {FREQ[m.frequency] || m.frequency}{m.frequency !== 'STAT' ? ` for ${m.days} days` : ''}</p>
                  </div>
                  <span className={`chip h-fit ${m.status === 'dispensed' ? 'bg-[#EAF6EC] text-sev-ok' : 'bg-surface-side text-ink-soft'}`}>{m.status === 'dispensed' ? 'Packed' : 'At pharmacy'}</span>
                </div>
              ))}
              <p className="rounded-xl bg-surface-side px-3 py-2 text-[13px] text-ink-soft">
                {data.meds.every((m) => m.status === 'dispensed') ? `Packed. Collect at the pharmacy counter, ground floor, Main Tower — just say token ${v.token}.` : 'The pharmacy has your prescription. We will message you when it is packed.'}
              </p>
            </Card>
          </Section>
        )}

        {data.labs.length > 0 && (
          <Section title="Tests">
            <Card className="space-y-3">
              {data.labs.map((l) => (
                <div key={l.id} className="flex gap-3">
                  <FlaskConical className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold">{l.name}</p>
                    {l.status === 'resulted'
                      ? <p className="text-[13px] text-ink-soft"><span className="font-semibold text-ink num">{l.value} {l.unit}</span> · normal {l.ref_low}–{l.ref_high}{l.flag !== 'normal' && <span className="ml-1 font-medium text-sev-high">· outside the normal range, your doctor will advise</span>}</p>
                      : <p className="text-[13px] text-ink-soft">{l.status === 'ordered' ? `Go to sample collection, floor 1, Main Tower — say token ${v.token}` : 'Sample collected. The report comes here the moment it is ready.'}</p>}
                  </div>
                  <span className={`chip h-fit ${l.status === 'resulted' ? 'bg-[#EAF6EC] text-sev-ok' : 'bg-surface-side text-ink-soft'}`}>{l.status === 'resulted' ? 'Ready' : l.status === 'collected' ? 'Testing' : 'To give sample'}</span>
                </div>
              ))}
            </Card>
          </Section>
        )}

        {data.bill && (
          <Section title="Payment">
            <Card className="flex items-center gap-3">
              <Receipt className="h-5 w-5 text-ink-soft" />
              <span className="flex-1"><span className="block text-[15px] font-medium">{data.bill.status === 'refunded' ? 'Refunded' : `Paid ${money(data.bill.paid)} by ${String(data.bill.mode || '').toUpperCase()}`}</span><span className="text-[12.5px] text-ink-soft">Receipt {data.bill.bill_no} · booking {v.ref}</span></span>
              {data.bill.status !== 'refunded' && <Link to={`/app/receipt/${v.id}`} className="text-[14px] font-medium text-brand-600">View</Link>}
            </Card>
          </Section>
        )}

        {v.status === 'done' && <Feedback done={data.feedback} onSend={(r, c) => act('feedback', { rating: r, comment: c })} busy={busy} />}

        {v.status === 'booked' && (
          <div className="grid grid-cols-2 gap-2">
            <LineButton onClick={() => setMove(true)}>Move to another time</LineButton>
            <LineButton className="!text-sev-critical" onClick={() => setCancel(true)}>Cancel booking</LineButton>
          </div>
        )}
      </div>

      <Sheet open={cancel} onClose={() => setCancel(false)} title="Cancel this booking?">
        <p className="mb-2 text-[15px] text-ink-soft">Token {v.token} for {v.patient} will be released, and the full fee of {money(v.fee)} goes back to the same UPI or card.</p>
        <p className="mb-5 text-[13px] text-ink-faint">Cancellation is free until you check in. Refunds usually reach you in 3 to 5 working days.</p>
        <BigButton className="!bg-sev-critical" disabled={busy} onClick={async () => { await act('cancel'); setCancel(false); nav('/app', { replace: true }); }}>Yes, cancel</BigButton>
      </Sheet>

      <LateSheet open={late} onClose={() => setLate(false)} onSend={async (m) => { await act('late', { minutes: m }); setLate(false); }} busy={busy} />
      <MoveSheet open={move} onClose={() => setMove(false)} v={v} onMoved={async (nid) => { setMove(false); await refresh(); nav(`/app/visit/${nid}?new=1`, { replace: true }); }} />

      <Sheet open={scan} onClose={() => setScan(false)} title="Check in at the hospital">
        <div className="space-y-4 text-center">
          <div className="mx-auto flex h-40 w-40 items-center justify-center rounded-2xl border-2 border-dashed border-ink-line text-ink-soft"><QrCode className="h-16 w-16" /></div>
          <p className="text-[15px] text-ink-soft">Scan the QR code at the entrance or at the clinic. You don’t need to stand at the front desk.</p>
          <DemoNote>Demo: tap the button to simulate scanning the entrance QR code.</DemoNote>
          <BigButton disabled={busy} onClick={async () => { await act('arrived'); setScan(false); }}>I’ve scanned it — check me in</BigButton>
        </div>
      </Sheet>
    </div>
  );
}

function Live({ v, live, busy, isToday, onWay, onArrive, onLate, onMove }) {
  if (live.inConsult) {
    return (
      <div className="rounded-2xl bg-sev-ok p-5 text-center text-white">
        <p className="text-[14px] text-white/85">It’s your turn</p>
        <p className="mt-1 text-[22px] font-semibold leading-snug">Please go to room {v.room.room} now</p>
        <p className="mt-1 text-[13px] text-white/85">Floor {v.room.floor}, {v.room.blockName}</p>
      </div>
    );
  }
  const pct = live.total ? Math.round((live.done / live.total) * 100) : 0;
  return (
    <div className="space-y-4 rounded-2xl border border-ink-line bg-white p-5">
      {live.cannotMakeIt ? (
        <div className="space-y-2 rounded-xl bg-[#FFF4E5] p-3">
          <p className="flex items-center gap-2 text-[14.5px] font-semibold text-sev-high"><AlertTriangle className="h-5 w-5 shrink-0" />You may not reach in time</p>
          <p className="text-[13px] text-ink-soft">Your turn is likely {live.window}, and the trip takes about {live.travelMinutes} minutes plus 10 to check in. Tell us you are running late, or move to a later session.</p>
          <div className="grid grid-cols-2 gap-2"><LineButton className="!h-10" onClick={onLate}>Running late</LineButton><LineButton className="!h-10" onClick={onMove}>Move booking</LineButton></div>
        </div>
      ) : live.leaveNow && v.status === 'booked' && (
        <div className="flex items-center gap-3 rounded-xl bg-brand-100 p-3 text-brand-700">
          <Navigation className="h-5 w-5 shrink-0" />
          <span className="text-[14.5px] font-semibold">Time to leave now to reach by {live.arriveBy}</span>
        </div>
      )}
      {live.lateMinutes && v.status === 'booked' && <p className="flex items-center gap-2 rounded-xl bg-surface-side p-3 text-[13.5px]"><Clock className="h-4 w-4 text-ink-soft" />Reception knows you are about {live.lateMinutes} minutes late. Your token is held for 30 minutes.</p>}
      <div className="grid grid-cols-3 text-center">
        <div><p className="text-[28px] font-semibold num">{live.ahead}</p><p className="text-[12px] text-ink-soft">ahead of you</p></div>
        <div><p className="text-[28px] font-semibold num">{live.serving ?? '–'}</p><p className="text-[12px] text-ink-soft">with the doctor</p></div>
        <div><p className="text-[17px] font-semibold leading-[42px]">{live.window || '–'}</p><p className="text-[12px] text-ink-soft">likely your turn</p></div>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-sel" aria-hidden><div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} /></div>
      {v.status === 'booked' ? (
        <>
          {!live.cannotMakeIt && <p className="text-center text-[13.5px] text-ink-soft">{live.leaveNow ? 'Your turn is close.' : `Leave home by about ${live.leaveBy}: ${live.travelMinutes} minutes to travel and 10 to check in.`}</p>}
          <div className="grid grid-cols-2 gap-2">
            <LineButton disabled={busy || v.onTheWay} onClick={onWay}>{v.onTheWay ? 'On the way ✓' : 'I’m on my way'}</LineButton>
            <BigButton className="!h-11 !text-[15px]" disabled={busy || !isToday} onClick={onArrive}>I’ve arrived</BigButton>
          </div>
          {isToday && !live.lateMinutes && !live.cannotMakeIt && <button onClick={onLate} className="w-full text-center text-[13.5px] font-medium text-brand-600">Running late?</button>}
          {!isToday && <p className="text-center text-[12px] text-ink-faint">Check-in opens on the day of the visit.</p>}
        </>
      ) : (
        <p className="text-center text-[14px] text-ink-soft">You’re checked in. Please wait near room {v.room.room}, floor {v.room.floor}. Your phone will tell you when it’s your turn.</p>
      )}
      <p className="text-center text-[11.5px] text-ink-faint">An estimate from the live queue{live.sessionStarted ? '' : ' (the session has not started yet)'} · updated {timeOnly(live.updatedAt)}</p>
    </div>
  );
}

function Journey({ v }) {
  const steps = [
    ['Booked and paid', v.bookedAt], ['On the way', v.onTheWayAt], ['Checked in', v.checkedInAt], ['With the doctor', v.calledAt], ['Visit done', v.doneAt],
  ];
  const at = steps.reduce((n, s, i) => (s[1] ? i : n), 0);
  return (
    <Section title="Your visit">
      <Card>
        <ol className="space-y-0">
          {steps.map(([label, t], i) => (
            <li key={label} className="flex gap-3">
              <span className="flex flex-col items-center">
                <span className={`mt-1 h-3 w-3 rounded-full ${i <= at ? 'bg-brand-600' : 'border-2 border-ink-line bg-white'}`} />
                {i < steps.length - 1 && <span className={`w-0.5 flex-1 ${i < at ? 'bg-brand-600' : 'bg-ink-line'}`} style={{ minHeight: 18 }} />}
              </span>
              <span className="flex flex-1 justify-between pb-3 text-[14px]"><span className={i <= at ? 'font-medium' : 'text-ink-faint'}>{label}</span><span className="text-ink-faint">{t ? timeOnly(t) : ''}</span></span>
            </li>
          ))}
        </ol>
      </Card>
    </Section>
  );
}

function LateSheet({ open, onClose, onSend, busy }) {
  return (
    <Sheet open={open} onClose={onClose} title="Running late?">
      <p className="mb-4 text-[14.5px] text-ink-soft">We tell reception so your token is not skipped. Tokens are held for up to 30 minutes; after that you join the queue again when you arrive.</p>
      <div className="grid grid-cols-2 gap-2">
        {[10, 20, 30, 45].map((m) => <LineButton key={m} disabled={busy} onClick={() => onSend(m)}>About {m} minutes</LineButton>)}
      </div>
    </Sheet>
  );
}

function MoveSheet({ open, onClose, v, onMoved }) {
  const opts = useData(() => (open ? papi(`/visits/${v.id}/options`) : Promise.resolve(null)), [open, v.id]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async (o) => {
    setBusy(true); setErr('');
    try { const r = await papi(`/visits/${v.id}/reschedule`, { method: 'POST', body: { date: o.date, session: o.session } }); await onMoved(r.id); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} title={`Move to another time with ${v.doctor}`}>
      <p className="mb-3 text-[13.5px] text-ink-soft">Your payment carries over. You get a new token; the old one is released.</p>
      {!opts.data ? <div className="skeleton h-24" /> : !opts.data.length ? <p className="text-[14px] text-ink-soft">No other session is open in the next few days. You can cancel for a full refund instead.</p> : (
        <div className="space-y-2">
          {opts.data.map((o) => (
            <button key={`${o.date}-${o.session}`} disabled={busy} onClick={() => go(o)} className="flex w-full items-center justify-between rounded-xl border border-ink-line bg-white p-3 text-left hover:bg-surface-hover disabled:opacity-50">
              <span><span className="block text-[15px] font-semibold">{dateLabel(o.date)} · {o.label}</span><span className="text-[12.5px] text-ink-soft">From about {o.from} · {o.left} tokens left</span></span>
              <span className="text-[14px] font-medium text-brand-600">Move here</span>
            </button>
          ))}
        </div>
      )}
      {err && <p className="mt-2 text-[13px] text-sev-critical">{err}</p>}
    </Sheet>
  );
}

// A calendar file made on the phone from the booking; nothing is sent anywhere.
function addToCalendar(v, live) {
  const start = live?.estAt ? new Date(live.estAt) : new Date(`${v.date}T09:00:00+05:30`);
  const end = new Date(start.getTime() + 30 * 60000);
  const f = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Basil//Patient app//EN', 'BEGIN:VEVENT', `UID:${v.ref}@basil`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(start)}`, `DTEND:${f(end)}`,
    `SUMMARY:${v.department} visit, token ${v.token} (${v.doctor})`, `LOCATION:${v.room.label}`, 'DESCRIPTION:Open the hospital app for the live queue and when to leave.', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = `token-${v.token}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function Feedback({ done, onSend, busy }) {
  const [r, setR] = useState(0);
  const [c, setC] = useState('');
  if (done) return <p className="text-center text-[14px] text-ink-soft">Thank you for your feedback — {done.rating} of 5.</p>;
  return (
    <Section title="How was your visit?">
      <Card className="space-y-3">
        <div className="flex justify-center gap-2" role="group" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => <button key={n} onClick={() => setR(n)} aria-label={`${n} star${n > 1 ? 's' : ''}`} aria-pressed={r >= n}><Star className={`h-9 w-9 ${r >= n ? 'fill-[#FF9F0A] text-[#FF9F0A]' : 'text-ink-line'}`} /></button>)}
        </div>
        {r > 0 && <textarea value={c} onChange={(e) => setC(e.target.value)} rows={2} placeholder="Anything we should know? (optional)" aria-label="Comment" className="w-full rounded-xl border border-ink-line p-3 text-[14px] outline-none focus:border-brand-600" />}
        <BigButton disabled={!r || busy} onClick={() => onSend(r, c)}>Send feedback</BigButton>
      </Card>
    </Section>
  );
}
