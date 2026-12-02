import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useAutoRefresh } from '../components/live.js';
import { SevTag, PageHead, Empty, Loading } from '../components/Bits.jsx';
import { ago, dateTime, CATEGORY, SEV } from '../util.js';

const RULES = {
  'lab.critical': 'Critical lab values',
  'lab.trend.creatinine': 'Creatinine rising (kidney injury risk)',
  'lab.trend.troponin': 'Troponin rising (heart injury)',
  'vitals.news2': 'Early warning score (NEWS2)',
  'ops.bed_turnaround': 'Bed cleaning overdue',
  'ops.er_wait': 'Red-triage patient waiting',
  'ops.ot_delay': 'Theatre running late',
  'rev.unbilled': 'Used but not billed',
  'rev.claim_risk': 'Claim likely to be rejected',
  'sec.denied_repeat': 'Repeated denied door access',
  'sec.door': 'Door forced or held open',
};
const ROLE_NAME = { doctor: 'Treating doctor', nurse: 'Nursing', md: 'Medical Director', coo: 'COO', cfo: 'Finance', security: 'Security', housekeeping: 'Housekeeping' };

function AlertRow({ a, onDone }) {
  const [open, setOpen] = useState(a.severity === 'critical' && a.status === 'open');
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
  return (
    <li className={`relative border-b border-ink-line bg-white ${closed ? 'opacity-70' : ''}`}>
      <span className={`absolute inset-y-0 left-0 w-1 ${SEV[a.severity]?.color}`} />
      <button className="w-full px-5 py-3.5 text-left" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <SevTag severity={a.severity} />
          <span className="text-xs text-ink-faint">{CATEGORY[a.category]} · {ago(a.created_at)}</span>
          {a.escalated && a.status === 'open' && <span className="text-xs font-medium text-sev-critical">Escalated — not acknowledged in time</span>}
          {a.status !== 'open' && <span className="text-xs text-ink-soft">{a.status === 'acknowledged' ? 'Acknowledged' : a.status === 'resolved' ? 'Resolved' : 'Dismissed'}{a.acted_by ? ` by ${a.acted_by}` : ''}</span>}
        </div>
        <p className="mt-1 font-medium leading-snug">{a.title}</p>
      </button>
      {open && (
        <div className="px-5 pb-4">
          <p className="max-w-3xl text-sm leading-relaxed text-ink-soft">{a.explanation}</p>
          {a.evidence?.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {a.evidence.map((e, i) => (
                <span key={i} className="rounded border border-ink-line bg-basil-50 px-2 py-1 text-xs">
                  <span className="text-ink-faint">{e.label}{e.at ? ` · ${dateTime(e.at)}` : ''}: </span><span className="num font-medium">{e.value}</span>
                </span>
              ))}
            </div>
          )}
          <p className="mt-3 text-xs text-ink-faint">
            Sent to {a.route_staff_name || ROLE_NAME[a.route_role] || a.route_role}
            {a.escalate_role && a.status === 'open' ? ` · escalates to ${ROLE_NAME[a.escalate_role] || a.escalate_role}${a.escalate_at ? ` at ${dateTime(a.escalate_at)}` : ''}` : ''}
            {a.patient_id ? <> · <Link className="text-basil-700 hover:underline" to={`/patients/${a.patient_id}`}>Open patient record</Link></> : null}
          </p>
          {a.outcome_note && <p className="mt-2 text-xs text-ink-soft">Outcome: {a.outcome_note}</p>}
          {!closed && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {a.status === 'open' && <button className="btn btn-primary" onClick={() => act('acknowledge')}>Acknowledge</button>}
              <button className="btn btn-line" onClick={() => (mode === 'resolve' ? act('resolve') : setMode('resolve'))}>{mode === 'resolve' ? 'Confirm resolved' : 'Mark resolved'}</button>
              <button className="btn btn-ghost" onClick={() => (mode === 'dismiss' ? act('dismiss') : setMode('dismiss'))}>{mode === 'dismiss' ? 'Confirm dismiss' : 'Not useful'}</button>
              {mode && (
                <input className="input max-w-sm" placeholder={mode === 'dismiss' ? 'Why was this not useful? (required)' : 'What was done? (optional)'} value={note} onChange={(e) => setNote(e.target.value)} />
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
      <PageHead title="AI alerts" sub={`Ranked, explained and routed for ${me.user.title.toLowerCase()}. Your actions teach the AI which alerts are useful.`}>
        {data && (
          <div className="flex gap-5 text-sm">
            {['critical', 'high', 'medium'].map((s) => <span key={s} className="flex items-center gap-2"><SevTag severity={s} /><span className="num font-semibold">{count(s)}</span></span>)}
          </div>
        )}
      </PageHead>

      <div className="mx-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="panel overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-ink-line px-4 py-3">
            {[['open', 'Open'], ['acknowledged', 'Acknowledged'], ['resolved', 'Resolved'], ['dismissed', 'Dismissed']].map(([k, l]) => (
              <button key={k} onClick={() => set(k, category)} className={`rounded-md px-3 py-1.5 text-sm ${status === k ? 'bg-basil-900 text-white' : 'text-ink-soft hover:bg-basil-100'}`}>{l}</button>
            ))}
            <span className="mx-2 h-5 w-px bg-ink-line" />
            <select className="input py-1.5" style={{ width: 'auto' }} value={category} onChange={(e) => set(status, e.target.value)} aria-label="Category">
              {cats.map((c) => <option key={c} value={c}>{c ? CATEGORY[c] : 'All categories'}</option>)}
            </select>
          </div>
          {!data ? <Loading /> : data.alerts.length === 0 ? <Empty>No {status} alerts for you right now.</Empty> : (
            <ul>{data.alerts.map((a) => <AlertRow key={`${a.id}-${a.status}`} a={a} onDone={() => load()} />)}</ul>
          )}
        </section>

        <aside className="panel h-fit p-5">
          <h2 className="panel-title">How useful the AI has been</h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-faint">Last 30 days. Every alert records whether staff acted on it or marked it not useful. Rules with low usefulness are reviewed and tuned.</p>
          <ul className="mt-4 space-y-3">
            {learning?.rules.map((r) => {
              const useful = r.total ? Math.round((r.acted / r.total) * 100) : 0;
              return (
                <li key={r.rule}>
                  <div className="flex justify-between gap-2 text-[13px]"><span className="truncate">{RULES[r.rule] || r.rule}</span><span className="num font-medium">{useful}%</span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-basil-100"><div className="h-1.5 rounded-full bg-basil-700" style={{ width: `${useful}%` }} /></div>
                  <div className="mt-0.5 text-[11px] text-ink-faint">{r.total} alerts · median response {r.median_response_min ?? '–'} min</div>
                </li>
              );
            })}
          </ul>
        </aside>
      </div>
    </div>
  );
}
