import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { Check, AlertTriangle, Loader2, Search, Printer } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import { useAutoRefresh } from '../components/live.js';
import { PageHead, Field, Loading, ErrorState, Empty, Info } from '../components/Bits.jsx';
import { dateTime, fmtNum } from '../util.js';

const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const PAYERS = [['cash', 'Self-pay'], ['insurance', 'Private insurance'], ['scheme', 'Government scheme'], ['corporate', 'Corporate']];
const LANGS = ['Telugu', 'Hindi', 'Urdu', 'English', 'Tamil', 'Kannada', 'Marathi', 'Bengali', 'Malayalam', 'Odia'];

function useOptions() {
  const [o, setO] = useState(null);
  const [err, setErr] = useState('');
  const load = () => api('/desk/options').then(setO).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  return { o, err, load };
}

function Seg({ value, onChange, options, label }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={value === k} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  );
}

// ---------------- Register ----------------
const BLANK = { name: '', gender: '', dobMode: 'age', dob: '', age: '', phone: '', city: 'Hyderabad', language: 'Telugu', payer: 'cash', insurer: '', abha: '' };

function Register({ opts, onAdmit }) {
  const toast = useToast();
  const nav = useNavigate();
  const [f, setF] = useState(BLANK);
  const [book, setBook] = useState(false);
  const [visit, setVisit] = useState({ departmentId: '', doctorId: '', mode: 'cash' });
  const [dups, setDups] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? e.target.value : e }));
  const clinicDepts = opts.departments.filter((d) => d.has_opd);
  const docs = opts.doctors.filter((d) => String(d.department_id) === String(visit.departmentId));
  const fee = clinicDepts.find((d) => String(d.id) === String(visit.departmentId))?.opd_fee;

  // The duplicate check runs as soon as there is enough to match on.
  const check = async () => {
    if (!(f.phone.length === 10 || (f.name.trim().length > 3 && f.dob))) return;
    try { const r = await api('/desk/duplicates', { method: 'POST', body: { name: f.name, phone: f.phone, dob: f.dobMode === 'dob' ? f.dob : null } }); setDups(r.length ? r : null); } catch { /* the save checks again */ }
  };

  const submit = async (confirmNew = false) => {
    setBusy(true); setError('');
    try {
      const body = { ...f, dob: f.dobMode === 'dob' ? f.dob : null, age: f.dobMode === 'age' ? f.age : null, confirmNew, visit: book ? visit : null };
      const r = await api('/desk/patients', { method: 'POST', body });
      setDone(r); setDups(null);
      toast(`Registered ${r.name} — ${r.uhid}`);
    } catch (e) {
      if (e.status === 409 && e.data?.duplicates) setDups(e.data.duplicates);
      else setError(e.message);
    } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="card max-w-2xl p-5">
        <div className="flex items-center gap-2 text-sev-ok"><Check className="h-5 w-5" aria-hidden /><span className="text-[15px] font-semibold text-ink">{done.name} is registered</span></div>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-[13.5px] sm:grid-cols-3">
          <div><dt className="text-[12px] text-ink-soft">UHID</dt><dd className="num font-medium">{done.uhid}</dd></div>
          {done.visit && <div><dt className="text-[12px] text-ink-soft">Clinic</dt><dd>{done.visit.department}, token <span className="num font-medium">{done.visit.token}</span></dd></div>}
          {done.visit && <div><dt className="text-[12px] text-ink-soft">Consultation fee</dt><dd>{money(done.visit.fee)} paid · bill {done.visit.billNo}</dd></div>}
        </dl>
        {done.visit && <p className="mt-2 text-[12.5px] text-ink-soft">The patient is now in {done.visit.doctor}'s queue.</p>}
        {done.visit?.billId && <button className="btn btn-line mt-3" onClick={() => window.open(`/print/bill/${done.visit.billId}`, '_blank')}><Printer className="h-4 w-4" aria-hidden />Print receipt</button>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={() => onAdmit(done)}>Admit this patient</button>
          <button className="btn btn-line" onClick={() => nav(`/patients/${done.id}`, { state: { from: '/desk' } })}>Open record</button>
          <button className="btn btn-ghost" onClick={() => { setDone(null); setF(BLANK); setBook(false); }}>Register another</button>
        </div>
      </div>
    );
  }

  return (
    <form className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]" onSubmit={(e) => { e.preventDefault(); submit(false); }} noValidate>
      <div className="card space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" className="sm:col-span-2"><input className="input h-9" value={f.name} onChange={set('name')} onBlur={check} autoComplete="off" /></Field>
          <Field group label="Gender"><Seg label="Gender" value={f.gender} onChange={set('gender')} options={[['F', 'Female'], ['M', 'Male'], ['O', 'Other']]} /></Field>
          <Field group label="Date of birth or age">
            <div className="flex gap-2">
              <Seg label="Date of birth or age" value={f.dobMode} onChange={set('dobMode')} options={[['age', 'Age'], ['dob', 'Date']]} />
              {f.dobMode === 'age'
                ? <input className="input h-9 w-24" inputMode="numeric" placeholder="Years" value={f.age} onChange={set('age')} aria-label="Age in years" />
                : <input className="input h-9" type="date" value={f.dob} onChange={set('dob')} onBlur={check} aria-label="Date of birth" max={new Date().toISOString().slice(0, 10)} />}
            </div>
          </Field>
          <Field label="Mobile number"><input className="input h-9" inputMode="tel" maxLength={10} value={f.phone} onChange={(e) => set('phone')(e.target.value.replace(/\D/g, ''))} onBlur={check} /></Field>
          <Field label="City"><input className="input h-9" value={f.city} onChange={set('city')} /></Field>
          <Field label="Preferred language"><select className="input h-9" value={f.language} onChange={set('language')}>{LANGS.map((l) => <option key={l}>{l}</option>)}</select></Field>
          <Field label="ABHA number" hint="Optional. 14 digits."><input className="input h-9" inputMode="numeric" value={f.abha} onChange={set('abha')} /></Field>
          <Field label="Who pays"><select className="input h-9" value={f.payer} onChange={set('payer')}>{PAYERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          {f.payer !== 'cash' && <Field label={f.payer === 'scheme' ? 'Scheme' : f.payer === 'corporate' ? 'Company' : 'Insurer'}><input className="input h-9" value={f.insurer} onChange={set('insurer')} placeholder={f.payer === 'scheme' ? 'e.g. Aarogyasri' : f.payer === 'insurance' ? 'e.g. Star Health' : ''} /></Field>}
        </div>

        <div className="border-t border-ink-line pt-4">
          <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={book} onChange={(e) => setBook(e.target.checked)} />Book a consultation now</label>
          {book && (
            <div className="mt-3 grid gap-4 sm:grid-cols-3">
              <Field label="Department"><select className="input h-9" value={visit.departmentId} onChange={(e) => setVisit({ ...visit, departmentId: e.target.value, doctorId: '' })}><option value="">Choose</option>{clinicDepts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
              <Field label="Doctor"><select className="input h-9" value={visit.doctorId} onChange={(e) => setVisit({ ...visit, doctorId: e.target.value })} disabled={!docs.length}><option value="">Choose</option>{docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
              <Field label={`Fee${fee ? ` ${money(fee)}` : ''} paid by`}><select className="input h-9" value={visit.mode} onChange={(e) => setVisit({ ...visit, mode: e.target.value })}>{[['cash', 'Cash'], ['card', 'Card'], ['upi', 'UPI']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            </div>
          )}
        </div>
        {error && <p className="rounded-md bg-[#FDECEE] px-3 py-2 text-[13px] text-sev-critical" role="alert">{error}</p>}
        <div className="flex gap-2">
          <button className="btn btn-primary" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Register patient</button>
          <Info label="About the duplicate check">Before saving, Basil checks for an existing record with the same mobile number, or the same name and date of birth, so one patient keeps one history.</Info>
          <button type="button" className="btn btn-ghost" onClick={() => { setF(BLANK); setDups(null); setError(''); }}>Clear</button>
        </div>
      </div>

      <aside className="space-y-3">
        {dups ? (
          <div className="card border-[#FFD8A8] p-4" role="status">
            <div className="flex items-center gap-2 text-[13.5px] font-semibold"><AlertTriangle className="h-4 w-4 text-sev-high" aria-hidden />This person may already be registered</div>
            <p className="mt-1 text-[12.5px] text-ink-soft">Basil found {dups.length === 1 ? 'a record' : `${dups.length} records`} with the same mobile number, or the same name and date of birth. Duplicate records split a patient's history.</p>
            <ul className="mt-3 divide-y divide-ink-line rounded-lg border border-ink-line">
              {dups.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]">
                  <span><span className="font-medium">{d.name}</span><span className="block text-[12px] text-ink-soft">{d.uhid} · {d.age} yrs · {d.phone}{d.samePhone ? ' (same number)' : ''}</span></span>
                  <button type="button" className="btn btn-line h-7 px-2 text-[12px]" onClick={() => onAdmit({ id: d.id, name: d.name, uhid: d.uhid })}>Use this record</button>
                </li>
              ))}
            </ul>
            <button type="button" className="btn btn-ghost mt-2 px-0 text-[12.5px] text-brand-600" onClick={() => submit(true)} disabled={busy}>None of these — register as a new patient</button>
          </div>
        ) : null}
      </aside>
    </form>
  );
}

// ---------------- Admit ----------------
function PatientPicker({ value, onPick }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (q.trim().length < 3) { setRows([]); return undefined; }
    const t = setTimeout(() => api(`/patients?q=${encodeURIComponent(q.trim())}`).then((r) => setRows(r.patients.slice(0, 8))).catch(() => setRows([])), 250);
    return () => clearTimeout(t);
  }, [q]);
  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-ink-line px-3 py-2 text-[13.5px]">
        <span><span className="font-medium">{value.name}</span> <span className="text-ink-soft">{value.uhid}</span></span>
        <button type="button" className="text-[12.5px] text-brand-600" onClick={() => onPick(null)}>Change</button>
      </div>
    );
  }
  return (
    <div>
      <div className="relative"><Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
        <input className="input h-9 pl-8" placeholder="Name, UHID or mobile number" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find the patient" /></div>
      {rows.length > 0 && (
        <ul className="mt-1 divide-y divide-ink-line rounded-lg border border-ink-line">
          {rows.map((p) => (
            <li key={p.id}><button type="button" disabled={!!p.bed} onClick={() => onPick(p)} className="flex w-full items-center justify-between px-3 py-2 text-left text-[13px] hover:bg-surface-hover disabled:opacity-50">
              <span><span className="font-medium">{p.name}</span> <span className="text-ink-soft">{p.uhid} · {p.age}{p.gender}</span></span>
              <span className="text-[12px] text-ink-soft">{p.bed ? `Already in ${p.ward}` : p.phone}</span>
            </button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Admit({ opts, initial, onDone }) {
  const toast = useToast();
  const [patient, setPatient] = useState(initial || null);
  const [f, setF] = useState({ departmentId: '', doctorId: '', wardId: '', bedId: '', payer: '', insurer: '', diagnosis: '', expectedDays: 3 });
  const [beds, setBeds] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  useEffect(() => { setPatient(initial || null); }, [initial]);
  useEffect(() => {
    setBeds([]); setF((x) => ({ ...x, bedId: '' }));
    if (f.wardId) api(`/desk/wards/${f.wardId}/beds`).then(setBeds).catch(() => setBeds([]));
  }, [f.wardId]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const docs = opts.doctors.filter((d) => String(d.department_id) === String(f.departmentId));
  const wards = useMemo(() => [...opts.wards].sort((a, b) => (String(b.department_id) === String(f.departmentId)) - (String(a.department_id) === String(f.departmentId)) || a.name.localeCompare(b.name)), [opts.wards, f.departmentId]);
  const ward = opts.wards.find((w) => String(w.id) === String(f.wardId));

  const submit = async (e) => {
    e.preventDefault();
    if (!patient) { setError('Choose the patient first'); return; }
    setBusy(true); setError('');
    try {
      const r = await api('/desk/admissions', { method: 'POST', body: { ...f, patientId: patient.id, payer: f.payer || undefined } });
      setDone({ ...r, name: patient.name, patientId: patient.id });
      toast(`${patient.name} admitted to ${r.ward}, bed ${r.bed}`);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="card max-w-2xl p-5">
        <div className="flex items-center gap-2"><Check className="h-5 w-5 text-sev-ok" aria-hidden /><span className="text-[15px] font-semibold">{done.name} is admitted</span></div>
        <p className="mt-2 text-[13.5px]">IP number <span className="num font-medium">{done.ipNo}</span> · {done.ward}, bed {done.bed} · under {done.doctor}</p>
        <p className="mt-1 text-[12.5px] text-ink-soft">The doctor has been notified. The bed now shows as occupied on the command centre.</p>
        <div className="mt-4 flex gap-2">
          <Link className="btn btn-primary" to={`/patients/${done.patientId}`} state={{ from: '/desk' }}>Open record</Link>
          <button className="btn btn-line" onClick={() => { setDone(null); setPatient(null); onDone?.(); }}>Admit another</button>
        </div>
      </div>
    );
  }

  return (
    <form className="card max-w-3xl space-y-4 p-5" onSubmit={submit} noValidate>
      <Field label="Patient"><PatientPicker value={patient} onPick={setPatient} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Department"><select className="input h-9" value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value, doctorId: '' })}><option value="">Choose</option>{opts.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
        <Field label="Treating doctor"><select className="input h-9" value={f.doctorId} onChange={set('doctorId')} disabled={!docs.length}><option value="">Choose</option>{docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
        <Field label="Ward" hint={ward ? `${money(ward.bed_rate)} a day` : 'Wards of the chosen department are listed first'}><select className="input h-9" value={f.wardId} onChange={set('wardId')}><option value="">Choose</option>{wards.map((w) => <option key={w.id} value={w.id} disabled={!w.free}>{w.name} — {w.free ? `${w.free} free` : 'full'}</option>)}</select></Field>
        <Field label="Bed"><select className="input h-9" value={f.bedId} onChange={set('bedId')} disabled={!beds.length}><option value="">{f.wardId ? (beds.length ? 'Choose' : 'No free bed') : 'Choose a ward first'}</option>{beds.map((b) => <option key={b.id} value={b.id}>{b.code}</option>)}</select></Field>
        <Field label="Provisional diagnosis" className="sm:col-span-2"><input className="input h-9" value={f.diagnosis} onChange={set('diagnosis')} placeholder="e.g. Acute kidney injury" /></Field>
        <Field label="Who pays" hint="Leave as it is to use what was recorded at registration"><select className="input h-9" value={f.payer} onChange={set('payer')}><option value="">As registered</option>{PAYERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        {f.payer && f.payer !== 'cash' ? <Field label="Insurer, scheme or company"><input className="input h-9" value={f.insurer} onChange={set('insurer')} /></Field> : <Field label="Expected stay (days)"><input className="input h-9" type="number" min={1} max={30} value={f.expectedDays} onChange={set('expectedDays')} /></Field>}
      </div>
      {error && <p className="rounded-md bg-[#FDECEE] px-3 py-2 text-[13px] text-sev-critical" role="alert">{error}</p>}
      <button className="btn btn-primary" disabled={busy || !patient || !f.bedId || !f.doctorId}>{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Admit patient</button>
    </form>
  );
}

// ---------------- Billing and discharge ----------------
const STAGE = {
  admitted: ['In hospital', 'bg-surface-hover text-ink-soft'],
  bill: ['Discharge planned — raise bill', 'bg-brand-100 text-brand-700'],
  payment: ['Payment due', 'bg-[#FFF3E0] text-sev-high'],
  ready: ['Ready to discharge', 'bg-[#E9F6EC] text-sev-ok'],
  discharged: ['Discharged', 'bg-surface-hover text-ink-soft'],
};

function BillPanel({ id, onChange }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [pay, setPay] = useState({ amount: '', mode: 'cash', reference: '' });
  const load = () => api(`/desk/admissions/${id}/charges`).then((r) => { setD(r); setErr(''); if (r.bill) setPay((p) => ({ ...p, amount: String(Math.max(0, r.bill.amount - r.bill.paid)), reference: '' })); }).catch((e) => setErr(e.message));
  useEffect(() => { setD(null); load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (kind, path, body, ok) => {
    setBusy(kind);
    try { await api(path, { method: 'POST', body }); toast(ok); await load(); onChange(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(''); }
  };
  if (err) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={3} />;
  const a = d.admission;
  const b = d.bill;
  const items = b ? b.items : d.preview.items;
  const total = b ? b.amount : d.preview.total;
  const due = b ? b.amount - b.paid : null;
  const credit = a.payer !== 'cash';
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-ink-line px-5 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold">{a.name}</h2>
          <span className={`chip ${STAGE[a.stage][1]}`}>{STAGE[a.stage][0]}</span>
        </div>
        <p className="mt-0.5 text-[12.5px] text-ink-soft">{a.uhid} · {a.ip_no} · {a.ward}{a.bed ? `, bed ${a.bed}` : ''} · {a.doctor} · {credit ? `${a.insurer || a.payer} (credit)` : 'self-pay'}</p>
      </div>
      <div className="space-y-4 px-5 py-4">
        {d.pending.length > 0 && a.stage !== 'discharged' && (
          <p className="flex gap-2 rounded-md bg-[#FFF3E0] px-3 py-2 text-[12.5px] text-sev-high" role="status"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{d.pending.length === 1 ? 'One test result is' : `${d.pending.length} test results are`} still awaited: {d.pending.map((p) => p.name).join(', ')}.</p>
        )}
        {d.summary && (
          <div className="text-[12.5px]"><span className="text-ink-soft">Discharge summary by {d.summary.author_name}: </span>{d.summary.body.diagnosis}{d.summary.body.icd10 ? ` (${d.summary.body.icd10})` : ''}</div>
        )}
        <table className="w-full text-[13px]">
          <thead className="table-head border-b border-ink-line"><tr><th className="pl-0"><span className="inline-flex items-center gap-1">{b ? `Bill ${b.bill_no}` : 'Charges so far (not yet billed)'}{!b && <Info label="How charges are counted">Bed, visits and nursing are counted per day started ({d.preview.days} {d.preview.days === 1 ? 'day' : 'days'} so far). Medicines appear once pharmacy has dispensed them.</Info>}</span></th><th className="text-right">Qty</th><th className="text-right">Rate</th><th className="pr-0 text-right">Amount</th></tr></thead>
          <tbody className="divide-y divide-ink-line">
            {items.map((i, k) => <tr key={k}><td className="py-1.5">{i.label}</td><td className="num py-1.5 text-right">{Number(i.qty)}</td><td className="num py-1.5 text-right">{money(i.rate)}</td><td className="num py-1.5 text-right">{money(i.amount)}</td></tr>)}
          </tbody>
          <tfoot className="border-t border-ink-line font-semibold"><tr><td className="py-2" colSpan={3}>Total</td><td className="num py-2 text-right">{money(total)}</td></tr>
            {b && <tr className="font-normal text-ink-soft"><td colSpan={3}>Paid</td><td className="num text-right">{money(b.paid)}</td></tr>}
            {b && <tr><td colSpan={3}>{credit ? 'To be claimed from payer' : 'Balance due'}</td><td className={`num text-right ${due > 0 && !credit ? 'text-sev-critical' : ''}`}>{money(due)}</td></tr>}
          </tfoot>
        </table>

        {b?.payments.length > 0 && <ul className="text-[12.5px] text-ink-soft">{b.payments.map((p, k) => <li key={k}>{money(p.amount)} by {p.mode.toUpperCase()}{p.reference ? ` (${p.reference})` : ''} · {dateTime(p.received_at)}</li>)}</ul>}

        {a.stage === 'admitted' && <p className="text-[12.5px] text-ink-soft">The final bill can be raised once {a.doctor} plans the discharge.</p>}
        {a.stage === 'bill' && <button className="btn btn-primary" disabled={!!busy} onClick={() => act('bill', `/desk/admissions/${a.id}/bill`, {}, 'Final bill raised')}>{busy === 'bill' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Raise final bill of {money(total)}</button>}
        {b && due > 0 && a.stage !== 'discharged' && (
          <form className="grid gap-3 rounded-lg border border-ink-line p-3 sm:grid-cols-[120px_auto_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); act('pay', `/desk/bills/${b.id}/payments`, { ...pay, amount: Number(pay.amount) }, 'Payment recorded'); }}>
            <Field label={credit ? 'Advance / co-pay' : 'Amount received'}><input className="input" inputMode="numeric" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field group label="Paid by"><Seg label="Paid by" value={pay.mode} onChange={(m) => setPay({ ...pay, mode: m })} options={[['cash', 'Cash'], ['card', 'Card'], ['upi', 'UPI']]} /></Field>
            <Field label="Card slip or UPI reference">{pay.mode === 'cash' ? <span className="block h-8 text-[12.5px] leading-8 text-ink-faint">Not needed for cash</span> : <input className="input" value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} />}</Field>
            <button className="btn btn-line" disabled={!!busy || !Number(pay.amount)}>{busy === 'pay' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Record payment</button>
          </form>
        )}
        {b && a.stage !== 'discharged' && (
          <div className="flex flex-wrap items-center gap-3 border-t border-ink-line pt-3">
            <button className="btn btn-primary" disabled={!!busy || a.stage !== 'ready'} onClick={() => act('dis', `/desk/admissions/${a.id}/discharge`, {}, `${a.name} discharged. The bed is now being cleaned.`)}>
              {busy === 'dis' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Complete discharge
            </button>
            <span className="text-[12.5px] text-ink-soft">{a.stage === 'payment' ? `Collect ${money(due)} first.` : credit && due > 0 ? `${money(due)} will be claimed from ${a.insurer || a.payer}.` : 'Bill settled.'}</span>
          </div>
        )}
        {a.stage === 'discharged' && <p className="text-[13px] text-sev-ok">Discharged {dateTime(a.discharged_at)}.</p>}
        {(b || d.summary) && (
          <div className="flex flex-wrap gap-2 border-t border-ink-line pt-3">
            {b && <button className="btn btn-line" onClick={() => window.open(`/print/bill/${b.id}`, '_blank')}><Printer className="h-4 w-4" aria-hidden />Print bill and receipts</button>}
            {d.summary && <button className="btn btn-line" onClick={() => window.open(`/print/discharge/${a.id}`, '_blank')}><Printer className="h-4 w-4" aria-hidden />Print discharge summary</button>}
          </div>
        )}
      </div>
    </div>
  );
}

function Billing({ focus }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState(focus || null);
  const load = () => api('/desk/inpatients').then((r) => { setRows(r); setErr(''); }).catch((e) => setErr(e.message));
  useAutoRefresh(load, 20000, []);
  useEffect(() => { if (focus) setSel(focus); }, [focus]);
  if (err && !rows) return <ErrorState message={err} onRetry={load} />;
  if (!rows) return <Loading rows={4} />;
  const groups = [['bill', 'payment', 'ready'], ['admitted'], ['discharged']];
  const titles = ['Waiting for billing or discharge', 'In hospital (admitted at this desk)', 'Discharged today'];
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <div className="space-y-4">
        {groups.map((g, gi) => {
          const list = rows.filter((r) => g.includes(r.stage));
          return (
            <section key={gi} className="card overflow-hidden">
              <h2 className="border-b border-ink-line px-4 py-2.5 text-[13.5px] font-semibold">{titles[gi]} <span className="font-normal text-ink-soft">{list.length}</span></h2>
              {list.length === 0 ? <p className="px-4 py-4 text-[12.5px] text-ink-soft">{gi === 0 ? 'No discharges planned yet. They appear here when a doctor plans one.' : 'None.'}</p> : (
                <ul className="divide-y divide-ink-line">
                  {list.map((r) => (
                    <li key={r.id}><button className={`flex w-full items-start justify-between gap-2 px-4 py-2.5 text-left ${String(sel) === String(r.id) ? 'bg-brand-100' : 'hover:bg-surface-hover'}`} onClick={() => setSel(r.id)} aria-pressed={String(sel) === String(r.id)}>
                      <span><span className="text-[13.5px] font-medium">{r.name}</span><span className="block text-[12px] text-ink-soft">{r.ward}{r.bed ? `, ${r.bed}` : ''} · {r.doctor}</span></span>
                      <span className={`chip shrink-0 ${STAGE[r.stage][1]}`}>{STAGE[r.stage][0]}</span>
                    </button></li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      <div>{sel ? <BillPanel id={sel} onChange={load} /> : <div className="card"><Empty>Choose a patient to see the charges, raise the bill and complete the discharge.</Empty></div>}</div>
    </div>
  );
}

// Patients who booked on the Basil app for today. Most check themselves in by scanning the QR at the entrance;
// the desk checks in anyone who cannot.
function AppBookings() {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(null);
  const load = () => api('/appointments').then((r) => { setD(r); setErr(''); }).catch((e) => setErr(e.message));
  useAutoRefresh(load, 8000, ['event']);
  const checkin = async (r) => {
    setBusy(r.id);
    try { await api(`/appointments/${r.id}/checkin`, { method: 'POST' }); toast(`${r.name} checked in. Token ${r.token_no} is now in ${r.doctor}'s queue.`); load(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={4} />;
  const TONE = { Booked: 'text-ink-soft', 'Running late': 'text-sev-high', 'On the way': 'text-brand-600', Arrived: 'text-sev-ok', 'With the doctor': 'text-ink', Done: 'text-ink-faint' };
  return (
    <section className="card overflow-hidden">
      <div className="grid grid-cols-2 gap-3 border-b border-ink-line px-5 py-4 sm:grid-cols-5">
        {[['Booked', d.counts.booked - d.counts.onTheWay], ['On the way', d.counts.onTheWay], ['Arrived', d.counts.waiting], ['With the doctor', d.counts.inConsult], ['Done', d.counts.done]].map(([k, v]) => (
          <div key={k}><p className="text-[12px] text-ink-soft">{k}</p><p className="num text-[22px] font-semibold">{fmtNum(v)}</p></div>
        ))}
      </div>
      {!d.rows.length ? <Empty>No app bookings for today yet.</Empty> : (
        <ul className="divide-y divide-ink-line">
          {d.rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-4 px-5 py-3">
              <span className="w-10 text-center text-[18px] font-semibold num">{r.token_no}</span>
              <div className="min-w-0 flex-1">
                <Link className="text-[14px] font-medium text-ink hover:underline" to={`/patients/${r.patient_id}`} state={{ from: '/desk?tab=app' }}>{r.name}</Link>
                <p className="text-[12.5px] text-ink-soft">{r.uhid} · {r.doctor}, {r.department}</p>
              </div>
              <span className={`text-[13px] font-medium ${TONE[r.stage]}`}>{r.stage}{r.late_minutes ? ` (about ${r.late_minutes} min)` : ''}</span>
              {r.status === 'booked' && <button className="btn btn-line" disabled={busy === r.id} onClick={() => checkin(r)}>Check in</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function Desk() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'register';
  const { state } = useLocation();
  const [admitFor, setAdmitFor] = useState(state?.patient || null);
  const { o, err, load } = useOptions();
  const go = (t, extra = {}) => setParams({ tab: t, ...extra });
  return (
    <div className="space-y-5">
      <PageHead title="Front desk" sub="Register patients, admit them, raise the final bill and complete discharges. Each step is recorded in the audit trail." />
      <div className="seg" role="tablist" aria-label="Front desk">
        {[['register', 'Register'], ['app', 'App bookings'], ['admit', 'Admit'], ['billing', 'Billing and discharge']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => go(k)}>{l}</button>)}
      </div>
      {err ? <ErrorState message={err} onRetry={load} /> : !o ? <Loading rows={4} /> : (
        <>
          {tab === 'app' && <AppBookings />}
          {tab === 'register' && <Register opts={o} onAdmit={(p) => { setAdmitFor(p); go('admit'); }} />}
          {tab === 'admit' && <Admit opts={o} initial={admitFor} onDone={() => setAdmitFor(null)} />}
          {tab === 'billing' && <Billing focus={params.get('admission')} />}
        </>
      )}
      <p className="text-[11.5px] text-ink-faint">{fmtNum(o?.wards?.reduce((s, w) => s + w.free, 0) || 0)} beds free across the hospital right now.</p>
    </div>
  );
}
