// Screens for housekeeping, the lab technician, the theatre coordinator and gate guards (server/modules/frontline.js).
// Each button is one real step; the result travels through the event stream like any other action.
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Loader2, BedDouble, FlaskConical, Scissors, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import { useAutoRefresh } from '../components/live.js';
import { PageHead, Loading, ErrorState, Empty, KpiCard, Modal, Field } from '../components/Bits.jsx';
import { ago, duration, time } from '../util.js';

function useLoad(path, events, every = 20000) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const load = async () => { try { setD(await api(path)); setErr(''); } catch (e) { setErr(e.message); } };
  useAutoRefresh(load, every, events);
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } load(); }, [path]);
  return { d, err, load };
}

function useAct(load) {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const act = async (key, path, body, done) => {
    setBusy(key);
    try { const r = await api(path, { method: 'POST', body: body || {} }); if (done) toast(typeof done === 'function' ? done(r) : done); await load(); return r; }
    catch (e) { toast(e.message, 'error'); return null; } finally { setBusy(null); }
  };
  return { busy, act };
}

const Spin = ({ on }) => (on ? <Loader2 className="h-4 w-4 animate-spin" /> : null);

// ---------- Housekeeping ----------
export function Housekeeping() {
  const { d, err, load } = useLoad('/housekeeping/beds', ['bed', 'event']);
  const { busy, act } = useAct(load);
  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={4} />;
  const late = d.beds.filter((b) => b.waitingMin > d.target).length;
  return (
    <div className="space-y-4">
      <PageHead title="Beds to clean" sub={`Beds left by a discharged patient. Critical care and emergency first, then oldest. The target is ${d.target} minutes from discharge to ready. Marking a bed ready frees it for the front desk at once.`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Waiting to be cleaned" value={d.beds.length} />
        <KpiCard label={`Over ${d.target} minutes`} value={late} tone={late ? 'text-sev-high' : ''} />
        <KpiCard label="Cleaned today" value={d.today.n} note={d.today.avg ? `Average ${d.today.avg} minutes from discharge to ready` : undefined} />
        <KpiCard label="Patients waiting for a bed" value={d.patientsWithoutBed} />
      </div>
      <section className="card overflow-hidden">
        {!d.beds.length ? <Empty icon={BedDouble}>No beds are waiting to be cleaned.</Empty> : (
          <ul className="divide-y divide-ink-line">
            {d.beds.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold">Bed {b.code} <span className="font-normal text-ink-soft">· {b.ward}, {b.building}</span>{b.critical && <span className="chip ml-2">Critical care</span>}</p>
                  <p className={`text-[13px] ${b.waitingMin > d.target ? 'font-medium text-sev-high' : 'text-ink-soft'}`}>
                    Waiting {duration(b.waitingMin)}{b.inProgress ? ` · cleaning for ${duration(b.cleaningMin)}${b.cleaner ? ` by ${b.cleaner}` : ''}` : ''}
                  </p>
                </div>
                {!b.inProgress && <button className="btn btn-line" disabled={!!busy} onClick={() => act(`s${b.id}`, `/housekeeping/beds/${b.id}/start`, null, `Cleaning started on bed ${b.code}`)}><Spin on={busy === `s${b.id}`} />Start cleaning</button>}
                <button className="btn btn-primary" disabled={!!busy} onClick={() => act(`r${b.id}`, `/housekeeping/beds/${b.id}/ready`, null, (r) => `Bed ${b.code} is ready. The front desk can use it now (${r.minutes} minutes from discharge).`)}><Spin on={busy === `r${b.id}`} />Mark ready</button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {d.done.length > 0 && (
        <section className="card">
          <h2 className="h-section border-b border-ink-line px-4 py-3 sm:px-5">Made ready in the last 12 hours</h2>
          <ul className="divide-y divide-ink-line text-[13px]">
            {d.done.map((e, i) => <li key={i} className="flex justify-between gap-3 px-4 py-2 sm:px-5"><span>{e.summary}{e.by ? ` · ${e.by}` : ''}</span><span className="shrink-0 text-ink-soft">{e.minutes ? `${e.minutes} min · ` : ''}{time(e.created_at)}</span></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}

// ---------- Lab technician ----------
function ResultDialog({ o, onClose, onSaved }) {
  const toast = useToast();
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const n = Number(v);
  const preview = v === '' || !Number.isFinite(n) ? null : n < o.low ? 'Below range' : n > o.high ? 'Above range' : 'In range';
  const save = async () => {
    setBusy(true);
    try {
      const r = await api(`/lab/orders/${o.id}/result`, { method: 'POST', body: { value: n } });
      toast(r.flag === 'critical' ? 'Critical result saved. The AI monitor has alerted the treating doctor.' : r.flag === 'normal' ? 'Result saved and sent to the record and the doctor.' : `Result saved (${r.flag}). The doctor will see it flagged.`);
      onSaved(); onClose();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Result — ${o.test}`} onClose={onClose}
      footer={<><button className="btn btn-line" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || preview == null} onClick={save}><Spin on={busy} />Save result</button></>}>
      <p className="mb-3 text-[13.5px] text-ink-soft">{o.name} · {o.age}{o.gender} · {o.uhid}{o.ward ? ` · ${o.ward}, bed ${o.bed}` : ''}</p>
      <Field label={`Value (${o.unit})`} hint={`Reference range ${o.low}–${o.high} ${o.unit}`}>
        <input className="input num" inputMode="decimal" autoFocus value={v} onChange={(e) => setV(e.target.value)} />
      </Field>
      {preview && <p className={`mt-2 text-[13px] font-medium ${preview === 'In range' ? 'text-sev-ok' : 'text-sev-high'}`}>{preview}. Basil decides normal, abnormal or critical when you save.</p>}
    </Modal>
  );
}

export function Lab() {
  const [sp, setSp] = useSearchParams();
  const stage = sp.get('stage') === 'result' ? 'result' : 'collect';
  const { d, err, load } = useLoad(`/lab/worklist?stage=${stage}`, ['lab', 'event'], 15000);
  const { busy, act } = useAct(load);
  const [res, setRes] = useState(null);
  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={4} />;
  return (
    <div className="space-y-4">
      <PageHead title="Laboratory" sub="Urgent first, then oldest. Collecting a sample and entering a result are each recorded with your name; results go straight to the record, the doctor and the patient's phone." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Samples to collect" value={d.counts.to_collect} />
        <KpiCard label="Waiting for a result" value={d.counts.to_result} />
        <KpiCard label="Urgent" value={d.counts.urgent} tone={d.counts.urgent ? 'text-sev-high' : ''} />
        <KpiCard label="Resulted today" value={d.counts.resulted_today} />
      </div>
      <div className="seg" role="group" aria-label="Worklist">
        <button aria-pressed={stage === 'collect'} onClick={() => setSp({})}>To collect ({d.counts.to_collect})</button>
        <button aria-pressed={stage === 'result'} onClick={() => setSp({ stage: 'result' })}>To result ({d.counts.to_result})</button>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <section className="card overflow-hidden">
          {!d.rows.length ? <Empty icon={FlaskConical}>{stage === 'collect' ? 'No samples waiting to be collected.' : 'No samples waiting for a result.'}</Empty> : (
            <ul className="divide-y divide-ink-line">
              {d.rows.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold">{o.test}{o.priority === 'urgent' && <span className="ml-2 rounded px-1.5 text-[11.5px] font-semibold text-white" style={{ background: '#D70015' }}>Urgent</span>}</p>
                    <p className="text-[13px] text-ink-soft"><Link className="text-brand-600 hover:underline" to={`/patients/${o.patient_id}`}>{o.name}</Link> · {o.age}{o.gender} · {o.ward ? `${o.ward}, bed ${o.bed}` : 'outpatient'}{o.doctor ? ` · ${o.doctor}` : ''}</p>
                    <p className="text-[12.5px] text-ink-faint">{stage === 'collect' ? 'Ordered' : 'Collected'} {duration(o.waitingMin)} ago</p>
                  </div>
                  {stage === 'collect'
                    ? <button className="btn btn-primary" disabled={!!busy} onClick={() => act(o.id, `/lab/orders/${o.id}/collect`, null, `Sample collected from ${o.name}`)}><Spin on={busy === o.id} />Sample collected</button>
                    : <button className="btn btn-primary" onClick={() => setRes(o)}>Enter result</button>}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card self-start">
          <h2 className="h-section border-b border-ink-line px-4 py-3">Results, last 6 hours</h2>
          {!d.recent.length ? <Empty>No results yet.</Empty> : (
            <ul className="divide-y divide-ink-line text-[13px]">
              {d.recent.map((r, i) => (
                <li key={i} className="px-4 py-2">
                  <p className={r.flag === 'critical' ? 'font-semibold text-sev-critical' : r.flag !== 'normal' ? 'font-medium text-sev-high' : ''}>{r.test_name} {r.value} {r.unit}{r.flag !== 'normal' ? ` · ${r.flag}` : ''}</p>
                  <p className="text-ink-soft">{r.name} · {time(r.resulted_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {res && <ResultDialog o={res} onClose={() => setRes(null)} onSaved={load} />}
    </div>
  );
}

// ---------- Theatre coordinator ----------
const OT_STATE = { scheduled: ['Scheduled', 'text-ink-soft'], delayed: ['Late', 'text-sev-high'], in_progress: ['In theatre', 'text-brand-600'], done: ['Done', 'text-sev-ok'], cancelled: ['Cancelled', 'text-ink-faint'] };
export function Theatre() {
  const { d, err, load } = useLoad('/theatre/list', ['ot', 'event']);
  const { busy, act } = useAct(load);
  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={4} />;
  return (
    <div className="space-y-4">
      <PageHead title="Theatres today" sub="Start a case when the patient is in theatre and finish it when they leave for recovery. A case 30 minutes past its time alerts the theatre coordinator, then the COO." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Cases today" value={d.counts.total} />
        <KpiCard label="In theatre now" value={d.counts.running} />
        <KpiCard label="Done" value={d.counts.done} />
        <KpiCard label="More than 30 minutes late" value={d.counts.late} tone={d.counts.late ? 'text-sev-high' : ''} />
      </div>
      {!d.rooms.length ? <section className="card"><Empty icon={Scissors}>No cases on today's list.</Empty></section> : (
        <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {d.rooms.map((r) => (
            <section key={r.id} className="card overflow-hidden">
              <h2 className="h-section border-b border-ink-line px-4 py-3">{r.name}</h2>
              <ul className="divide-y divide-ink-line">
                {r.cases.map((c) => {
                  const [label, tone] = OT_STATE[c.status] || [c.status, ''];
                  const late = c.lateMin > 30;
                  return (
                    <li key={c.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-medium">{time(c.scheduled_at)} · {c.procedure}</p>
                        <p className="text-[12.5px] text-ink-soft">{c.patient} · {c.surgeon}</p>
                        <p className={`text-[12.5px] font-medium ${late ? 'text-sev-high' : tone}`}>{late ? `${duration(c.lateMin)} late` : label}{c.runningMin != null ? ` · ${duration(c.runningMin)}` : ''}{c.status === 'done' && c.ended_at ? ` at ${time(c.ended_at)}` : ''}</p>
                      </div>
                      {['scheduled', 'delayed'].includes(c.status) && <button className="btn btn-line" disabled={!!busy} onClick={() => act(c.id, `/theatre/cases/${c.id}/start`, null, `${c.procedure} started in ${r.name}`)}><Spin on={busy === c.id} />Start</button>}
                      {c.status === 'in_progress' && <button className="btn btn-primary" disabled={!!busy} onClick={() => act(c.id, `/theatre/cases/${c.id}/finish`, null, `${c.procedure} finished`)}><Spin on={busy === c.id} />Finish</button>}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Security: guards and the supervisor ----------
function SendDialog({ alert, guards, onClose, onSent }) {
  const toast = useToast();
  const [f, setF] = useState({ guardId: guards[0]?.id || '', title: alert?.title || '', place: '', note: '' });
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try { await api('/guard/tasks', { method: 'POST', body: { ...f, alertId: alert?.id } }); toast('Guard sent. They have been notified.'); onSent(); onClose(); }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Send a guard" onClose={onClose} footer={<><button className="btn btn-line" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || !f.title.trim()} onClick={send}><Spin on={busy} />Send</button></>}>
      <div className="space-y-3">
        <Field label="What to check"><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} disabled={!!alert} /></Field>
        <Field label="Guard"><select className="input" value={f.guardId} onChange={(e) => setF({ ...f, guardId: e.target.value })}><option value="">Any guard on duty</option>{guards.map((g) => <option key={g.id} value={g.id}>{g.name}{g.open ? ` (${g.open} open)` : ''}</option>)}</select></Field>
        <Field label="Where (optional)"><input className="input" value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} placeholder="For example: ICU door, 3rd floor, Main Tower" /></Field>
        <Field label="Note (optional)"><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function ResolveDialog({ t, onClose, onDone }) {
  const toast = useToast();
  const [o, setO] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/guard/tasks/${t.id}/resolve`, { method: 'POST', body: { outcome: o } }); toast('Resolved. The supervisor has been told.'); onDone(); onClose(); }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal title="What did you find?" onClose={onClose} footer={<><button className="btn btn-line" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || o.trim().length < 3} onClick={save}><Spin on={busy} />Mark resolved</button></>}>
      <p className="mb-3 text-[13.5px] text-ink-soft">{t.title}</p>
      <Field label="Outcome"><textarea className="input min-h-[80px]" value={o} onChange={(e) => setO(e.target.value)} placeholder="For example: door was propped open by a porter; closed it and spoke to him" autoFocus /></Field>
    </Modal>
  );
}

const G_STATE = { sent: ['Sent', 'text-sev-high'], on_way: ['On the way', 'text-brand-600'], resolved: ['Resolved', 'text-sev-ok'] };
export function GuardDesk() {
  const { d, err, load } = useLoad('/guard/tasks', ['alert', 'event'], 15000);
  const { busy, act } = useAct(load);
  const [send, setSend] = useState(null);
  const [resolve, setResolve] = useState(null);
  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={4} />;
  const open = d.tasks.filter((t) => t.status !== 'resolved');
  return (
    <div className="space-y-4">
      <PageHead title={d.supervisor ? 'Guards' : 'My tasks'} sub={d.supervisor ? 'Send a guard to a security alert or any incident. The guard is notified, says when they are on the way, and records what they found; the alert closes with their note.' : 'Tasks sent to you by the security supervisor. Tap On my way when you leave, and record what you found when it is done.'}>
        {d.supervisor && <button className="btn btn-primary" onClick={() => setSend({})}>Send a guard</button>}
      </PageHead>
      {d.supervisor && (
        <section className="card overflow-hidden">
          <h2 className="h-section border-b border-ink-line px-4 py-3 sm:px-5">Security alerts with nobody sent yet</h2>
          {!d.alerts.length ? <Empty icon={ShieldAlert}>Every open security alert has a guard on it.</Empty> : (
            <ul className="divide-y divide-ink-line">
              {d.alerts.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0 flex-1"><p className="text-[14.5px] font-medium">{a.title}</p><p className="text-[12.5px] text-ink-soft">{a.explanation} · {ago(a.created_at)}</p></div>
                  <button className="btn btn-primary" onClick={() => setSend({ alert: a })}>Send a guard</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <section className="card overflow-hidden">
        <h2 className="h-section border-b border-ink-line px-4 py-3 sm:px-5">{d.supervisor ? `Tasks (${open.length} open)` : `Open (${open.length})`}</h2>
        {!d.tasks.length ? <Empty icon={CheckCircle2}>{d.supervisor ? 'No guard tasks in the last 12 hours.' : 'Nothing sent to you right now.'}</Empty> : (
          <ul className="divide-y divide-ink-line">
            {d.tasks.map((t) => {
              const [label, tone] = G_STATE[t.status];
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[14.5px] font-medium">{t.title}</p>
                    <p className="text-[12.5px] text-ink-soft">{t.place ? `${t.place} · ` : ''}Sent by {t.sent_by} {ago(t.created_at)}{t.guard ? ` · ${t.guard}` : ' · any guard'}{t.note ? ` · ${t.note}` : ''}</p>
                    <p className={`text-[12.5px] font-medium ${tone}`}>{label}{t.status === 'resolved' && t.outcome ? `: ${t.outcome}` : ''}</p>
                  </div>
                  {!d.supervisor && t.status === 'sent' && <button className="btn btn-line" disabled={!!busy} onClick={() => act(t.id, `/guard/tasks/${t.id}/on-way`, null, 'The supervisor can see you are on the way')}><Spin on={busy === t.id} />On my way</button>}
                  {!d.supervisor && t.status !== 'resolved' && <button className="btn btn-primary" onClick={() => setResolve(t)}>Resolved</button>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {send && <SendDialog alert={send.alert} guards={d.guards} onClose={() => setSend(null)} onSent={load} />}
      {resolve && <ResolveDialog t={resolve} onClose={() => setResolve(null)} onDone={load} />}
    </div>
  );
}
