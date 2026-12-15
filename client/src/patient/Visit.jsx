import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Check, MapPin, Pill, FlaskConical, Receipt, Navigation, QrCode, Star, HeartPulse } from 'lucide-react';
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
      <div className="space-y-5 px-4 pt-4">
        {sp.get('new') && v.status === 'booked' && (
          <div className="flex gap-3 rounded-2xl border border-sev-ok/30 bg-[#EAF6EC] p-4">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sev-ok text-white"><Check className="h-5 w-5" /></span>
            <span><span className="block text-[15px] font-semibold">Booked and paid</span><span className="text-[13.5px] text-ink-soft">Stay home. We will message you when it is time to leave.</span></span>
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

        {live && <Live v={v} live={live} busy={busy} isToday={v.date === today} onWay={() => act('on-the-way')} onArrive={() => setScan(true)} />}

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
            </Card>
          </Section>
        )}

        {v.status === 'done' && <Feedback done={data.feedback} onSend={(r, c) => act('feedback', { rating: r, comment: c })} busy={busy} />}

        {v.status === 'booked' && <LineButton className="!text-sev-critical" onClick={() => setCancel(true)}>Cancel this booking</LineButton>}
      </div>

      <Sheet open={cancel} onClose={() => setCancel(false)} title="Cancel this booking?">
        <p className="mb-5 text-[15px] text-ink-soft">Token {v.token} for {v.patient} will be released, and the fee goes back to the same UPI or card.</p>
        <BigButton className="!bg-sev-critical" disabled={busy} onClick={async () => { await act('cancel'); setCancel(false); nav('/app', { replace: true }); }}>Yes, cancel</BigButton>
      </Sheet>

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

function Live({ v, live, busy, isToday, onWay, onArrive }) {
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
      {live.leaveNow && v.status === 'booked' && (
        <div className="flex items-center gap-3 rounded-xl bg-brand-100 p-3 text-brand-700">
          <Navigation className="h-5 w-5 shrink-0" />
          <span className="text-[14.5px] font-semibold">Time to leave now to reach by {live.estTime}</span>
        </div>
      )}
      <div className="grid grid-cols-3 text-center">
        <div><p className="text-[28px] font-semibold num">{live.ahead}</p><p className="text-[12px] text-ink-soft">ahead of you</p></div>
        <div><p className="text-[28px] font-semibold num">{live.serving ?? '–'}</p><p className="text-[12px] text-ink-soft">with the doctor</p></div>
        <div><p className="text-[20px] font-semibold leading-[42px]">{live.estTime || '–'}</p><p className="text-[12px] text-ink-soft">your turn, about</p></div>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-sel" aria-hidden><div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${pct}%` }} /></div>
      {v.status === 'booked' ? (
        <>
          <p className="text-center text-[13.5px] text-ink-soft">{live.leaveNow ? 'Your turn is close.' : `Leave home by about ${live.leaveBy} (your travel time is ${live.travelMinutes} minutes).`}</p>
          <div className="grid grid-cols-2 gap-2">
            <LineButton disabled={busy || v.onTheWay} onClick={onWay}>{v.onTheWay ? 'On the way ✓' : 'I’m on my way'}</LineButton>
            <BigButton className="!h-11 !text-[15px]" disabled={busy || !isToday} onClick={onArrive}>I’ve arrived</BigButton>
          </div>
          {!isToday && <p className="text-center text-[12px] text-ink-faint">Check-in opens on the day of the visit.</p>}
        </>
      ) : (
        <p className="text-center text-[14px] text-ink-soft">You’re checked in. Please wait near room {v.room.room}, floor {v.room.floor}. Your phone will tell you when it’s your turn.</p>
      )}
    </div>
  );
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
