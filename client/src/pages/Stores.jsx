import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2, Sparkles, Plus, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import { useAutoRefresh } from '../components/live.js';
import { PageHead, Loading, ErrorState, Empty, Modal, Field, KpiCard, Pager } from '../components/Bits.jsx';
import { ago, fmtNum, inr, date } from '../util.js';

function Indents() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(null);
  const load = () => api('/stores/indents').then((r) => { setRows(r); setErr(''); }).catch((e) => setErr(e.message));
  useAutoRefresh(load, 15000, ['event']);
  const issue = async (i) => {
    setBusy(i.id);
    try {
      const r = await api(`/stores/indents/${i.id}/issue`, { method: 'POST' });
      toast(r.short.length ? `Issued to ${i.place}. Short: ${r.short.join(', ')}.` : `Issued to ${i.place}.`);
      load();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  if (err && !rows) return <ErrorState message={err} onRetry={load} />;
  if (!rows) return <Loading rows={4} />;
  const open = rows.filter((r) => r.status === 'requested');
  const done = rows.filter((r) => r.status !== 'requested');
  return (
    <section className="card overflow-hidden">
      <h2 className="h-section border-b border-ink-line px-5 py-3">Ward requests <span className="font-normal text-ink-soft">{open.length} waiting</span></h2>
      {open.length === 0 ? <Empty>No requests waiting. Wards’ requests appear here as they are made.</Empty> : (
        <ul className="divide-y divide-ink-line">
          {open.map((i) => (
            <li key={i.id} className="grid gap-3 px-5 py-3.5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
              <div className="min-w-0">
                <div className="text-[14px] font-semibold">{i.place}</div>
                <div className="text-[12.5px] text-ink-soft">{i.requested_by} · {ago(i.created_at)}</div>
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {i.lines.map((l) => <li key={l.code} className={`chip ${l.stock < l.qty ? 'bg-[#FDECEE] text-sev-critical' : 'bg-surface-side text-ink'}`}>{l.name} × {l.qty}{l.stock < l.qty ? ` (only ${l.stock})` : ''}</li>)}
                </ul>
              </div>
              <button className="btn btn-primary" disabled={busy === i.id} onClick={() => issue(i)}>{busy === i.id && <Loader2 className="h-4 w-4 animate-spin" />}Issue</button>
            </li>
          ))}
        </ul>
      )}
      {done.length > 0 && (
        <details className="border-t border-ink-line">
          <summary className="cursor-pointer px-5 py-3 text-[13px] text-ink-soft">Issued in the last 24 hours ({done.length})</summary>
          <ul className="divide-y divide-ink-line">
            {done.map((i) => <li key={i.id} className="px-5 py-2.5 text-[13px]"><b>{i.place}</b> · {i.lines.map((l) => `${l.name} × ${l.issued ?? l.qty}`).join(', ')} <span className="text-ink-soft">· {i.issued_by} {ago(i.issued_at)}</span></li>)}
          </ul>
        </details>
      )}
    </section>
  );
}

function Stock({ onOrder }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const load = () => api('/stores/stock').then((r) => { setRows(r); setErr(''); }).catch((e) => setErr(e.message));
  useAutoRefresh(load, 30000, []);
  if (err && !rows) return <ErrorState message={err} onRetry={load} />;
  if (!rows) return <Loading rows={5} />;
  const risk = rows.filter((r) => r.at_risk);
  return (
    <div className="space-y-4">
      {risk.length > 0 && (
        <section className="card border-[#F5C26B] px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2"><Sparkles className="mt-0.5 h-4 w-4 text-sev-high" /><div>
              <p className="text-[14px] font-semibold">{risk.length} {risk.length === 1 ? 'item runs' : 'items run'} out before a delivery could arrive</p>
              <p className="text-[12.5px] text-ink-soft">Worked out from what wards used in the last 14 days and each vendor’s delivery time. Basil has drafted the orders; you check and send them.</p>
            </div></div>
            <button className="btn btn-primary" onClick={() => onOrder(risk)}>Review suggested orders</button>
          </div>
        </section>
      )}
      <section className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-[13px]">
            <thead className="table-head bg-surface-hover"><tr><th>Item</th><th>Category</th><th className="text-right">In store</th><th className="text-right">Used a day</th><th className="text-right">Lasts</th><th className="text-right">On order</th><th>Vendor</th></tr></thead>
            <tbody className="divide-y divide-ink-line">
              {rows.map((r) => (
                <tr key={r.code}>
                  <td className="px-4 py-2 font-medium">{r.name}</td>
                  <td className="px-4 py-2 text-ink-soft">{r.category}</td>
                  <td className="num px-4 py-2 text-right">{fmtNum(r.stock)} <span className="text-ink-soft">{r.unit}s</span></td>
                  <td className="num px-4 py-2 text-right text-ink-soft">{r.per_day}</td>
                  <td className={`num px-4 py-2 text-right ${r.at_risk ? 'font-semibold text-sev-critical' : r.days_left < 10 ? 'text-sev-high' : ''}`}>{r.days_left} {r.days_left === 1 ? 'day' : 'days'}</td>
                  <td className="num px-4 py-2 text-right text-ink-soft">{r.on_order ? fmtNum(r.on_order) : '—'}</td>
                  <td className="px-4 py-2 text-ink-soft">{r.vendor} · {r.lead_days} days</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function NewPo({ vendors, items, start, onClose, onSaved }) {
  const toast = useToast();
  const firstVendor = start?.[0]?.vendor_id || vendors[0]?.id;
  const [vendorId, setVendorId] = useState(firstVendor);
  const [lines, setLines] = useState((start || []).filter((s) => s.vendor_id === firstVendor).map((s) => ({ code: s.code, qty: s.suggest, rate: s.price })));
  const [busy, setBusy] = useState(false);
  const byCode = Object.fromEntries(items.map((i) => [i.code, i]));
  const total = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0);
  const set = (i, k, v) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: k === 'code' ? v : v.replace(/\D/g, '') } : l)));
  const save = async () => {
    setBusy(true);
    try {
      const r = await api('/stores/purchase-orders', { method: 'POST', body: { vendorId, lines: lines.map((l) => ({ code: l.code, qty: Number(l.qty), rate: Number(l.rate) })) } });
      toast(`Purchase order ${r.poNo} sent.`); onSaved(); onClose();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal wide title="New purchase order" onClose={onClose}
      footer={<><span className="mr-auto text-[13px]">Total <b className="num">{inr(total)}</b></span><button className="btn btn-line" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || !lines.length || !total} onClick={save}>Send order</button></>}>
      <Field label="Vendor"><select className="input h-9" value={vendorId} onChange={(e) => setVendorId(Number(e.target.value))}>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name} — {v.category}, delivers in {v.lead_days} days</option>)}</select></Field>
      <div className="mt-3 space-y-2">
        {lines.map((l, i) => {
          const it = byCode[l.code];
          const dear = it && Number(l.rate) > it.price * 1.1;
          return (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_90px_100px_32px] items-end gap-2">
              <Field label={i === 0 ? 'Item' : undefined}><select className="input h-9" value={l.code} onChange={(e) => set(i, 'code', e.target.value)}>{items.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select></Field>
              <Field label={i === 0 ? 'Quantity' : undefined}><input className="input h-9" inputMode="numeric" value={l.qty} onChange={(e) => set(i, 'qty', e.target.value)} /></Field>
              <Field label={i === 0 ? 'Rate (₹)' : undefined}><input className={`input h-9 ${dear ? 'border-sev-high' : ''}`} inputMode="numeric" value={l.rate} onChange={(e) => set(i, 'rate', e.target.value)} /></Field>
              <button className="mb-0.5 rounded-md p-2 text-ink-soft hover:bg-surface-hover" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 className="h-4 w-4" /></button>
              {dear && <p className="col-span-4 -mt-1 text-[12px] text-sev-high">{Math.round(((l.rate - it.price) / it.price) * 100)}% above the last price of {inr(it.price)}. Accounts will be asked to confirm it.</p>}
            </div>
          );
        })}
      </div>
      <button className="btn btn-line mt-3 h-8 text-[12.5px]" onClick={() => setLines([...lines, { code: items[0].code, qty: '', rate: String(items[0].price) }])}><Plus className="h-4 w-4" />Add item</button>
      {start?.some((s) => s.vendor_id !== firstVendor) && <p className="mt-3 text-[12px] text-ink-soft">Other suggested items come from other vendors: send this order, then open the next suggestion.</p>}
    </Modal>
  );
}

function Orders({ start, clearStart }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [items, setItems] = useState([]);
  const [err, setErr] = useState('');
  const [creating, setCreating] = useState(false);
  const [receive, setReceive] = useState(null);
  const [inv, setInv] = useState('');
  const [page, setPage] = useState(1);
  const load = (pg = page) => Promise.all([api(`/stores/purchase-orders?page=${pg}`), api('/stores/stock')]).then(([r, s]) => { setD(r); setItems(s); setErr(''); }).catch((e) => setErr(e.message));
  useAutoRefresh(() => load(), 30000, []);
  const doReceive = async () => {
    try { const r = await api(`/stores/purchase-orders/${receive.id}/receive`, { method: 'POST', body: { invoice: inv } }); toast(`Goods received (${r.grnNo}). Stock and accounts are updated.`); setReceive(null); setInv(''); load(); }
    catch (e) { toast(e.message, 'error'); }
  };
  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={4} />;
  const showNew = creating || !!start;
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-ink-line px-5 py-3">
        <h2 className="h-section">Purchase orders</h2>
        <button className="btn btn-primary h-8" onClick={() => setCreating(true)}><Plus className="h-4 w-4" />New order</button>
      </div>
      <ul className="divide-y divide-ink-line">
        {d.orders.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center gap-4 px-5 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2"><span className="text-[14px] font-semibold">{o.vendor}</span><span className="text-[12.5px] text-ink-soft">{o.po_no} · {date(o.created_at)} · {o.created_by}</span></div>
              <div className="text-[12.5px] text-ink-soft">{o.lines.map((l) => `${l.name} × ${fmtNum(l.qty)}`).join(', ')}</div>
            </div>
            <span className="num text-[13.5px] font-medium">{inr(o.total)}</span>
            {o.status === 'sent'
              ? <><span className="text-[12.5px] text-ink-soft">Expected {date(o.expected_on)}</span><button className="btn btn-line" onClick={() => setReceive(o)}>Receive goods</button></>
              : <span className="text-[12.5px] text-ink-soft">{o.status === 'received' ? `Received ${date(o.received_at)} · ${o.grn_no}` : 'Cancelled'}</span>}
          </li>
        ))}
      </ul>
      <div className="border-t border-ink-line px-4"><Pager page={d.page} size={d.size} total={d.total} onPage={(p) => { setPage(p); load(p); }} noun="orders" /></div>
      {showNew && <NewPo vendors={d.vendors} items={items} start={start} onClose={() => { setCreating(false); clearStart(); }} onSaved={load} />}
      {receive && (
        <Modal title={`Receive goods — ${receive.po_no}`} onClose={() => setReceive(null)}
          footer={<><button className="btn btn-line" onClick={() => setReceive(null)}>Cancel</button><button className="btn btn-primary" disabled={inv.trim().length < 3} onClick={doReceive}>Receive and add to stock</button></>}>
          <p className="text-[13px] text-ink-soft">{receive.vendor} · {inr(receive.total)}</p>
          <Field label="Vendor invoice number" className="mt-3"><input className="input h-9" value={inv} onChange={(e) => setInv(e.target.value)} /></Field>
          <p className="mt-2 text-[12px] text-ink-soft">Receiving adds the stock, creates the goods receipt and posts the bill to Accounts. The AI checks it against earlier invoices from this vendor.</p>
        </Modal>
      )}
    </section>
  );
}

export default function Stores() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'indents';
  const [start, setStart] = useState(null);
  const [kpi, setKpi] = useState(null);
  useAutoRefresh(() => Promise.all([api('/stores/stock'), api('/stores/indents'), api('/stores/purchase-orders?status=sent')]).then(([s, i, p]) => setKpi({
    risk: s.filter((x) => x.at_risk).length, value: s.reduce((t, x) => t + x.stock * x.price, 0), waiting: i.filter((x) => x.status === 'requested').length, onOrder: p.total,
  })).catch(() => {}), 30000, ['event']);
  return (
    <div className="space-y-5">
      <PageHead title="Stores and purchase" sub="Everything the hospital uses that is not a medicine: ward requests, stock, and orders to vendors. Goods received post to Accounts by themselves." />
      {kpi && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard label="Ward requests waiting" value={kpi.waiting} />
          <KpiCard label="Will run out before delivery" value={kpi.risk} tone={kpi.risk ? 'text-sev-critical' : ''} />
          <KpiCard label="Orders on the way" value={kpi.onOrder} />
          <KpiCard label="Stock value" value={inr(kpi.value)} />
        </div>
      )}
      <div className="seg" role="tablist" aria-label="Stores">
        {[['indents', 'Ward requests'], ['stock', 'Stock'], ['orders', 'Purchase orders']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setParams({ tab: k })}>{l}</button>)}
      </div>
      {tab === 'indents' && <Indents />}
      {tab === 'stock' && <Stock onOrder={(risk) => { setStart(risk); setParams({ tab: 'orders' }); }} />}
      {tab === 'orders' && <Orders start={start} clearStart={() => setStart(null)} />}
    </div>
  );
}
