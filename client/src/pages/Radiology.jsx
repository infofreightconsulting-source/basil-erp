import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import { useAutoRefresh } from '../components/live.js';
import { PageHead, Loading, ErrorState, Empty, Modal, Field, KpiCard } from '../components/Bits.jsx';
import { ago, duration, time } from '../util.js';

function Late({ o }) {
  const late = o.age_min > o.tat_min;
  return <span className={`num text-[12.5px] ${late ? 'font-semibold text-sev-critical' : 'text-ink-soft'}`}>{duration(o.age_min)}{late ? ' — past target' : ` of ${duration(o.tat_min)}`}</span>;
}

function Who({ o }) {
  return (
    <div className="mt-0.5 text-[12.5px] text-ink-soft">
      <Link className="text-brand-600 hover:underline" to={`/patients/${o.patient_id}`} state={{ from: '/radiology' }}>{o.patient}</Link> · {o.age}{o.gender} · {o.uhid}
      {o.ward ? ` · ${o.ward}, bed ${o.bed}` : ' · outpatient'}{o.doctor ? ` · ${o.doctor}` : ''}
    </div>
  );
}

function ReportDialog({ o, templates, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ findings: '', impression: '', critical: false });
  const [busy, setBusy] = useState(false);
  const t = templates[o.code] || {};
  const use = (k) => setF({ findings: t[k][0], impression: t[k][1], critical: k === 'critical' });
  const save = async () => {
    setBusy(true);
    try {
      await api(`/radiology/orders/${o.id}/report`, { method: 'POST', body: f });
      toast(f.critical ? 'Report signed. The doctor has been alerted to the critical finding.' : 'Report signed and sent to the doctor and the patient record.');
      onSaved(); onClose();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={`Report — ${o.scan}`} onClose={onClose}
      footer={<><button className="btn btn-line" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy || f.findings.trim().length < 10 || f.impression.trim().length < 3} onClick={save}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Sign report</button></>}>
      <p className="text-[13px] text-ink-soft">{o.patient}, {o.age}{o.gender}{o.ward ? ` · ${o.ward}, bed ${o.bed}` : ' · outpatient'}{o.clinical_note ? <> · <span className="text-ink">“{o.clinical_note}”</span></> : ''}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[12.5px]">
        <span className="text-ink-soft">Start from a template:</span>
        {['normal', 'abnormal', 'critical'].filter((k) => t[k]).map((k) => <button key={k} className="btn btn-line h-7 px-2.5 text-[12.5px]" onClick={() => use(k)}>{k[0].toUpperCase() + k.slice(1)}</button>)}
      </div>
      <Field label="Findings" className="mt-3"><textarea className="input min-h-[110px] py-2" value={f.findings} onChange={(e) => setF({ ...f, findings: e.target.value })} /></Field>
      <Field label="Impression" className="mt-3"><textarea className="input min-h-[56px] py-2" value={f.impression} onChange={(e) => setF({ ...f, impression: e.target.value })} /></Field>
      <label className="mt-3 flex items-start gap-2 text-[13px]">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={f.critical} onChange={(e) => setF({ ...f, critical: e.target.checked })} />
        <span>Critical finding — alert the doctor now<span className="block text-[12px] text-ink-soft">The AI also reads every signed report and alerts the doctor if it finds a critical finding that was not marked.</span></span>
      </label>
    </Modal>
  );
}

export default function Radiology() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'report';
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(null);
  const [report, setReport] = useState(null);
  const load = () => api('/radiology/worklist').then((r) => { setD(r); setErr(''); }).catch((e) => setErr(e.message));
  useAutoRefresh(load, 15000, ['event']);
  const done = async (o) => {
    setBusy(o.id);
    try { await api(`/radiology/orders/${o.id}/done`, { method: 'POST' }); toast(`${o.scan} marked done. It is now waiting for a report.`); load(); }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(null); }
  };
  if (err && !d) return <ErrorState message={err} onRetry={load} />;
  if (!d) return <Loading rows={5} />;
  const urgentWaiting = [...d.toScan, ...d.toReport].filter((o) => o.priority === 'urgent').length;
  const tabs = [['report', `To report (${d.toReport.length})`], ['scan', `To scan (${d.toScan.length})`], ['reported', 'Reported, last 24 hours']];
  return (
    <div className="space-y-5">
      <PageHead title="Radiology" sub="Scans ordered by doctors, in the order they should be done. Signed reports reach the doctor, the patient record and the patient’s phone at once. The AI reads every report and watches the time each urgent scan has waited." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Waiting for a report" value={d.toReport.length} />
        <KpiCard label="Waiting to be scanned" value={d.toScan.length} />
        <KpiCard label="Urgent in the queue" value={urgentWaiting} tone={urgentWaiting ? 'text-sev-high' : ''} />
        <KpiCard label="Reported on time today" value={d.today.reported ? `${Math.round((d.today.on_time / d.today.reported) * 100)}%` : '—'} note={`${d.today.on_time} of ${d.today.reported} reports within the target time. ${d.today.critical} critical findings today.`} />
      </div>
      <div className="seg" role="tablist" aria-label="Radiology">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setParams({ tab: k })}>{l}</button>)}
      </div>
      <section className="card overflow-hidden">
        {tab === 'report' && (d.toReport.length === 0 ? <Empty>Nothing waiting for a report.</Empty> : (
          <ul className="divide-y divide-ink-line">
            {d.toReport.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    {o.priority === 'urgent' && <span className="chip bg-[#FDECEE] text-sev-critical">Urgent</span>}
                    <span className="text-[14px] font-semibold">{o.scan}</span>
                    <span className="text-[12.5px] text-ink-soft">{o.room} · done {ago(o.performed_at)} by {o.performed_by}</span>
                  </div>
                  <Who o={o} />
                  {o.clinical_note && <div className="mt-0.5 text-[12.5px]">Clinical note: {o.clinical_note}</div>}
                </div>
                <Late o={o} />
                <button className="btn btn-primary" onClick={() => setReport(o)}>Write report</button>
              </li>
            ))}
          </ul>
        ))}
        {tab === 'scan' && (d.toScan.length === 0 ? <Empty>No scans waiting.</Empty> : (
          <ul className="divide-y divide-ink-line">
            {d.toScan.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    {o.priority === 'urgent' && <span className="chip bg-[#FDECEE] text-sev-critical">Urgent</span>}
                    <span className="text-[14px] font-semibold">{o.scan}</span>
                    <span className="text-[12.5px] text-ink-soft">{o.room} · ordered {ago(o.ordered_at)}</span>
                  </div>
                  <Who o={o} />
                </div>
                <Late o={o} />
                <button className="btn btn-line" disabled={busy === o.id} onClick={() => done(o)}>{busy === o.id && <Loader2 className="h-4 w-4 animate-spin" />}Scan done</button>
              </li>
            ))}
          </ul>
        ))}
        {tab === 'reported' && (d.reported.length === 0 ? <Empty>No reports in the last 24 hours.</Empty> : (
          <ul className="divide-y divide-ink-line">
            {d.reported.map((o) => (
              <li key={o.id} className="px-5 py-3.5">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  {o.critical && <span className="chip bg-[#FDECEE] text-sev-critical"><AlertTriangle className="mr-1 inline h-3 w-3" />Critical</span>}
                  <span className="text-[14px] font-semibold">{o.scan}</span>
                  <span className="text-[12.5px] text-ink-soft">signed {time(o.reported_at)} by {o.reported_by} · {duration(o.age_min)} from order</span>
                </div>
                <Who o={o} />
                <p className="mt-1 text-[13px]"><span className="text-ink-soft">Impression: </span>{o.impression}</p>
              </li>
            ))}
          </ul>
        ))}
      </section>
      {report && <ReportDialog o={report} templates={d.templates} onClose={() => setReport(null)} onSaved={load} />}
    </div>
  );
}
