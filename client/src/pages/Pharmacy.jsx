import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Loader2, Search } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import { useAutoRefresh } from '../components/live.js';
import { PageHead, Loading, ErrorState, Empty, Modal, Field } from '../components/Bits.jsx';
import { ago, fmtNum } from '../util.js';

const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const FREQ = { OD: 'once a day', BD: 'twice a day', TDS: 'three times a day', QID: 'four times a day', HS: 'at bedtime', SOS: 'when needed', STAT: 'once, now' };

function Queue() {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(null);
  const [qty, setQty] = useState({});
  const load = () => api('/pharmacy/queue').then((r) => { setD(r); setErr(''); }).catch((e) => setErr(e.message));
  useAutoRefresh(load, 15000, []);
  const dispense = async (m) => {
    setBusy(m.id);
    const before = d;
    setD({ ...d, queue: d.queue.filter((x) => x.id !== m.id) });
    try {
      const r = await api(`/pharmacy/orders/${m.id}/dispense`, { method: 'POST', body: { quantity: Number(qty[m.id] ?? m.quantity) } });
      toast(`${m.drug} dispensed. ${fmtNum(r.stock)} left in stock.`);
      load();
    } catch (e) { setD(before); toast(e.message, 'error'); } finally { setBusy(null); }
  };
  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={4} />;
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-line px-5 py-3">
        <h2 className="h-section">Waiting to be dispensed <span className="font-normal text-ink-soft">{d.queue.length}</span></h2>
        <span className="text-[12.5px] text-ink-soft">Dispensed today: {fmtNum(d.today.n)} · {money(d.today.value)}</span>
      </div>
      {d.queue.length === 0 ? <Empty>Nothing waiting. Prescriptions appear here as soon as a doctor writes them.</Empty> : (
        <ul className="divide-y divide-ink-line">
          {d.queue.map((m) => {
            const short = m.stock < m.quantity;
            return (
              <li key={m.id} className="grid gap-3 px-5 py-3.5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <span className="text-[14px] font-semibold">{m.drug} {m.strength}</span>
                    <span className="text-[12.5px] text-ink-soft">{m.dose}, {m.route}, {FREQ[m.frequency]}{m.frequency !== 'STAT' ? ` for ${m.days} ${m.days === 1 ? 'day' : 'days'}` : ''}</span>
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-ink-soft">
                    <Link className="text-brand-600 hover:underline" to={`/patients/${m.patient_id}`} state={{ from: '/pharmacy' }}>{m.patient}</Link> · {m.uhid}{m.ward ? ` · ${m.ward}, bed ${m.bed}` : ''} · {m.doctor} · {ago(m.ordered_at)}
                  </div>
                  {m.instructions && <div className="mt-0.5 text-[12.5px]">Note: {m.instructions}</div>}
                  {m.warnings.length > 0 && (
                    <div className="mt-2 rounded-md bg-[#FFF3E0] px-3 py-2 text-[12.5px] text-sev-high">
                      <div className="flex items-center gap-1.5 font-medium"><AlertTriangle className="h-3.5 w-3.5" aria-hidden />Prescribed despite a warning</div>
                      <ul className="mt-0.5 list-disc pl-5 text-ink">{m.warnings.map((w, i) => <li key={i}>{w.message}</li>)}</ul>
                      <div className="mt-1 text-ink">Doctor's reason: “{m.override_reason}”</div>
                    </div>
                  )}
                </div>
                <div className="flex items-end gap-2">
                  <Field label={`Quantity (${m.unit}s)`}><input className="input w-24" inputMode="numeric" value={qty[m.id] ?? m.quantity} onChange={(e) => setQty({ ...qty, [m.id]: e.target.value.replace(/\D/g, '') })} /></Field>
                  <div className="pb-1.5 text-[12px] text-ink-soft">{fmtNum(m.stock)} in stock</div>
                  <button className="btn btn-primary" disabled={busy === m.id || short} onClick={() => dispense(m)} title={short ? 'Not enough stock' : undefined}>
                    {busy === m.id && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{short ? 'Out of stock' : 'Dispense'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Receive({ drug, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ quantity: '', reference: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/pharmacy/stock/${drug.code}/receive`, { method: 'POST', body: { quantity: Number(f.quantity), reference: f.reference } }); toast('Stock received'); onSaved(); onClose(); }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Receive stock — ${drug.name} ${drug.strength}`} onClose={onClose} footer={<><button className="btn btn-line" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || !Number(f.quantity) || f.reference.trim().length < 3} onClick={save}>Add to stock</button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Quantity (${drug.unit}s)`}><input className="input h-9" inputMode="numeric" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Supplier invoice or GRN number"><input className="input h-9" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
      </div>
      <p className="mt-2 text-[12px] text-ink-soft">Currently {fmtNum(drug.stock)} in stock. Reorder level {fmtNum(drug.reorder_level)}.</p>
    </Modal>
  );
}

function Stock() {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [low, setLow] = useState(false);
  const [receive, setReceive] = useState(null);
  const load = () => api('/pharmacy/stock').then((r) => { setRows(r); setErr(''); }).catch((e) => setErr(e.message));
  useAutoRefresh(load, 30000, []);
  if (err && !rows) return <ErrorState message={err} onRetry={load} />;
  if (!rows) return <Loading rows={4} />;
  const list = rows.filter((d) => (!low || d.stock <= d.reorder_level) && (!q || `${d.name} ${d.strength}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-ink-line px-5 py-3">
        <label className="relative min-w-[220px] flex-1"><span className="sr-only">Search medicines</span><Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden /><input className="input pl-8" placeholder="Search medicines" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={low} onChange={(e) => setLow(e.target.checked)} />Only below reorder level</label>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-[13px]">
          <thead className="table-head bg-surface-hover"><tr><th>Medicine</th><th>Form</th><th className="text-right">Price</th><th className="text-right">In stock</th><th className="text-right">Reorder at</th><th className="text-right">Used, 7 days</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-ink-line">
            {list.map((d) => {
              const isLow = d.stock <= d.reorder_level;
              return (
                <tr key={d.code}>
                  <td className="px-4 py-2"><span className="font-medium">{d.name}</span> <span className="text-ink-soft">{d.strength}</span></td>
                  <td className="px-4 py-2 text-ink-soft">{d.form}</td>
                  <td className="num px-4 py-2 text-right">{money(d.price)}</td>
                  <td className={`num px-4 py-2 text-right ${isLow ? 'font-semibold text-sev-critical' : ''}`}>{fmtNum(d.stock)}{isLow && <span className="ml-1.5 text-[11.5px] font-normal">low</span>}</td>
                  <td className="num px-4 py-2 text-right text-ink-soft">{fmtNum(d.reorder_level)}</td>
                  <td className="num px-4 py-2 text-right text-ink-soft">{fmtNum(d.used_7d)}</td>
                  <td className="px-4 py-2 text-right"><button className="btn btn-line h-7 px-2.5 text-[12.5px]" onClick={() => setReceive(d)}>Receive stock</button></td>
                </tr>
              );
            })}
            {list.length === 0 && <tr><td colSpan={7}><Empty>No medicines match.</Empty></td></tr>}
          </tbody>
        </table>
      </div>
      {receive && <Receive drug={receive} onClose={() => setReceive(null)} onSaved={load} />}
    </section>
  );
}

export default function Pharmacy() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'queue';
  return (
    <div className="space-y-5">
      <PageHead title="Pharmacy" sub="Dispense what doctors prescribe and keep stock. Dispensed medicines go on the patient's bill automatically." />
      <div className="seg" role="tablist" aria-label="Pharmacy">
        {[['queue', 'Dispensing queue'], ['stock', 'Stock']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setParams({ tab: k })}>{l}</button>)}
      </div>
      {tab === 'queue' ? <Queue /> : <Stock />}
    </div>
  );
}
