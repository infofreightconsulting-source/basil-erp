import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAutoRefresh } from '../components/live.js';
import { SevTag, PageHead, Empty, Loading } from '../components/Bits.jsx';
import { ago, dateTime, CATEGORY, SEV } from '../util.js';

const RULES = {
  'lab.critical': 'Dangerous lab results',
  'lab.trend.creatinine': 'Kidneys getting worse',
  'lab.trend.troponin': 'Heart damage increasing',
  'vitals.news2': 'Patient getting worse',
  'ops.bed_turnaround': 'Bed not cleaned in time',
  'ops.er_wait': 'Very sick patient waiting',
  'ops.ot_delay': 'Theatre running late',
  'rev.unbilled': 'Items used but not billed',
  'rev.claim_risk': 'Insurance may reject claim',
  'sec.denied_repeat': 'Repeated attempts at a locked door',
  'sec.door': 'Secure door left open',
};
const ROLE_NAME = { doctor: 'Treating doctor', nurse: 'Nursing team', md: 'Medical Director', coo: 'COO', cfo: 'Finance team', security: 'Security on duty', housekeeping: 'Housekeeping' };

function Block({ label, children }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[150px_1fr] sm:gap-4">
      <div className="text-sm font-semibold text-ink">{label}</div>
      <div className="max-w-3xl text-[15px] leading-relaxed text-ink-soft">{children}</div>
    </div>
  );
}

function AlertRow({ a, onDone, startOpen }) {
  const [open, setOpen] = useState(startOpen);
  const [note, setNote] = useState('');
  const [mode, setMode] = useState(null);
  const [err, setErr] = useState('');
  const act = async (kind) => {
    setErr('');
    try {
      await api(`/alerts/${a.id}/${kind}`, { method: 'POST', body: { note } });
      onDone();
    } catch (e) { setErr(e.message); }
  };
  const closed = a.status === 'resolved' || a.status === 'dismissed';
  const status = { acknowledged: 'Being handled', resolved: 'Done', dismissed: 'Marked not useful' }[a.status];
  return (
    <li className={`relative border-b border-ink-line bg-white ${closed ? 'opacity-75' : ''}`}>
      <span className={`absolute inset-y-0 left-0 w-1 ${SEV[a.severity]?.color}`} />
      <button className="w-full px-5 py-4 text-left" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <SevTag severity={a.severity} />
          <span className="text-xs text-ink-faint">{CATEGORY[a.category]} · {ago(a.created_at)}</span>
          {a.escalated && a.status === 'open' && <span className="text-xs font-medium text-sev-critical">Moved up: nobody responded in time</span>}
          {status && <span className="text-xs text-ink-soft">{status}{a.acted_by ? ` by ${a.acted_by}` : ''}</span>}
        </div>
        <p className="mt-1 text-[17px] font-medium leading-snug">{a.title}</p>
        {!open && a.why && <p className="mt-0.5 text-sm text-ink-soft">{a.why}</p>}
        {!open && <span className="mt-1 inline-block text-sm text-basil-700">Show details</span>}
      </button>
      {open && (
        <div className="space-y-4 px-5 pb-5">
          <Block label="What happened">{a.explanation}</Block>
          {a.why && <Block label="Why it matters">{a.why}</Block>}
          {a.action && <Block label="What to do"><span className="font-medium text-ink">{a.action}</span></Block>}
          <Block label="Who has it">
            {a.route_staff_name || ROLE_NAME[a.route_role] || a.route_role}
            {a.escalate_role && a.status === 'open' ? `. If nobody responds by ${dateTime(a.escalate_at)}, it goes to the ${ROLE_NAME[a.escalate_role] || a.escalate_role}.` : '.'}
            {a.patient_id ? <> <Link className="text-basil-700 hover:underline" to={`/patients/${a.patient_id}`}>Open the patient's record</Link></> : null}
          </Block>
          {a.evidence?.length > 0 && (
            <Block label="The readings">
              <span className="flex flex-wrap gap-2">
                {a.evidence.map((e, i) => (
                  <span key={i} className="rounded border border-ink-line bg-basil-50 px-2 py-1 text-xs">
                    <span className="text-ink-faint">{e.at ? `${dateTime(e.at)}: ` : `${e.label}: `}</span><span className="num font-medium text-ink">{e.value}</span>
                  </span>
                ))}
              </span>
            </Block>
          )}
          {a.outcome_note && <Block label="Outcome">{a.outcome_note}</Block>}
          {!closed && (
            <div className="flex flex-wrap items-center gap-2 border-t border-ink-line pt-4">
              {a.status === 'open' && <button className="btn btn-primary" onClick={() => act('acknowledge')}>I'm on it</button>}
              <button className="btn btn-line" onClick={() => (mode === 'resolve' ? act('resolve') : setMode('resolve'))}>{mode === 'resolve' ? 'Confirm: done' : 'Done'}</button>
              <button className="btn btn-ghost" onClick={() => (mode === 'dismiss' ? act('dismiss') : setMode('dismiss'))}>{mode === 'dismiss' ? 'Confirm: not useful' : 'Not useful'}</button>
              {mode && (
                <input className="input max-w-sm" placeholder={mode === 'dismiss' ? 'Why was this not useful? The AI learns from this.' : 'What was done? (optional)'} value={note} onChange={(e) => setNote(e.target.value)} />
              )}
              {err && <span className="text-sm text-sev-critical">{err}</span>}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export default function Alerts() {
  const { me } = useAuth();
  const [status, setStatus] = useState('open');
  const [category, setCategory] = useState('');
  const [data, setData] = useState(null);
  const [learning, setLearning] = useState(null);
  const load = async (s = status, c = category) => {
    const qs = new URLSearchParams({ status: s, ...(c ? { category: c } : {}) });
    setData(await api(`/alerts?${qs}`));
  };
  useAutoRefresh(async () => { await load(); setLearning(await api('/alerts/learning')); }, 30000, ['alert']);
  const set = (s, c) => { setStatus(s); setCategory(c); setData(null); load(s, c); };
  const count = (sev) => data?.counts.find((c) => c.severity === sev)?.n || 0;
  const cats = ['', 'clinical', 'operations', 'revenue', 'security'];

  return (
    <div className="pb-10">
      <PageHead title="AI alerts" sub="Most urgent first. Each alert says what happened, why it matters and what to do.">
        {data && (
          <div className="flex gap-5 text-sm">
            {['critical', 'high', 'medium'].map((s) => <span key={s} className="flex items-center gap-2"><SevTag severity={s} /><span className="num font-semibold">{count(s)}</span></span>)}
          </div>
        )}
      </PageHead>

      <div className="mx-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="panel overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-ink-line px-4 py-3">
            {[['open', 'Needs action'], ['acknowledged', 'Being handled'], ['resolved', 'Done'], ['dismissed', 'Not useful']].map(([k, l]) => (
              <button key={k} onClick={() => set(k, category)} className={`rounded-md px-3 py-1.5 text-sm ${status === k ? 'bg-basil-900 text-white' : 'text-ink-soft hover:bg-basil-100'}`}>{l}</button>
            ))}
            <span className="mx-2 h-5 w-px bg-ink-line" />
            <select className="input py-1.5" style={{ width: 'auto' }} value={category} onChange={(e) => set(status, e.target.value)} aria-label="Category">
              {cats.map((c) => <option key={c} value={c}>{c ? CATEGORY[c] : 'All categories'}</option>)}
            </select>
          </div>
          {!data ? <Loading /> : data.alerts.length === 0 ? <Empty>Nothing here right now.</Empty> : (
            <ul>{data.alerts.map((a, i) => <AlertRow key={`${a.id}-${a.status}`} a={a} startOpen={i === 0} onDone={() => load()} />)}</ul>
          )}
        </section>

        <aside className="panel h-fit p-5">
          <h2 className="panel-title">Is the AI worth listening to?</h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">Last 30 days: how often staff acted on each kind of alert. When people mark alerts “not useful”, that kind is tuned or switched off.</p>
          <ul className="mt-4 space-y-3">
            {learning?.rules.map((r) => {
              const useful = r.total ? Math.round((r.acted / r.total) * 100) : 0;
              return (
                <li key={r.rule}>
                  <div className="flex justify-between gap-2 text-[13px]"><span className="truncate">{RULES[r.rule] || r.rule}</span><span className="num font-medium">{useful}%</span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-basil-100"><div className="h-1.5 rounded-full bg-basil-700" style={{ width: `${useful}%` }} /></div>
                  <div className="mt-0.5 text-[11px] text-ink-faint">Acted on {useful}% of {r.total} · usually within {r.median_response_min ?? '–'} min</div>
                </li>
              );
            })}
          </ul>
        </aside>
      </div>
    </div>
  );
}
