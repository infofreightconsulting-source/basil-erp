import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, X, ChevronDown, ShieldAlert, Wrench, IndianRupee, Loader2, FileText, ExternalLink, BarChart3 } from 'lucide-react';
import { api, getPatientReport } from '../api.js';
import { useAutoRefresh, useSocketStatus, alertsChanged } from '../components/live.js';
import { useToast } from '../components/Toast.jsx';
import { SevTag, StatusTag, Empty, Loading, ErrorState, Info, Pager } from '../components/Bits.jsx';
import PatientReport, { LabTable, VitalsChart } from '../components/PatientReport.jsx';
import { ago, dateTime, time, CATEGORY, SEV, initials, minsBetween, duration } from '../util.js';

const RULES = {
  'lab.critical': 'Dangerous lab results', 'lab.trend.creatinine': 'Kidneys getting worse', 'lab.trend.troponin': 'Heart damage increasing',
  'vitals.news2': 'Patient getting worse', 'ops.bed_turnaround': 'Bed not cleaned in time', 'ops.er_wait': 'Very sick patient waiting',
  'ops.ot_delay': 'Theatre running late', 'rev.unbilled': 'Items used but not billed', 'rev.claim_risk': 'Insurance may reject claim',
  'sec.denied_repeat': 'Repeated attempts at a locked door', 'clin.discharge_check': 'Discharge with open issues', 'rev.claim_docs': 'Claim file incomplete', 'sec.door': 'Secure door left open',
};
const ROLE_NAME = { doctor: 'Treating doctor', nurse: 'Nursing team', md: 'Medical Director', coo: 'COO', cfo: 'Finance team', security: 'Security on duty', housekeeping: 'Housekeeping' };
const TABS = [['open', 'Needs action'], ['acknowledged', 'Being handled'], ['resolved', 'Done'], ['dismissed', 'Not useful']];
const SORTS = [['urgent', 'Most urgent first'], ['newest', 'Newest first'], ['oldest', 'Oldest first'], ['resolved', 'Recently resolved'], ['patient', 'Patient name']];
const CAT_ICON = { security: ShieldAlert, operations: Wrench, revenue: IndianRupee };
const SEV_RANK = { critical: 0, high: 1, medium: 2, info: 3 };

function Row({ label, children }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[150px_1fr] sm:gap-4">
      <div className="text-[13px] text-ink-soft">{label}</div>
      <div className="min-w-0 text-[13.5px] leading-relaxed text-ink">{children}</div>
    </div>
  );
}

// One alert's report: what happened, why it matters, what to do, who has it, and its life so far.
function AlertReport({ a, onAct, busy }) {
  const [mode, setMode] = useState(null);
  const [note, setNote] = useState('');
  const open = a.status === 'open' || a.status === 'acknowledged';
  const ackMins = minsBetween(a.created_at, a.ack_at);
  const closeMins = minsBetween(a.created_at, a.closed_at);
  return (
    <div className="space-y-2.5 rounded-lg border border-ink-line bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <SevTag severity={a.severity} /><StatusTag status={a.status} />
        <span className="text-[12px] text-ink-soft">Detected {dateTime(a.created_at)} · {RULES[a.rule] || a.rule}</span>
      </div>
      <h4 className="text-[14px] font-semibold leading-snug text-ink">{a.title}</h4>
      <Row label="What happened">{a.explanation}</Row>
      {a.why && <Row label="Why it matters">{a.why}</Row>}
      {a.action && (
        <Row label="What to do">
          <span className="block font-medium">{a.action}<span className="mt-0.5 block text-[12px] font-normal text-ink-soft">AI recommendation. The responsible team decides.</span></span>
        </Row>
      )}
      <Row label="Who has it">
        {a.route_staff_name || ROLE_NAME[a.route_role] || a.route_role}.
        {a.escalate_role && a.status === 'open' && !a.escalated && a.escalate_at && ` If nobody responds by ${dateTime(a.escalate_at)}, it goes to the ${ROLE_NAME[a.escalate_role] || a.escalate_role}.`}
        {a.escalated && <span className="font-medium text-sev-critical"> Moved up to the {ROLE_NAME[a.escalate_role] || a.escalate_role} because nobody responded in time.</span>}
      </Row>
      {a.ack_at && <Row label="Acknowledged">{a.ack_by} at {dateTime(a.ack_at)}{ackMins != null ? ` · ${duration(ackMins)} after detection` : ''}</Row>}
      {a.status === 'resolved' && (
        <Row label="Resolution and outcome">
          <span className="chip bg-[#E9F6EC] text-sev-ok">Resolved</span>{' '}
          {a.closed_by && `by ${a.closed_by} `}{a.closed_at && `at ${dateTime(a.closed_at)}`}{closeMins != null && ` · ${duration(closeMins)} after detection`}.
          <span className="block">Recorded outcome: {a.outcome_note || 'No outcome recorded.'}</span>
          <span className="block">Follow-up: none recorded.</span>
          <span className="block text-[13px]">An alert marked resolved means the team acted on it. It does not by itself mean the patient has recovered.</span>
        </Row>
      )}
      {a.status === 'dismissed' && (
        <Row label="Feedback">Marked not useful{a.closed_by ? ` by ${a.closed_by}` : ''}{a.closed_at ? ` at ${dateTime(a.closed_at)}` : ''}. Reason: {a.outcome_note || 'none given'}.</Row>
      )}
      {open && (
        <div className="flex flex-wrap items-center gap-2 border-t border-ink-line pt-3">
          {a.status === 'open' && (
            <button className="btn btn-primary" disabled={busy} aria-disabled={busy} onClick={() => onAct(a, 'acknowledge')}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}I'm on it
            </button>
          )}
          <button className="btn btn-line" disabled={busy} onClick={() => (mode === 'resolve' ? onAct(a, 'resolve', note) : setMode('resolve'))}>{mode === 'resolve' ? 'Confirm: done' : 'Done'}</button>
          <button className="btn btn-ghost" disabled={busy || (mode === 'dismiss' && !note.trim())} aria-disabled={busy || (mode === 'dismiss' && !note.trim())} onClick={() => (mode === 'dismiss' ? onAct(a, 'dismiss', note.trim()) : setMode('dismiss'))}>{mode === 'dismiss' ? 'Confirm: not useful' : 'Not useful'}</button>
          {mode && (
            <input className="input max-w-md" aria-label={mode === 'dismiss' ? 'Reason it was not useful' : 'What was done'}
              placeholder={mode === 'dismiss' ? 'Why was this not useful? (required — the AI learns from it)' : 'What was done? (optional)'} value={note} onChange={(e) => setNote(e.target.value)} />
          )}
        </div>
      )}
    </div>
  );
}

function PatientData({ group, tab }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [full, setFull] = useState(tab === 'resolved' || tab === 'dismissed');
  const load = (fresh) => { setErr(''); getPatientReport(group.patientId, { fresh }).then(setData).catch((e) => setErr(e.message)); };
  useEffect(() => { load(false); }, [group.patientId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <ErrorState message={`Could not load the patient report. ${err}`} onRetry={() => load(true)} />;
  if (!data) return <div className="space-y-3" aria-busy="true"><div className="skeleton h-10" /><div className="skeleton h-40" /></div>;
  const ids = group.alerts.map((a) => a.id);
  const vitalsAlert = group.alerts.some((a) => a.rule === 'vitals.news2');
  return (
    <div className="space-y-4">
      {!full && (
        <div className="rounded-lg border border-ink-line bg-white p-4">
          <h4 className="mb-2 text-[14px] font-semibold">Clinical readings</h4>
          {vitalsAlert && data.vitals.length > 1 && <div className="mb-4"><VitalsChart vitals={data.vitals} /></div>}
          <LabTable labs={data.labs} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-line" onClick={() => setFull((v) => !v)} aria-expanded={full}>
          <FileText className="h-4 w-4" aria-hidden />{full ? 'Hide full patient report' : 'Show full patient report'}
        </button>
        <Link to={`/patients/${group.patientId}`} state={{ from: '/alerts' }} className="inline-flex items-center gap-1 text-[13px] text-brand-600 hover:underline">
          Open full patient record<ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>
      {full && <PatientReport data={data} currentAlertIds={ids} />}
    </div>
  );
}

function AlertCard({ group, tab, startOpen, onAct, busyId }) {
  const [open, setOpen] = useState(startOpen);
  const ref = useRef(null);
  useEffect(() => { if (startOpen) ref.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [startOpen]);
  const top = group.alerts[0];
  const report = tab === 'resolved' || tab === 'dismissed';
  const label = open ? (report ? 'Hide report' : 'Hide details') : (report ? 'View report' : 'Show details');
  const Icon = CAT_ICON[top.category] || ShieldAlert;
  const where = [top.department, top.bed ? `${top.ward}, bed ${top.bed}` : null].filter(Boolean).join(' · ');
  return (
    <li ref={ref}>
      <div className="flex flex-wrap items-start gap-3 px-4 py-3.5 sm:px-5">
        <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${SEV[group.severity]?.dot}`} aria-hidden />
        <div className="min-w-0 flex-1">
          {group.patientId ? (
            <>
              <div className="flex flex-wrap items-baseline gap-x-3">
                <span className="text-[14px] font-semibold">{top.patient_name}</span>
                <span className="text-[12.5px] text-ink-soft">{top.uhid} · {top.age} yrs, {top.gender === 'F' ? 'female' : 'male'}</span>
              </div>
              <div className="mt-0.5 text-[12.5px] text-ink-soft">{[where, top.doctor_name && `Doctor: ${top.doctor_name}`].filter(Boolean).join(' · ') || 'Not admitted now'}</div>
            </>
          ) : <div className="flex items-center gap-1.5 text-[14px] font-semibold"><Icon className="h-4 w-4 text-ink-soft" strokeWidth={1.8} aria-hidden />{CATEGORY[top.category]} incident</div>}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <SevTag severity={top.severity} /><StatusTag status={top.status} />
            {group.alerts.length > 1 && <span className="chip bg-brand-100 text-brand-700">{group.alerts.length} alerts</span>}
            <span className="text-[12px] text-ink-soft">{tab === 'resolved' && top.closed_at ? `Resolved ${ago(top.closed_at)}${top.closed_by ? ` by ${top.closed_by}` : ''}` : ago(top.created_at)}</span>
          </div>
          <p className="mt-1.5 text-[13.5px] font-medium leading-snug">{top.title}</p>
          
          {top.escalated && top.status === 'open' && <p className="mt-1 text-[12.5px] text-sev-critical">Moved up: nobody responded in time</p>}
        </div>
        <button className="btn btn-line shrink-0" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {label}<ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
        </button>
      </div>
      {open && (
        <div className="space-y-3 border-t border-ink-line bg-surface-hover px-4 py-4 sm:px-5">
          {group.alerts.map((a) => <AlertReport key={a.id} a={a} onAct={onAct} busy={busyId === a.id} />)}
          {group.patientId && <PatientData group={group} tab={tab} />}
        </div>
      )}
    </li>
  );
}

const EMPTY_FILTERS = { q: '', category: '', severity: '', department: '', from: '', to: '', sort: 'urgent' };

export default function Alerts() {
  const toast = useToast();
  const connected = useSocketStatus();
  const [params] = useSearchParams();
  const focusId = Number(params.get('focus')) || null;
  const [tab, setTab] = useState('open');
  const [f, setF] = useState(EMPTY_FILTERS);
  const [qInput, setQInput] = useState('');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [learning, setLearning] = useState(null);
  const [depts, setDepts] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const reqRef = useRef(0);
  const [page, setPage] = useState(1);

  const query = (t = tab, ff = f, pg = page) => {
    const qs = new URLSearchParams({ status: t, page: String(pg), size: '20' });
    for (const [k, v] of Object.entries(ff)) if (v) qs.set(k, v);
    return `/alerts?${qs}`;
  };
  const load = async (t = tab, ff = f, pg = page) => {
    const n = ++reqRef.current;
    try {
      const r = await api(query(t, ff, pg));
      if (n === reqRef.current) { setData(r); setErr(''); }
    } catch (e) { if (n === reqRef.current) setErr(e.message); }
  };
  useAutoRefresh(() => { load(); api('/alerts/learning').then(setLearning).catch(() => {}); }, 30000, ['alert']);
  useEffect(() => { api('/alerts/departments').then(setDepts).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(() => setFilter({ q: qInput }), 300); return () => clearTimeout(t); }, [qInput]); // eslint-disable-line react-hooks/exhaustive-deps

  const setFilter = (patch) => { const nf = { ...f, ...patch }; if (JSON.stringify(nf) === JSON.stringify(f)) return; setF(nf); setPage(1); setData(null); load(tab, nf, 1); };
  const switchTab = (t) => { setTab(t); setPage(1); setData(null); load(t, f, 1); };
  const goPage = (p) => { setPage(p); setData(null); load(tab, f, p); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const clear = () => { setQInput(''); setF(EMPTY_FILTERS); setPage(1); setData(null); load(tab, EMPTY_FILTERS, 1); };
  const filtered = Object.entries(f).some(([k, v]) => v && !(k === 'sort' && v === 'urgent'));

  const act = async (a, kind, note) => {
    if (busyId) return;
    setBusyId(a.id);
    const before = data;
    // Optimistic: the alert leaves this tab straight away; it comes back if the server refuses.
    setData((d) => ({ ...d, alerts: d.alerts.filter((x) => x.id !== a.id) }));
    try {
      await api(`/alerts/${a.id}/${kind}`, { method: 'POST', body: { note } });
      toast(kind === 'acknowledge' ? 'Marked as being handled. It stays open until it is resolved.' : kind === 'resolve' ? 'Marked as done.' : 'Marked not useful. Thank you — this helps tune the AI.');
      alertsChanged();
    } catch (e) {
      setData(before);
      toast(`That did not save: ${e.message}`, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const groups = useMemo(() => {
    if (!data) return [];
    const map = new Map();
    for (const a of data.alerts) {
      const key = a.patient_id ? `p${a.patient_id}` : `i${a.id}`;
      if (!map.has(key)) map.set(key, { key, patientId: a.patient_id, alerts: [], severity: a.severity });
      const g = map.get(key);
      g.alerts.push(a);
      if (SEV_RANK[a.severity] < SEV_RANK[g.severity]) g.severity = a.severity;
    }
    return [...map.values()];
  }, [data]);
  const tabCount = (t) => data?.tabs.find((x) => x.status === t)?.n ?? 0;
  const sevCount = (s) => data?.counts.find((x) => x.severity === s)?.n ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-1.5 text-[24px] font-semibold leading-tight">AI alerts<Info label="About AI alerts">Most urgent first. Each alert says what happened, why it matters, what to do and who has it. Select an alert to see its details and the patient report.</Info></h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[13.5px] text-ink-soft">
            <span className={`inline-flex items-center gap-1.5 ${connected ? 'text-ink' : 'text-sev-high'}`}><span className={`h-[7px] w-[7px] rounded-full ${connected ? 'bg-sev-ok' : 'bg-sev-highDot'}`} aria-hidden />{connected ? 'Live' : 'Reconnecting…'}</span>
            {data && <span>Updated {time(data.updated)}</span>}
          </p>
        </div>
        <div className="seg" aria-label="Open alerts by severity">
          {['critical', 'high', 'medium'].map((s) => (
            <button key={s} onClick={() => setFilter({ severity: f.severity === s ? '' : s })} aria-pressed={f.severity === s}
              >
              <span className={`h-[7px] w-[7px] rounded-full ${SEV[s].dot}`} aria-hidden />{SEV[s].label}<span className="num text-ink-soft">{sevCount(s)}</span><span className="sr-only">open</span>
            </button>
          ))}
        </div>
      </div>

      <div className="card p-3.5 sm:p-4">
        <div className="seg" role="tablist" aria-label="Alert status">
          {TABS.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => switchTab(k)}
              className="">
              {l}<span className="num text-[12px] text-ink-soft">{tabCount(k)}</span>
            </button>
          ))}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          <label className="relative col-span-full">
            <span className="sr-only">Search alerts</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
            <input className="input pl-9" placeholder="Search patient, UHID, alert, department, staff" value={qInput} onChange={(e) => setQInput(e.target.value)} />
          </label>
          <select className="input" aria-label="Category" value={f.category} onChange={(e) => setFilter({ category: e.target.value })}>
            <option value="">All categories</option>{Object.entries(CATEGORY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <select className="input" aria-label="Severity" value={f.severity} onChange={(e) => setFilter({ severity: e.target.value })}>
            <option value="">All severities</option>{['critical', 'high', 'medium'].map((s) => <option key={s} value={s}>{SEV[s].label}</option>)}
          </select>
          <select className="input" aria-label="Department" value={f.department} onChange={(e) => setFilter({ department: e.target.value })}>
            <option value="">All departments</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <input className="input" type="date" aria-label="From date" value={f.from} onChange={(e) => setFilter({ from: e.target.value })} />
          <input className="input" type="date" aria-label="To date" value={f.to} onChange={(e) => setFilter({ to: e.target.value })} />
          <div className="flex gap-2">
            <select className="input" aria-label="Sort" value={f.sort} onChange={(e) => setFilter({ sort: e.target.value })}>
              {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
        </div>
        {filtered && <button className="mt-3 inline-flex items-center gap-1.5 text-[13px] text-brand-600" onClick={clear}><X className="h-4 w-4" aria-hidden />Clear filters</button>}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {err && !data ? <ErrorState message={err} onRetry={() => load()} />
            : !data ? <Loading rows={4} />
            : groups.length === 0 ? <div className="card"><Empty>{filtered ? 'No alerts match these filters.' : 'Nothing here right now.'}</Empty></div>
            : (
              <ul className="card divide-y divide-ink-line overflow-hidden">
                {groups.map((g) => (
                  <AlertCard key={`${tab}-${g.key}`} group={g} tab={tab} onAct={act} busyId={busyId}
                    startOpen={focusId ? g.alerts.some((a) => a.id === focusId) : false} />
                ))}
              </ul>
            )}
          {data && <div className="mt-2"><Pager page={data.page} size={data.size} total={data.total} onPage={goPage} noun="alerts" /></div>}
        </div>

        <aside className="card card-pad h-fit">
          <h2 className="h-section flex items-center gap-1.5">AI Alert Effectiveness<Info label="About AI Alert Effectiveness">Last 30 days: how often staff acted on each kind of alert, and how fast. This measures usefulness to staff, not diagnostic accuracy.</Info></h2>
          <ul className="mt-4 space-y-3.5">
            {learning?.rules.map((r) => {
              const useful = r.total ? Math.round((r.acted / r.total) * 100) : 0;
              return (
                <li key={r.rule}>
                  <div className="flex justify-between gap-2 text-[13px]"><span>{RULES[r.rule] || r.rule}</span><span className="num font-medium">{useful}%</span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-surface-sel" role="img" aria-label={`${useful}% acted on`}><div className="h-1.5 rounded-full bg-brand-600" style={{ width: `${useful}%` }} /></div>
                  <div className="mt-1 text-[11.5px] text-ink-soft">Acted on {r.acted} of {r.total} · usually within {r.median_response_min ?? '—'} min</div>
                </li>
              );
            })}
            {learning && learning.rules.length === 0 && <li className="text-sm text-ink-soft">No closed alerts in the last 30 days yet.</li>}
          </ul>
        </aside>
      </div>
    </div>
  );
}
