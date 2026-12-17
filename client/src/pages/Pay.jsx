import { useEffect, useRef, useState } from 'react';
import { Search, Sparkles } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import { PageHead, Loading, Empty, KpiCard, Pager, Modal } from '../components/Bits.jsx';
import { inr, crore, fmtNum, date } from '../util.js';

const BANDS = ['Outstanding', 'Good', 'Meets expectations', 'Needs improvement'];
const ROLES = [['doctor', 'Doctors'], ['nurse', 'Nurses'], ['technician', 'Technicians'], ['pharmacist', 'Pharmacists'], ['reception', 'Front office'], ['housekeeping', 'Housekeeping'], ['security', 'Security'], ['admin_staff', 'Administration']];

// Pay review: a suggested increment and bonus for every employee, from their record (attendance, punctuality,
// workload) and experience, by the policy table. People decide; approving updates pay and posts bonuses to Accounts.
export default function Pay() {
  const toast = useToast();
  const [f, setF] = useState({ q: '', department: '', role: '', band: '' });
  const [page, setPage] = useState(1);
  const [d, setD] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const req = useRef(0);
  const load = () => {
    const n = ++req.current;
    api(`/finance/pay?${new URLSearchParams({ ...f, page })}`).then((r) => n === req.current && setD(r)).catch((e) => toast(e.message, 'error'));
  };
  useEffect(() => { const t = setTimeout(load, f.q ? 300 : 0); return () => clearTimeout(t); }, [f, page]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch) => { setF({ ...f, ...patch }); setPage(1); };
  const approve = async (bonus) => {
    setBusy(true);
    try {
      const r = await api('/finance/pay/approve', { method: 'POST', body: { filter: f, bonus, ids: confirm?.ids } });
      toast(`Approved for ${fmtNum(r.people)} ${r.people === 1 ? 'person' : 'people'}. Payroll up ${inr(r.raised)} a month${r.bonus ? `; ${inr(r.bonus)} in bonuses posted to Accounts` : ''}.`);
      setConfirm(null); load();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const filtered = f.q || f.department || f.role || f.band;
  return (
    <div className="space-y-4">
      <PageHead title="Pay review" sub="A suggested increment and bonus for every employee, worked out from their attendance, punctuality and workload over the last 30 days and their years with the hospital. HR and Finance decide; nothing changes until someone approves it." />
      {d && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard label={`Monthly payroll${filtered ? ', this selection' : ''}`} value={crore(d.summary.payroll)} note={`${fmtNum(d.summary.people)} people`} />
          <KpiCard label="Waiting for a decision" value={fmtNum(d.summary.pending)} note={d.cycle} />
          <KpiCard label="Suggested increase a month" value={crore(d.summary.increase)} note={d.summary.payroll ? `${Math.round((d.summary.increase / d.summary.payroll) * 1000) / 10}% of this payroll` : ''} />
          <KpiCard label="Suggested bonuses" value={crore(d.summary.bonus)} note="One-time payout, by performance band." />
        </div>
      )}
      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-3">
          <div className="card flex flex-wrap items-center gap-3 p-3.5">
            <label className="relative min-w-[200px] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" /><input className="input pl-9" placeholder="Name or employee code" value={f.q} onChange={(e) => set({ q: e.target.value })} /></label>
            <select className="input w-44" value={f.role} onChange={(e) => set({ role: e.target.value })} aria-label="Role"><option value="">All roles</option>{ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <select className="input w-52" value={f.department} onChange={(e) => set({ department: e.target.value })} aria-label="Department"><option value="">All departments</option>{d?.departments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
            <select className="input w-48" value={f.band} onChange={(e) => set({ band: e.target.value })} aria-label="Performance"><option value="">All performance bands</option>{BANDS.map((b) => <option key={b} value={b}>{b} {d ? `(${d.summary.bands[b] ?? ''})` : ''}</option>)}</select>
          </div>
          {d && d.summary.pending > 0 && (
            <div className="card flex flex-wrap items-center gap-3 px-4 py-3">
              <Sparkles className="h-4 w-4 text-brand-600" />
              <p className="min-w-0 flex-1 text-[13px]">{fmtNum(d.summary.pending)} {filtered ? 'people in this selection' : 'people'} are waiting: <b>{crore(d.summary.increase)}</b> a month more and <b>{crore(d.summary.bonus)}</b> in bonuses if approved as suggested.</p>
              <button className="btn btn-primary" onClick={() => setConfirm({ ids: null, n: d.summary.pending })}>Review and approve</button>
            </div>
          )}
          <section className="card overflow-hidden">
            {!d ? <Loading rows={8} /> : d.rows.length === 0 ? <Empty>No one matches.</Empty> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] text-[13px]">
                  <thead className="table-head bg-surface-hover"><tr><th className="pl-5">Employee</th><th className="text-right">With us</th><th className="text-right">Score</th><th>Performance</th><th className="text-right">Pay now</th><th className="text-right">Increment</th><th className="text-right">New pay</th><th className="text-right">Bonus</th><th className="pr-5"></th></tr></thead>
                  <tbody className="divide-y divide-ink-line">
                    {d.rows.map((r) => (
                      <tr key={r.id} className="align-top hover:bg-surface-hover">
                        <td className="py-2.5 pl-5"><div className="font-medium">{r.name}</div><div className="text-[12px] text-ink-soft">{r.designation} · {r.department} · {r.emp_code}</div></td>
                        <td className="num px-3 text-right text-ink-soft">{r.years} yrs</td>
                        <td className="num px-3 text-right font-semibold">{r.score}</td>
                        <td className="px-3"><span className={`chip ${r.band === 'Outstanding' ? 'bg-[#EAF6EC] text-sev-ok' : r.band === 'Needs improvement' ? 'bg-[#FFF3E0] text-sev-high' : 'bg-surface-side text-ink'}`}>{r.band}</span>
                          <div className="mt-1 text-[11.5px] text-ink-faint">Attendance {r.parts.attendance}% · on time {r.parts.punctual}% · {r.role_code === 'doctor' ? `${r.seen} patients seen` : `workload ${r.parts.workload}%`}</div></td>
                        <td className="num px-3 text-right">{inr(r.monthly_pay)}</td>
                        <td className="num px-3 text-right">{r.done_this_cycle ? <span className="text-ink-faint">Done</span> : `${r.pct}%`}</td>
                        <td className="num px-3 text-right font-medium">{r.done_this_cycle ? inr(r.monthly_pay) : inr(r.newPay)}</td>
                        <td className="num px-3 text-right text-ink-soft">{r.done_this_cycle ? '—' : r.bonus ? inr(r.bonus) : '—'}</td>
                        <td className="pr-5 text-right">{!r.done_this_cycle && <button className="btn btn-line h-7 px-2.5 text-[12.5px]" onClick={() => setConfirm({ ids: [r.id], n: 1, name: r.name, r })}>Approve</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {d && <Pager page={d.page} size={d.size} total={d.total} onPage={setPage} noun="employees" />}
        </div>
        <aside className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-1 2xl:content-start">
          {d && (
            <section className="card px-4 py-4">
              <h2 className="h-section">Increment policy</h2>
              <p className="mt-1 text-[12px] text-ink-soft">By performance and years with the hospital. Set by HR.</p>
              <table className="mt-3 w-full text-[12px]">
                <thead><tr className="text-ink-soft"><th className="text-left font-medium"></th>{['Under 2 years', '2–5 years', '5–10 years', '10+ years'].map((e) => <th key={e} className="text-right font-medium">{e.replace(' years', ' y')}</th>)}</tr></thead>
                <tbody>{BANDS.map((b) => <tr key={b} className="border-t border-ink-line"><td className="py-1.5">{b}</td>{['Under 2 years', '2–5 years', '5–10 years', '10+ years'].map((e) => <td key={e} className="num text-right">{d.matrix[b][e]}%</td>)}</tr>)}</tbody>
              </table>
              <p className="mt-3 text-[12px] text-ink-soft">Bonus: {BANDS.map((b) => `${b} ${d.bonusRule[b]} × monthly pay`).join(' · ')}.</p>
              <p className="mt-2 text-[12px] text-ink-soft">Score (0–100): attendance 60, punctuality 20, workload 20. Workload for doctors is patients seen against their department; for others, shifts worked.</p>
            </section>
          )}
          {d?.history.length > 0 && (
            <section className="card px-4 py-4">
              <h2 className="h-section">Recent changes</h2>
              <ul className="mt-2 space-y-2 text-[12.5px]">
                {d.history.map((h) => <li key={h.id}><b>{h.name}</b> · {h.kind === 'bonus' ? `bonus ${inr(h.amount)}` : `${h.percent}% → ${inr(h.new_pay)}`}<div className="text-ink-faint">{h.approved_by}, {date(h.approved_at)}</div></li>)}
              </ul>
            </section>
          )}
        </aside>
      </div>
      {confirm && (
        <Modal title={confirm.name ? `Approve for ${confirm.name}` : `Approve for ${fmtNum(confirm.n)} people`} onClose={() => setConfirm(null)}
          footer={<><button className="btn btn-line" onClick={() => setConfirm(null)}>Cancel</button><button className="btn btn-line" disabled={busy} onClick={() => approve(false)}>Increment only</button><button className="btn btn-primary" disabled={busy} onClick={() => approve(true)}>Increment and bonus</button></>}>
          {confirm.r ? (
            <p className="text-[13.5px]">{confirm.r.band}, score {confirm.r.score}, {confirm.r.years} years. Pay goes from {inr(confirm.r.monthly_pay)} to <b>{inr(confirm.r.newPay)}</b> a month ({confirm.r.pct}%){confirm.r.bonus ? <>, with a bonus of <b>{inr(confirm.r.bonus)}</b></> : ''}.</p>
          ) : (
            <p className="text-[13.5px]">Everyone in the current selection who is still waiting gets the suggested increment{d ? <>: <b>{crore(d.summary.increase)}</b> a month more</> : ''}. Bonuses add <b>{d ? crore(d.summary.bonus) : ''}</b>, paid once and posted to Accounts.</p>
          )}
          <p className="mt-2 text-[12px] text-ink-soft">New pay applies from the next payroll. Every change is recorded with the score behind it and who approved it.</p>
        </Modal>
      )}
    </div>
  );
}
