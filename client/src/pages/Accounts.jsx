import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import { useAutoRefresh } from '../components/live.js';
import { PageHead, Loading, ErrorState, Empty, Modal, Field, KpiCard, Pager } from '../components/Bits.jsx';
import { inr, crore, date, dateTime } from '../util.js';

function Bars({ title, rows, total, tone }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <section className="card px-5 py-4">
      <div className="flex items-baseline justify-between"><h2 className="h-section">{title}</h2><span className="num text-[14px] font-semibold">{crore(total)}</span></div>
      <ul className="mt-3 space-y-2">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[minmax(0,170px)_minmax(0,1fr)_90px] items-center gap-3 text-[13px]">
            <span className="truncate">{r.label}</span>
            <span className="h-2.5 rounded-full bg-surface-side"><span className={`block h-2.5 rounded-full ${tone}`} style={{ width: `${(r.value / max) * 100}%` }} /></span>
            <span className="num text-right text-ink-soft">{crore(r.value)}</span>
          </li>
        ))}
        {!rows.length && <li className="text-[13px] text-ink-soft">Nothing posted this month yet.</li>}
      </ul>
    </section>
  );
}

function Overview() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const load = () => api('/accounts/overview').then((r) => { setD(r); setErr(''); }).catch((e) => setErr(e.message));
  useAutoRefresh(load, 30000, []);
  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={5} />;
  const b = d.balances;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Bank balance" value={crore(b.bank)} />
        <KpiCard label="Collected at counters, not yet banked" value={crore(b.cash)} note="Cash, card and UPI received today. Moves to the bank when deposited." />
        <KpiCard label="Owed by insurers and TPAs" value={crore(b.insurers)} note="Insured, scheme and corporate bills not yet settled." />
        <KpiCard label="Owed to vendors" value={crore(b.payables)} tone={d.payables.overdue ? 'text-sev-high' : ''} note={`${inr(d.payables.overdue)} overdue; ${inr(d.payables.due7)} due in the next 7 days.`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Bars title={`Income, ${d.monthLabel}`} rows={d.income} total={d.incomeTotal} tone="bg-ink" />
        <Bars title={`Costs, ${d.monthLabel}`} rows={d.expense} total={d.expenseTotal} tone="bg-ink-soft" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Bars title="Owed by insurers, by age" rows={d.ageing} total={d.ageing.reduce((s, r) => s + r.value, 0)} tone="bg-sev-high" />
        <section className="card px-5 py-4 text-[13px]">
          <h2 className="h-section">How these books are kept</h2>
          <p className="mt-2 text-ink-soft">Every bill, payment, goods receipt, vendor payment and ward issue posts itself to the ledger within seconds, as a balanced double entry. Nobody types an entry twice.</p>
          <p className="mt-2 text-ink-soft">Salaries due on the 1st: <b className="text-ink">{crore(d.salaryBill)}</b> for this month (from People).</p>
          <p className="mt-2 text-ink-soft">Stores stock {crore(b.stores)} · pharmacy stock {crore(b.pharmacy)}.</p>
        </section>
      </div>
    </div>
  );
}

function Payables() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [pay, setPay] = useState(null);
  const [f, setF] = useState({ mode: 'neft', reference: '' });
  const load = () => api('/accounts/payables').then((r) => { setRows(r); setErr(''); }).catch((e) => setErr(e.message));
  useAutoRefresh(load, 30000, ['event']);
  const save = async () => {
    try { await api(`/accounts/payables/${pay.id}/pay`, { method: 'POST', body: f }); toast(`${inr(pay.amount - pay.paid)} paid to ${pay.vendor}. Posted to the ledger.`); setPay(null); setF({ mode: 'neft', reference: '' }); load(); }
    catch (e) { toast(e.message, 'error'); }
  };
  if (err && !rows) return <ErrorState message={err} onRetry={load} />;
  if (!rows) return <Loading rows={4} />;
  return (
    <section className="card overflow-hidden">
      <h2 className="h-section border-b border-ink-line px-5 py-3">Vendor bills to pay</h2>
      {rows.length === 0 ? <Empty>Every vendor bill is paid.</Empty> : (
        <ul className="divide-y divide-ink-line">
          {rows.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-4 px-5 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2"><span className="text-[14px] font-semibold">{g.vendor}</span><span className="text-[12.5px] text-ink-soft">Invoice {g.vendor_invoice} · {g.grn_no} · {g.po_no}</span></div>
                {g.possible_duplicate && <div className="mt-1 flex items-center gap-1.5 text-[12.5px] text-sev-high"><AlertTriangle className="h-3.5 w-3.5" />Looks like a bill already received from this vendor. Check before paying.</div>}
              </div>
              <span className={`text-[12.5px] ${g.overdue_days > 0 ? 'font-semibold text-sev-critical' : 'text-ink-soft'}`}>{g.overdue_days > 0 ? `${g.overdue_days} days overdue` : `Due ${date(g.due_on)}`}</span>
              <span className="num w-28 text-right text-[13.5px] font-medium">{inr(g.amount - g.paid)}</span>
              <button className="btn btn-line" onClick={() => setPay(g)}>Record payment</button>
            </li>
          ))}
        </ul>
      )}
      {pay && (
        <Modal title={`Pay ${pay.vendor}`} onClose={() => setPay(null)} footer={<><button className="btn btn-line" onClick={() => setPay(null)}>Cancel</button><button className="btn btn-primary" disabled={f.reference.trim().length < 4} onClick={save}>Record {inr(pay.amount - pay.paid)}</button></>}>
          {pay.possible_duplicate && <p className="mb-3 rounded-md bg-[#FFF3E0] px-3 py-2 text-[12.5px]">The AI found an earlier bill from this vendor with the same invoice number or amount.</p>}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Paid by"><select className="input h-9" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="neft">NEFT</option><option value="rtgs">RTGS</option><option value="cheque">Cheque</option></select></Field>
            <Field label="UTR or cheque number"><input className="input h-9" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
          </div>
          <p className="mt-2 text-[12px] text-ink-soft">Record the payment after it has been made from the bank. Basil does not move money.</p>
        </Modal>
      )}
    </section>
  );
}

function Ledger() {
  const [account, setAccount] = useState('');
  const [page, setPage] = useState(1);
  const [d, setD] = useState(null);
  const load = () => api(`/accounts/ledger?page=${page}${account ? `&account=${account}` : ''}`).then(setD).catch(() => {});
  useAutoRefresh(load, 30000, []);
  useEffect(() => { load(); }, [account, page]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-ink-line px-5 py-3">
        <h2 className="h-section mr-auto">Ledger</h2>
        <select className="input h-8 w-72" value={account} onChange={(e) => { setAccount(e.target.value); setPage(1); }} aria-label="Account">
          <option value="">All accounts</option>{d?.accounts.map((a) => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}
        </select>
      </div>
      {!d ? <Loading rows={6} /> : (
        <ul className="divide-y divide-ink-line">
          {d.rows.map((j) => (
            <li key={j.id} className="grid gap-2 px-5 py-2.5 lg:grid-cols-[140px_minmax(0,1fr)_minmax(0,360px)]">
              <span className="num text-[12.5px] text-ink-soft">{dateTime(j.at)}</span>
              <div className="min-w-0 text-[13px]"><div className="truncate">{j.narration}</div><div className="text-[12px] text-ink-faint">{j.reference} · {j.posted_by === 'auto' ? 'posted automatically' : j.posted_by}</div></div>
              <table className="text-[12.5px]"><tbody>
                {j.lines.map((l, i) => <tr key={i}><td className={`pr-2 ${l.credit ? 'pl-4 text-ink-soft' : ''}`}>{l.name}</td><td className="num w-24 text-right">{l.debit ? inr(l.debit) : ''}</td><td className="num w-24 text-right text-ink-soft">{l.credit ? inr(l.credit) : ''}</td></tr>)}
              </tbody></table>
            </li>
          ))}
        </ul>
      )}
      {d && <div className="border-t border-ink-line px-4"><Pager page={d.page} size={d.size} total={d.total} onPage={setPage} noun="entries" /></div>}
    </section>
  );
}

function TrialBalance() {
  const [d, setD] = useState(null);
  useAutoRefresh(() => api('/accounts/trial-balance').then(setD).catch(() => {}), 60000, []);
  if (!d) return <Loading rows={6} />;
  return (
    <section className="card overflow-hidden">
      <table className="w-full text-[13px]">
        <thead className="table-head bg-surface-hover"><tr><th>Account</th><th className="text-right">Debit</th><th className="text-right">Credit</th></tr></thead>
        <tbody className="divide-y divide-ink-line">
          {d.rows.map((r) => <tr key={r.code}><td className="px-4 py-2"><span className="text-ink-faint">{r.code}</span> {r.name}</td><td className="num px-4 py-2 text-right">{r.debit ? inr(r.debit) : ''}</td><td className="num px-4 py-2 text-right">{r.credit ? inr(r.credit) : ''}</td></tr>)}
          <tr className="font-semibold"><td className="px-4 py-2">Total</td><td className="num px-4 py-2 text-right">{inr(d.debit)}</td><td className="num px-4 py-2 text-right">{inr(d.credit)}</td></tr>
        </tbody>
      </table>
      <p className="border-t border-ink-line px-5 py-2.5 text-[12px] text-ink-soft">{d.debit === d.credit ? 'Debits equal credits: the books balance.' : 'Debits and credits differ — check the latest postings.'}</p>
    </section>
  );
}

export default function Accounts() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'overview';
  return (
    <div className="space-y-5">
      <PageHead title="Accounts" sub="The hospital’s books, kept by Basil as the hospital works: income from billing, costs from stores and payroll, money owed both ways." />
      <div className="seg" role="tablist" aria-label="Accounts">
        {[['overview', 'Overview'], ['payables', 'Vendor bills'], ['ledger', 'Ledger'], ['tb', 'Trial balance']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setParams({ tab: k })}>{l}</button>)}
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'payables' && <Payables />}
      {tab === 'ledger' && <Ledger />}
      {tab === 'tb' && <TrialBalance />}
    </div>
  );
}
