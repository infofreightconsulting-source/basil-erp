import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, FlaskConical, HeartPulse, NotebookPen, LogOut as LeaveIcon, BedDouble, Receipt, Loader2 } from 'lucide-react';
import { api, getPatientReport } from '../api.js';
import { useLive } from '../components/live.js';
import { useToast } from '../components/Toast.jsx';
import { Loading, ErrorState, Modal, Field } from '../components/Bits.jsx';
import PatientReport from '../components/PatientReport.jsx';
import { dateTime, ago, SEV } from '../util.js';

const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const ORDER_STATUS = { ordered: ['Ordered', 'text-ink-soft'], collected: ['Sample collected', 'text-brand-700'], resulted: ['Resulted', 'text-ink'], cancelled: ['Cancelled', 'text-ink-faint'] };
const FLAG = { critical: 'text-sev-critical font-semibold', high: 'text-sev-high font-medium', low: 'text-sev-high font-medium', normal: 'text-ink' };

function OrderTests({ patientId, onClose, onSaved }) {
  const toast = useToast();
  const [cat, setCat] = useState(null);
  const [pick, setPick] = useState([]);
  const [priority, setPriority] = useState('routine');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/care/catalogue').then(setCat).catch((e) => toast(e.message, 'error')); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const total = (cat || []).filter((t) => pick.includes(t.code)).reduce((s, t) => s + t.price, 0);
  const save = async () => {
    setBusy(true);
    try { await api(`/care/patients/${patientId}/orders`, { method: 'POST', body: { tests: pick, priority } }); toast(`${pick.length} ${pick.length === 1 ? 'test' : 'tests'} sent to the laboratory`); onSaved(); onClose(); }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Order laboratory tests" onClose={onClose} footer={<>
      <span className="mr-auto text-[12.5px] text-ink-soft">{pick.length ? `${pick.length} selected · ${money(total)} added to the bill` : 'Nothing selected'}</span>
      <button className="btn btn-line" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={!pick.length || busy} onClick={save}>{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Send to laboratory</button>
    </>}>
      {!cat ? <Loading rows={3} /> : (
        <>
          <div className="seg mb-3" role="radiogroup" aria-label="Priority">
            {[['routine', 'Routine'], ['urgent', 'Urgent']].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={priority === k} aria-pressed={priority === k} onClick={() => setPriority(k)}>{l}</button>)}
          </div>
          <ul className="divide-y divide-ink-line rounded-lg border border-ink-line">
            {cat.map((t) => (
              <li key={t.code}><label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-[13.5px] hover:bg-surface-hover">
                <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={pick.includes(t.code)} onChange={() => setPick((p) => (p.includes(t.code) ? p.filter((x) => x !== t.code) : [...p, t.code]))} />
                <span className="flex-1">{t.name}</span><span className="num text-[12.5px] text-ink-soft">{money(t.price)}</span>
              </label></li>
            ))}
          </ul>
          <p className="mt-2 text-[11.5px] text-ink-faint">Demo: a simulated laboratory analyser returns results in about one to two minutes (in a hospital, results arrive from the lab system).</p>
        </>
      )}
    </Modal>
  );
}

function RecordVitals({ patientId, onClose, onSaved }) {
  const toast = useToast();
  const [v, setV] = useState({ hr: '', sbp: '', dbp: '', spo2: '', rr: '', temp: '', consciousness: 'A' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    try { const r = await api(`/care/patients/${patientId}/vitals`, { method: 'POST', body: v }); toast(`Vitals saved. Early warning score ${r.news2}.`); onSaved(); onClose(); }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const num = (k, label, unit) => <Field label={`${label}${unit ? ` (${unit})` : ''}`}><input className="input h-9" inputMode="decimal" value={v[k]} onChange={set(k)} /></Field>;
  return (
    <Modal title="Record vitals" onClose={onClose} footer={<>
      <button className="btn btn-line" onClick={onClose}>Cancel</button>
      <button className="btn btn-primary" disabled={busy || Object.entries(v).some(([k, x]) => k !== 'consciousness' && x === '')} onClick={save}>{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Save vitals</button>
    </>}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {num('hr', 'Pulse', 'per min')}{num('sbp', 'Systolic BP', 'mmHg')}{num('dbp', 'Diastolic BP', 'mmHg')}
        {num('spo2', 'Oxygen saturation', '%')}{num('rr', 'Breathing rate', 'per min')}{num('temp', 'Temperature', '°C')}
        <Field label="Alertness" className="col-span-2 sm:col-span-3">
          <select className="input h-9" value={v.consciousness} onChange={set('consciousness')}>
            <option value="A">Alert</option><option value="C">New confusion</option><option value="V">Responds to voice</option><option value="P">Responds to pain</option><option value="U">Unresponsive</option>
          </select>
        </Field>
      </div>
      <p className="mt-3 text-[11.5px] text-ink-faint">Basil calculates the NEWS2 early warning score and alerts the team if it is 5 or more.</p>
    </Modal>
  );
}

function AddNote({ patientId, onClose, onSaved }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/care/patients/${patientId}/notes`, { method: 'POST', body: { text } }); toast('Note added'); onSaved(); onClose(); }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Add a progress note" onClose={onClose} footer={<><button className="btn btn-line" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || text.trim().length < 3} onClick={save}>Save note</button></>}>
      <textarea className="input h-40 py-2" value={text} onChange={(e) => setText(e.target.value)} aria-label="Note" placeholder="Findings, plan and anything the next shift should know" />
    </Modal>
  );
}

function PlanDischarge({ admission, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ diagnosis: admission.diagnosis || '', icd10: '', treatment: '', medicines: '', advice: '', followUp: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    try { await api(`/care/admissions/${admission.id}/discharge-plan`, { method: 'POST', body: f }); toast('Discharge planned. The front desk can now raise the final bill.'); onSaved(); onClose(); }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal wide title="Plan discharge and write the summary" onClose={onClose} footer={<><button className="btn btn-line" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || f.diagnosis.length < 3 || f.treatment.length < 3} onClick={save}>{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Plan discharge</button></>}>
      <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
        <Field label="Final diagnosis"><input className="input h-9" value={f.diagnosis} onChange={set('diagnosis')} /></Field>
        <Field label="ICD-10 code" hint="Insurers ask for it"><input className="input h-9" value={f.icd10} onChange={set('icd10')} placeholder="e.g. N17.9" /></Field>
        <Field label="Treatment given" className="sm:col-span-2"><textarea className="input h-20 py-2" value={f.treatment} onChange={set('treatment')} /></Field>
        <Field label="Medicines to continue" className="sm:col-span-2"><textarea className="input h-16 py-2" value={f.medicines} onChange={set('medicines')} /></Field>
        <Field label="Advice to the patient"><textarea className="input h-16 py-2" value={f.advice} onChange={set('advice')} /></Field>
        <Field label="Follow-up"><textarea className="input h-16 py-2" value={f.followUp} onChange={set('followUp')} placeholder="e.g. Nephrology clinic in 1 week" /></Field>
      </div>
      <p className="mt-3 text-[11.5px] text-ink-faint">Before the patient leaves, Basil checks for open alerts, results still awaited and results still out of range, and tells you if it finds any.</p>
    </Modal>
  );
}

export default function PatientDetail() {
  const { id } = useParams();
  const { state } = useLocation();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [dialog, setDialog] = useState(null);
  const timer = useRef(null);
  const load = (quiet) => { setErr(''); if (!quiet) setD(null); getPatientReport(Number(id), { fresh: true }).then(setD).catch((e) => setErr(e.message)); };
  useEffect(() => { load(false); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Results, alerts and vitals for this patient appear without a refresh.
  useLive('event', (e) => {
    if (!d || !['lab.collected', 'lab.result', 'vitals.recorded', 'alert.raised', 'ip.discharge', 'bill.finalised'].includes(e.type)) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => load(true), 800);
  });
  const back = state?.from === '/alerts' ? ['/alerts', 'Back to alerts'] : state?.from === '/home' ? ['/home', 'Back to home'] : state?.from === '/desk' ? ['/desk', 'Back to front desk'] : ['/patients', 'Back to patients'];
  if (err && !d) return <ErrorState message={err} onRetry={() => load(false)} />;
  if (!d) return <Loading rows={4} />;
  const { patient: p, admission: a, can = {}, orders = [], notes = [] } = d;
  const summary = notes.find((n) => n.kind === 'discharge_summary');
  const done = () => load(true);
  return (
    <div className="space-y-4">
      <Link to={back[0]} className="inline-flex items-center gap-1 text-[13px] text-brand-600 hover:underline"><ArrowLeft className="h-3.5 w-3.5" aria-hidden />{back[1]}</Link>
      <div className="card card-pad flex flex-wrap items-center gap-5">
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-semibold leading-tight">{p.name}</h1>
          <p className="mt-1 text-[13px] text-ink-soft">{p.age} years, {p.gender === 'F' ? 'female' : p.gender === 'M' ? 'male' : 'other'} · UHID {p.uhid} · ABHA {p.abha || 'not linked'} · synthetic record</p>
        </div>
        {a && (
          <div className="border-l border-ink-line pl-5 text-[13px]">
            <div className="font-medium">{a.ward}, bed {a.bed}</div>
            <div className="mt-0.5 text-ink-soft">{a.department} · {a.doctor}</div>
            <div className="text-ink-soft">Admitted {dateTime(a.admitted_at)}{a.discharge_ordered_at ? ' · discharge planned' : ''}</div>
          </div>
        )}
      </div>

      {(can.order || can.vitals || can.note || can.planDischarge || can.billing || can.admit) && (
        <div className="flex flex-wrap gap-2" aria-label="Actions">
          {can.order && <button className="btn btn-primary" onClick={() => setDialog('order')}><FlaskConical className="h-4 w-4" aria-hidden />Order tests</button>}
          {can.vitals && <button className="btn btn-line" onClick={() => setDialog('vitals')}><HeartPulse className="h-4 w-4" aria-hidden />Record vitals</button>}
          {can.note && <button className="btn btn-line" onClick={() => setDialog('note')}><NotebookPen className="h-4 w-4" aria-hidden />Add note</button>}
          {can.planDischarge && <button className="btn btn-line" onClick={() => setDialog('discharge')}><LeaveIcon className="h-4 w-4" aria-hidden />Plan discharge</button>}
          {can.admit && <Link className="btn btn-primary" to="/desk?tab=admit" state={{ patient: { id: p.id, name: p.name, uhid: p.uhid } }}><BedDouble className="h-4 w-4" aria-hidden />Admit</Link>}
          {can.billing && a && <Link className="btn btn-line" to={`/desk?tab=billing&admission=${a.id}`}><Receipt className="h-4 w-4" aria-hidden />Billing</Link>}
        </div>
      )}

      {(orders.length > 0 || notes.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="card overflow-hidden">
            <h2 className="border-b border-ink-line px-4 py-3 h-section sm:px-5">Tests ordered</h2>
            {orders.length === 0 ? <p className="px-5 py-5 text-[13px] text-ink-soft">No tests ordered.</p> : (
              <ul className="divide-y divide-ink-line">
                {orders.map((o) => (
                  <li key={o.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5 text-[13px] sm:px-5">
                    <span><span className="font-medium">{o.name}</span>{o.priority === 'urgent' && <span className="ml-1.5 text-[11.5px] text-sev-high">Urgent</span>}
                      <span className="block text-[12px] text-ink-soft">Ordered by {o.ordered_by} · {ago(o.ordered_at)}</span></span>
                    {o.status === 'resulted'
                      ? <span className={`num text-right ${FLAG[o.flag]}`}>{o.value} {o.unit}{o.flag !== 'normal' ? ` · ${o.flag}` : ''}</span>
                      : <span className={`text-[12.5px] ${ORDER_STATUS[o.status][1]}`}>{ORDER_STATUS[o.status][0]}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="card overflow-hidden">
            <h2 className="border-b border-ink-line px-4 py-3 h-section sm:px-5">Notes</h2>
            {notes.length === 0 ? <p className="px-5 py-5 text-[13px] text-ink-soft">No notes yet.</p> : (
              <ul className="divide-y divide-ink-line">
                {notes.map((n) => (
                  <li key={n.id} className="px-4 py-3 text-[13px] sm:px-5">
                    <div className="flex justify-between gap-2 text-[12px] text-ink-soft"><span>{n.kind === 'discharge_summary' ? 'Discharge summary' : 'Progress note'} · {n.author_name}</span><span>{dateTime(n.created_at)}</span></div>
                    {n.kind === 'discharge_summary' ? (
                      <dl className="mt-1 grid gap-1 sm:grid-cols-[120px_1fr]">
                        <dt className="text-ink-soft">Diagnosis</dt><dd>{n.body.diagnosis}{n.body.icd10 ? ` (${n.body.icd10})` : ''}</dd>
                        <dt className="text-ink-soft">Treatment</dt><dd>{n.body.treatment}</dd>
                        {n.body.medicines && <><dt className="text-ink-soft">Medicines</dt><dd>{n.body.medicines}</dd></>}
                        {n.body.advice && <><dt className="text-ink-soft">Advice</dt><dd>{n.body.advice}</dd></>}
                        {n.body.followUp && <><dt className="text-ink-soft">Follow-up</dt><dd>{n.body.followUp}</dd></>}
                      </dl>
                    ) : <p className="mt-1 whitespace-pre-wrap">{n.body.text}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {summary && a && <p className="text-[12.5px] text-ink-soft"><span className={`mr-1 inline-block h-2 w-2 rounded-full ${SEV.medium.dot}`} aria-hidden />Discharge planned {ago(a.discharge_ordered_at)}. Waiting for the front desk to bill and discharge.</p>}

      <PatientReport data={d} />

      {dialog === 'order' && <OrderTests patientId={p.id} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog === 'vitals' && <RecordVitals patientId={p.id} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog === 'note' && <AddNote patientId={p.id} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog === 'discharge' && a && <PlanDischarge admission={a} onClose={() => setDialog(null)} onSaved={done} />}
    </div>
  );
}
