import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Sparkles } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import { useAutoRefresh } from '../components/live.js';
import { PageHead, Loading, ErrorState, Empty, Modal, Field, KpiCard, Pager } from '../components/Bits.jsx';
import { fmtNum, date, ago } from '../util.js';

const STATUS = { present: 'Present', late: 'Late', absent: 'Absent', leave: 'On leave', off: 'Weekly off' };

function Today() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const load = () => api('/hr/today').then((r) => { setD(r); setErr(''); }).catch((e) => setErr(e.message));
  useAutoRefresh(load, 60000, []);
  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={5} />;
  const wards = d.wards.filter((w) => w.rostered > 0);
  const short = wards.filter((w) => w.on_duty < w.needed);
  const max = Math.max(...wards.map((w) => Math.max(w.on_duty, w.needed)), 1);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard label="On duty today" value={fmtNum(d.totals.present)} note={`Of ${fmtNum(d.totals.rostered)} rostered for shifts that have started. Headcount ${fmtNum(d.headcount)}.`} />
        <KpiCard label="Late today" value={fmtNum(d.totals.late)} />
        <KpiCard label="Absent" value={fmtNum(d.totals.absent)} tone={d.totals.absent ? 'text-sev-high' : ''} />
        <KpiCard label="On leave" value={fmtNum(d.totals.on_leave)} />
        <KpiCard label="Wards short of nurses" value={short.length} tone={short.length ? 'text-sev-critical' : ''} note="Nurses on duty against what each ward’s patients need right now." />
      </div>
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-ink-line px-5 py-3">
          <h2 className="h-section">Nurses on duty, ward by ward <span className="font-normal text-ink-soft">{d.shiftLabel}</span></h2>
          <span className="text-[12.5px] text-ink-soft">Float pool and OPD nurses on duty: <b className="text-ink">{d.pool}</b></span>
        </div>
        <ul className="divide-y divide-ink-line">
          {wards.map((w) => {
            const gap = w.needed - w.on_duty;
            return (
              <li key={w.id} className="grid grid-cols-[minmax(0,200px)_minmax(0,1fr)_auto] items-center gap-4 px-5 py-2.5">
                <div className="min-w-0"><div className="truncate text-[13.5px] font-medium">{w.name}</div><div className="text-[12px] text-ink-soft">{w.patients} patients · needs {w.needed}</div></div>
                <div className="relative h-3 rounded-full bg-surface-side" aria-hidden>
                  <div className={`absolute inset-y-0 left-0 rounded-full ${gap > 0 ? 'bg-sev-critical' : 'bg-ink'}`} style={{ width: `${(w.on_duty / max) * 100}%` }} />
                  <div className="absolute -top-1 h-5 w-0.5 bg-brand-600" style={{ left: `${(w.needed / max) * 100}%` }} />
                </div>
                <div className={`w-36 text-right text-[12.5px] ${gap > 0 ? 'font-semibold text-sev-critical' : 'text-ink-soft'}`}>
                  {w.on_duty} on duty{gap > 0 ? ` · ${gap} short` : ''}
                  {(w.absent > 0 || w.on_leave > 0) && <div className="font-normal text-ink-faint">{w.absent} absent · {w.on_leave} on leave</div>}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="border-t border-ink-line px-5 py-2.5 text-[12px] text-ink-soft">The blue mark is what the ward needs: one nurse for every 2 patients in intensive care, 3 in high dependency, 6 on a general ward.</p>
      </section>
      <section className="card overflow-hidden">
        <h2 className="h-section border-b border-ink-line px-5 py-3">Attendance by department today</h2>
        <table className="w-full text-[13px]">
          <thead className="table-head bg-surface-hover"><tr><th>Department</th><th className="text-right">Rostered</th><th className="text-right">Present</th><th className="text-right">Absent</th><th className="text-right">On leave</th></tr></thead>
          <tbody className="divide-y divide-ink-line">
            {d.depts.map((x) => <tr key={x.name}><td className="px-4 py-2">{x.name}</td><td className="num px-4 py-2 text-right">{x.rostered}</td><td className="num px-4 py-2 text-right">{x.present}</td><td className={`num px-4 py-2 text-right ${x.absent ? 'text-sev-high' : 'text-ink-soft'}`}>{x.absent}</td><td className="num px-4 py-2 text-right text-ink-soft">{x.on_leave}</td></tr>)}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Leave() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [reject, setReject] = useState(null);
  const [note, setNote] = useState('');
  const load = () => api('/hr/leave').then((r) => { setRows(r); setErr(''); }).catch((e) => setErr(e.message));
  useAutoRefresh(load, 30000, ['event']);
  const decide = async (l, decision, n = '') => {
    try { await api(`/hr/leave/${l.id}/decide`, { method: 'POST', body: { decision, note: n } }); toast(decision === 'approve' ? `Leave approved for ${l.name}.` : `Leave not approved for ${l.name}.`); setReject(null); setNote(''); load(); }
    catch (e) { toast(e.message, 'error'); }
  };
  if (err && !rows) return <ErrorState message={err} onRetry={load} />;
  if (!rows) return <Loading rows={4} />;
  const pending = rows.filter((r) => r.status === 'pending');
  const decided = rows.filter((r) => r.status !== 'pending');
  return (
    <section className="card overflow-hidden">
      <h2 className="h-section border-b border-ink-line px-5 py-3">Leave requests <span className="font-normal text-ink-soft">{pending.length} waiting</span></h2>
      {pending.length === 0 ? <Empty>No requests waiting.</Empty> : (
        <ul className="divide-y divide-ink-line">
          {pending.map((l) => (
            <li key={l.id} className="grid gap-3 px-5 py-3.5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2"><span className="text-[14px] font-semibold">{l.name}</span><span className="text-[12.5px] text-ink-soft">{l.designation} · {l.ward || l.department} · {l.emp_code}</span></div>
                <div className="text-[13px]">{l.kind[0].toUpperCase() + l.kind.slice(1)} leave, {date(l.from_s)}{l.days > 1 ? ` – ${date(l.to_s)}` : ''} ({l.days} {l.days === 1 ? 'day' : 'days'}) · “{l.reason}” <span className="text-ink-soft">· asked {ago(l.created_at)}</span></div>
                <div className="text-[12px] text-ink-soft">Balance: casual {l.cl_left}, sick {l.sl_left}, earned {l.el_left}</div>
                {l.impact && (
                  <div className={`mt-1.5 flex items-start gap-1.5 rounded-md px-3 py-2 text-[12.5px] ${l.impact.short ? 'bg-[#FFF3E0] text-ink' : 'bg-surface-side text-ink-soft'}`}>
                    <Sparkles className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${l.impact.short ? 'text-sev-high' : ''}`} />
                    {l.impact.short
                      ? <span>If approved, {l.impact.ward} ({l.shift} shift) has about <b>{l.impact.left}</b> nurses for the <b>{l.impact.needed}</b> its patients need{l.impact.away ? `; ${l.impact.away} already on leave` : ''}.</span>
                      : <span>{l.impact.ward} stays covered: about {l.impact.left} nurses for the {l.impact.needed} needed.</span>}
                  </div>
                )}
              </div>
              <div className="flex gap-2"><button className="btn btn-line" onClick={() => setReject(l)}>Don’t approve</button><button className="btn btn-primary" onClick={() => decide(l, 'approve')}>Approve</button></div>
            </li>
          ))}
        </ul>
      )}
      {decided.length > 0 && (
        <details className="border-t border-ink-line">
          <summary className="cursor-pointer px-5 py-3 text-[13px] text-ink-soft">Decided in the last 3 days ({decided.length})</summary>
          <ul className="divide-y divide-ink-line">{decided.map((l) => <li key={l.id} className="px-5 py-2 text-[13px]"><b>{l.name}</b> · {l.days} {l.days === 1 ? 'day' : 'days'} from {date(l.from_s)} · {l.status === 'approved' ? 'Approved' : 'Not approved'} by {l.decided_by}{l.decision_note ? ` — ${l.decision_note}` : ''}</li>)}</ul>
        </details>
      )}
      {reject && (
        <Modal title={`Don’t approve — ${reject.name}`} onClose={() => setReject(null)} footer={<><button className="btn btn-line" onClick={() => setReject(null)}>Cancel</button><button className="btn btn-primary" disabled={note.trim().length < 3} onClick={() => decide(reject, 'reject', note)}>Send</button></>}>
          <Field label="Reason (shared with the employee)"><textarea className="input min-h-[80px] py-2" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </Modal>
      )}
    </section>
  );
}

function Directory() {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [d, setD] = useState(null);
  const rows = d?.rows;
  const load = (pg = page) => api(`/hr/people?q=${encodeURIComponent(q)}&page=${pg}`).then(setD).catch(() => {});
  useAutoRefresh(() => load(), 120000, []);
  useEffect(() => { const t = setTimeout(() => { setPage(1); load(1); }, 300); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="card overflow-hidden">
      <div className="border-b border-ink-line px-5 py-3">
        <form onSubmit={(e) => { e.preventDefault(); load(1); }} className="relative max-w-md"><Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" /><input className="input pl-8" placeholder="Search by name, employee code, designation or department" value={q} onChange={(e) => setQ(e.target.value)} /></form>
      </div>
      {!rows ? <Loading rows={5} /> : rows.length === 0 ? <Empty>No one matches.</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-[13px]">
            <thead className="table-head bg-surface-hover"><tr><th>Name</th><th>Designation</th><th>Department / ward</th><th>Shift</th><th>Joined</th><th className="text-right">Attendance, 30 days</th><th>Today</th><th className="text-right">Leave left (C/S/E)</th></tr></thead>
            <tbody className="divide-y divide-ink-line">
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-2"><span className="font-medium">{p.name}</span> <span className="text-ink-faint">{p.emp_code}</span></td>
                  <td className="px-4 py-2 text-ink-soft">{p.designation}</td>
                  <td className="px-4 py-2 text-ink-soft">{p.ward || p.department}</td>
                  <td className="px-4 py-2 text-ink-soft">{p.shift}</td>
                  <td className="px-4 py-2 text-ink-soft">{p.joined_on ? date(p.joined_on) : '—'}</td>
                  <td className="num px-4 py-2 text-right">{p.attendance_pct == null ? '—' : `${p.attendance_pct}%`}</td>
                  <td className={`px-4 py-2 ${p.today === 'absent' ? 'text-sev-high' : 'text-ink-soft'}`}>{STATUS[p.today] || 'Shift not started'}</td>
                  <td className="num px-4 py-2 text-right text-ink-soft">{p.cl_left}/{p.sl_left}/{p.el_left}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {d && <div className="border-t border-ink-line px-4"><Pager page={d.page} size={d.size} total={d.total} onPage={(p) => { setPage(p); load(p); }} noun="staff" /></div>}
    </section>
  );
}

export default function People() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'today';
  return (
    <div className="space-y-5">
      <PageHead title="People" sub="Who is on duty, attendance and leave. Nurses on duty are compared with what each ward’s patients need, and leave requests show what approving them would leave the ward with." />
      <div className="seg" role="tablist" aria-label="People">
        {[['today', 'On duty today'], ['leave', 'Leave requests'], ['people', 'Staff directory']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setParams({ tab: k })}>{l}</button>)}
      </div>
      {tab === 'today' && <Today />}
      {tab === 'leave' && <Leave />}
      {tab === 'people' && <Directory />}
    </div>
  );
}
