// Who is told what. Each rule reads one event from the stream and returns the notifications it
// should produce, one per recipient. Recipients are chosen by role, by the staff record they are
// linked to (a doctor hears about their own patients), and by area of work (the ICU nurse in-charge
// hears about critical care). Alert notifications are also checked against the same visibility
// rule the AI alerts page uses, so nobody is told about an alert they could not open.
import { visibility } from '../routes/alerts.js';

export const CATEGORIES = {
  clinical_alert: 'Patient alerts',
  adt: 'Admissions and discharges',
  appointment: 'Appointments',
  lab: 'Lab results',
  billing: 'Billing and payments',
  operations: 'Operations',
  security: 'Security',
  login: 'Sign-in security',
  business: 'Business performance',
  pharmacy: 'Pharmacy and stock',
  system: 'System',
};
// Never muted, whatever the person's settings say.
export const UNMUTABLE = ['clinical_alert', 'security', 'login'];

const CRITICAL_CARE = ['icu', 'hdu', 'picu', 'nicu'];
const ALERT_CATEGORY = { clinical: 'clinical_alert', revenue: 'billing', operations: 'operations', security: 'security' };
const inr = (n) => `₹${Math.round(Number(n || 0)).toLocaleString('en-IN')}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const hourBucket = (at) => Math.floor(new Date(at).getTime() / 3600000);

// ---------- Groups: repeated, non-critical updates fold into one line per hour ----------
const latest = (list, item, n = 3) => [item, ...(list || [])].slice(0, n);
export const GROUPS = {
  adtCare: {
    merge: (m, x) => ({ admits: (m.admits || 0) + (x.kind === 'admit' ? 1 : 0), discharges: (m.discharges || 0) + (x.kind === 'discharge' ? 1 : 0), latest: latest(m.latest, x.line), pid: x.pid }),
    render: (m) => ({
      title: `Critical care this hour: ${[m.admits && plural(m.admits, 'admission', 'admissions'), m.discharges && plural(m.discharges, 'discharge', 'discharges')].filter(Boolean).join(', ')}`,
      body: `Latest: ${m.latest.join('; ')}`,
    }),
  },
  adtAll: {
    merge: (m, x) => ({ admits: (m.admits || 0) + (x.kind === 'admit' ? 1 : 0), discharges: (m.discharges || 0) + (x.kind === 'discharge' ? 1 : 0), latest: latest(m.latest, x.line), pid: x.pid }),
    render: (m) => ({
      title: `This hour: ${plural(m.admits || 0, 'admission', 'admissions')}, ${plural(m.discharges || 0, 'discharge', 'discharges')}`,
      body: `Latest: ${m.latest.join('; ')}`,
    }),
  },
  bills: {
    merge: (m, x) => ({ count: (m.count || 0) + 1, total: (m.total || 0) + x.amount, latest: latest(m.latest, x.line, 2) }),
    render: (m) => ({ title: `${plural(m.count, 'discharge bill', 'discharge bills')} raised this hour`, body: `Total ${inr(m.total)}. Latest: ${m.latest.join('; ')}` }),
  },
  labs: {
    merge: (m, x) => ({ tests: latest(m.tests, x.line, 6), count: (m.count || 0) + 1, name: x.name, pid: x.pid }),
    render: (m) => ({ title: `Abnormal lab ${m.count === 1 ? 'result' : 'results'} for ${m.name}`, body: m.tests.join(' · ') }),
  },
  rx: {
    merge: (m, x) => ({ count: (m.count || 0) + 1, latest: latest(m.latest, x.line) }),
    render: (m) => ({ title: `${plural(m.count, 'new prescription', 'new prescriptions')} to dispense this hour`, body: `Latest: ${m.latest.join('; ')}` }),
  },
  opd: {
    merge: (m, x) => ({ count: (m.count || 0) + 1, latest: latest(m.latest, x.line), pid: x.pid }),
    render: (m) => ({ title: `${plural(m.count, 'patient', 'patients')} checked in for your clinic this hour`, body: `Latest: ${m.latest.join('; ')}` }),
  },
};

export function makeRules({ one, many, users }) {
  const byRole = (role) => users().filter((u) => u.role === role);
  const byStaff = (staffId) => (staffId ? users().filter((u) => u.staff_id === staffId) : []);
  const everyone = () => users();

  async function canSeeAlert(u, alertId) {
    const params = [alertId];
    const cond = visibility({ role: u.role, staffId: u.staff_id }, params);
    return !!(await one(`SELECT 1 FROM alerts a WHERE a.id=$1 AND (${cond})`, params));
  }

  async function loadAlert(id) {
    return one(
      `SELECT a.*, p.name AS patient_name, w.kind AS ward_kind FROM alerts a
         LEFT JOIN patients p ON p.id=a.patient_id
         LEFT JOIN admissions adm ON adm.patient_id=a.patient_id AND adm.status='admitted'
         LEFT JOIN beds b ON b.id=adm.bed_id LEFT JOIN wards w ON w.id=b.ward_id
        WHERE a.id=$1`, [id],
    );
  }

  function alertRecipients(a) {
    const out = new Map();
    const add = (list) => list.forEach((u) => out.set(u.id, u));
    add(a.route_staff_id ? byStaff(a.route_staff_id).filter((u) => u.role === a.route_role) : byRole(a.route_role));
    if (a.category === 'clinical' && ['critical', 'high'].includes(a.severity) && CRITICAL_CARE.includes(a.ward_kind)) add(byRole('nurse'));
    if (a.category === 'clinical' && a.severity === 'critical') add(byRole('md'));
    if (a.category === 'security' && ['critical', 'high'].includes(a.severity)) add(byRole('cio'));
    if (a.category === 'operations') add(byRole('admin'));
    if (a.category === 'revenue') add(byRole('cfo'));
    return [...out.values()];
  }

  async function visible(list, alertId) {
    const ok = [];
    for (const u of list) if (await canSeeAlert(u, alertId)) ok.push(u);
    return ok;
  }

  async function admission(id) {
    return one(
      `SELECT a.id, a.doctor_id, a.diagnosis, a.patient_id, p.name, b.code AS bed, w.name AS ward, w.kind AS ward_kind
         FROM admissions a JOIN patients p ON p.id=a.patient_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
        WHERE a.id=$1`, [id],
    );
  }

  // Each handler returns a list of notification drafts.
  const handlers = {
    async 'alert.raised'(ev) {
      const a = await loadAlert(ev.payload.alertId || ev.entity_id);
      if (!a || a.status === 'resolved' || a.status === 'dismissed') return [];
      return (await visible(alertRecipients(a), a.id)).map((u) => ({
        userId: u.id, category: ALERT_CATEGORY[a.category], priority: a.severity, title: a.title,
        body: a.why || a.explanation, link: `/alerts?focus=${a.id}`, linkModule: 'alerts',
        alertId: a.id, patientId: a.patient_id, entity: 'alert', entityId: a.id, dedupeKey: `alert:${a.id}`, at: a.created_at,
      }));
    },
    async 'alert.escalated'(ev) {
      const a = await loadAlert(ev.payload.alertId || ev.entity_id);
      if (!a || a.status !== 'open' || !a.escalate_role) return [];
      return (await visible(byRole(a.escalate_role), a.id)).map((u) => ({
        userId: u.id, category: ALERT_CATEGORY[a.category], priority: a.severity, title: `Moved up to you: ${a.title}`,
        body: `Nobody acknowledged this in time. ${a.why || a.explanation}`, link: `/alerts?focus=${a.id}`, linkModule: 'alerts',
        alertId: a.id, patientId: a.patient_id, entity: 'alert', entityId: a.id, dedupeKey: `alert-esc:${a.id}`, at: ev.created_at,
      }));
    },
    async 'ip.admit'(ev) {
      const a = await admission(ev.entity_id);
      if (!a) return [];
      const line = `${a.name} to ${a.ward}, bed ${a.bed}`;
      const out = byStaff(a.doctor_id).filter((u) => u.role === 'doctor').map((u) => ({
        userId: u.id, category: 'adt', priority: 'info', title: `New admission under your care: ${a.name}`,
        body: `${a.ward}, bed ${a.bed} · ${a.diagnosis}`, link: `/patients/${a.patient_id}`, linkModule: 'patients',
        patientId: a.patient_id, entity: 'admission', entityId: a.id, dedupeKey: `adt:admit:${a.id}`, at: ev.created_at,
      }));
      const item = { kind: 'admit', line, pid: a.patient_id };
      if (CRITICAL_CARE.includes(a.ward_kind)) for (const u of byRole('nurse')) out.push({ userId: u.id, category: 'adt', priority: 'info', group: ['adtCare', item], linkModule: 'patients', at: ev.created_at });
      for (const u of byRole('reception')) out.push({ userId: u.id, category: 'adt', priority: 'info', group: ['adtAll', item], linkModule: 'patients', at: ev.created_at });
      return out;
    },
    async 'ip.discharge'(ev) {
      const a = await admission(ev.entity_id);
      if (!a) return [];
      const amount = Number(ev.payload?.amount || 0);
      const out = byStaff(a.doctor_id).filter((u) => u.role === 'doctor').map((u) => ({
        userId: u.id, category: 'adt', priority: 'info', title: `${a.name} discharged`,
        body: `From ${a.ward}${a.bed ? `, bed ${a.bed}` : ''} · ${a.diagnosis}`, link: `/patients/${a.patient_id}`, linkModule: 'patients',
        patientId: a.patient_id, entity: 'admission', entityId: a.id, dedupeKey: `adt:discharge:${a.id}`, at: ev.created_at,
      }));
      const item = { kind: 'discharge', line: `${a.name} from ${a.ward}`, pid: a.patient_id };
      if (CRITICAL_CARE.includes(a.ward_kind)) for (const u of byRole('nurse')) out.push({ userId: u.id, category: 'adt', priority: 'info', group: ['adtCare', item], linkModule: 'patients', at: ev.created_at });
      for (const u of byRole('reception')) out.push({ userId: u.id, category: 'adt', priority: 'info', group: ['adtAll', item], linkModule: 'patients', at: ev.created_at });
      if (amount > 0) {
        const bill = { amount, line: `${a.name}, ${inr(amount)} (${ev.payload?.payer || 'payer not recorded'})` };
        for (const u of byRole('cfo')) out.push({ userId: u.id, category: 'billing', priority: 'info', group: ['bills', bill], link: '/command', linkModule: 'command', at: ev.created_at });
      }
      return out;
    },
    async 'ip.discharge_planned'(ev) {
      const a = await admission(ev.entity_id);
      if (!a) return [];
      return byRole('reception').map((u) => ({
        userId: u.id, category: 'billing', priority: 'medium', title: `Discharge planned — ${a.name}`,
        body: `${a.ward}${a.bed ? `, bed ${a.bed}` : ''}. Ready for the final bill.`, link: `/desk?tab=billing&admission=${a.id}`, linkModule: 'desk',
        patientId: a.patient_id, entity: 'admission', entityId: a.id, dedupeKey: `desk:discharge:${a.id}`, at: ev.created_at,
      }));
    },
    async 'med.prescribed'(ev) {
      const m = await one(`SELECT m.id, d.name, d.strength, p.name AS patient FROM medication_orders m JOIN drugs d ON d.code=m.drug_code JOIN patients p ON p.id=m.patient_id WHERE m.id=$1`, [ev.payload?.orderId || ev.entity_id]);
      if (!m) return [];
      return byRole('pharmacist').map((u) => (ev.payload?.overridden
        ? { userId: u.id, category: 'pharmacy', priority: ev.payload.level === 'critical' ? 'critical' : 'high', title: `Prescribed despite a warning — ${m.name} for ${m.patient}`,
            body: ev.payload.topWarning || '', link: '/pharmacy', linkModule: 'pharmacy', patientId: ev.patient_id, entity: 'medication_order', entityId: m.id, dedupeKey: `rx:override:${m.id}`, at: ev.created_at }
        : { userId: u.id, category: 'pharmacy', priority: 'info', group: ['rx', { line: `${m.name} ${m.strength} for ${m.patient}` }], link: '/pharmacy', linkModule: 'pharmacy', at: ev.created_at }));
    },
    async 'stock.low'(ev) {
      const { code, name, stock, reorder } = ev.payload || {};
      return [...byRole('pharmacist'), ...byRole('coo')].map((u) => ({
        userId: u.id, category: 'pharmacy', priority: 'high', title: `Low stock: ${name}`,
        body: `${stock} left, below the reorder level of ${reorder}. Raise a purchase order.`, link: '/pharmacy?tab=stock', linkModule: 'pharmacy',
        entity: 'drug', dedupeKey: `stock.low:${code}:${ev.id}`, at: ev.created_at,
      }));
    },
    async 'lab.result'(ev) {
      const { flag, code, value } = ev.payload || {};
      if (flag !== 'high' && flag !== 'low') return []; // dangerous results arrive as AI alerts; normal results need no interruption
      const r = await one(
        `SELECT l.test_name, l.unit, a.doctor_id, p.id AS pid, p.name FROM lab_results l JOIN patients p ON p.id=l.patient_id
           LEFT JOIN admissions a ON a.patient_id=l.patient_id AND a.status='admitted' WHERE l.id=$1`, [ev.payload?.labId || ev.entity_id],
      );
      if (!r?.doctor_id) return [];
      const item = { line: `${r.test_name} ${value} ${r.unit || ''} (${flag})`.replace(' )', ')'), name: r.name, pid: r.pid, code };
      return byStaff(r.doctor_id).filter((u) => u.role === 'doctor').map((u) => ({
        userId: u.id, category: 'lab', priority: 'medium', group: ['labs', item], groupKeyExtra: `p${r.pid}`, linkModule: 'patients', at: ev.created_at,
      }));
    },
    async 'ip.consult_requested'(ev) {
      const r = await one(`SELECT c.id, c.note, a.doctor_id, p.id AS pid, p.name, d.name AS dept FROM consult_requests c JOIN admissions a ON a.id=c.admission_id
                             JOIN patients p ON p.id=c.patient_id JOIN departments d ON d.id=c.department_id WHERE c.id=$1`, [ev.entity_id]);
      if (!r) return [];
      return byStaff(r.doctor_id).filter((u) => u.role === 'doctor').map((u) => ({
        userId: u.id, category: 'adt', priority: 'medium', title: `Family asks for a ${r.dept} opinion — ${r.name}`,
        body: r.note || 'Requested from the patient app.', link: `/patients/${r.pid}`, linkModule: 'patients',
        patientId: r.pid, entity: 'consult_request', entityId: r.id, dedupeKey: `consult:${r.id}`, at: ev.created_at,
      }));
    },
    async 'op.running_late'(ev) {
      const v = await one(`SELECT v.token_no, p.name, s.name AS doctor FROM op_visits v JOIN patients p ON p.id=v.patient_id JOIN staff s ON s.id=v.doctor_id WHERE v.id=$1`, [ev.entity_id]);
      if (!v) return [];
      return byRole('reception').map((u) => ({
        userId: u.id, category: 'appointment', priority: 'info', title: `Running late: ${v.name}, token ${v.token_no}`,
        body: `${v.doctor} · about ${ev.payload?.minutes} minutes late`, link: '/desk?tab=app', linkModule: 'desk',
        entity: 'op_visit', entityId: ev.entity_id, dedupeKey: `late:${ev.entity_id}`, at: ev.created_at,
      }));
    },
    async 'op.checkin'(ev) {
      const v = await one(
        `SELECT v.doctor_id, v.token_no, p.id AS pid, p.name, d.name AS dept FROM op_visits v JOIN patients p ON p.id=v.patient_id JOIN departments d ON d.id=v.department_id WHERE v.id=$1`, [ev.entity_id],
      );
      if (!v) return [];
      const item = { line: `${v.name}, token ${v.token_no}`, pid: v.pid };
      return byStaff(v.doctor_id).filter((u) => u.role === 'doctor').map((u) => ({
        userId: u.id, category: 'appointment', priority: 'info', group: ['opd', item], linkModule: 'patients', at: ev.created_at,
      }));
    },
    async 'er.arrival'(ev) {
      if (ev.payload?.triage !== 'red') return [];
      return byRole('md').map((u) => ({
        userId: u.id, category: 'operations', priority: 'high', title: 'Red-triage arrival in emergency',
        body: ev.summary.replace(/^ER arrival — /, ''), link: ev.patient_id ? `/patients/${ev.patient_id}` : null, linkModule: 'patients',
        patientId: ev.patient_id, entity: 'er_visit', entityId: ev.entity_id, dedupeKey: `er:${ev.entity_id}`, at: ev.created_at,
      }));
    },
    async 'auth.login_failed'(ev) {
      const username = ev.payload?.username;
      if (!username) return [];
      const r = await one(
        `SELECT count(*)::int AS n FROM events WHERE type='auth.login_failed' AND payload->>'username'=$1
           AND created_at > $2::timestamptz - interval '15 minutes' AND id <= $3`, [username, ev.created_at, ev.id],
      );
      if (r.n < 3) return [];
      const key = `login:${username}:${hourBucket(ev.created_at)}`;
      const out = [...byRole('cio'), ...byRole('admin')].map((u) => ({
        userId: u.id, category: 'login', priority: 'high', title: `Repeated failed sign-ins for “${username}”`,
        body: `${r.n} failed attempts in 15 minutes. The account is not locked automatically; check with the account holder.`,
        link: '/audit', linkModule: 'audit', entity: 'user', entityId: ev.entity_id, dedupeKey: key, at: ev.created_at,
      }));
      for (const u of users().filter((x) => x.username === username)) {
        out.push({
          userId: u.id, category: 'login', priority: 'high', title: 'Repeated failed sign-ins to your account',
          body: `${r.n} failed attempts in the last 15 minutes. If this was not you, tell the IT team.`, dedupeKey: `${key}:owner`, at: ev.created_at,
        });
      }
      return out;
    },
    async 'security.dispatched'(ev) {
      const t = await one(`SELECT id, title, place, guard_staff_id, sent_by FROM guard_tasks WHERE id=$1`, [ev.entity_id]);
      if (!t) return [];
      const to = t.guard_staff_id ? byStaff(t.guard_staff_id) : byRole('guard');
      return to.map((u) => ({ userId: u.id, category: 'security', priority: 'high', title: `Go to: ${t.title}`, body: `${t.place ? `${t.place}. ` : ''}Sent by ${t.sent_by}. Tap "On my way" when you leave.`,
        link: '/guard', linkModule: 'guard', entity: 'guard_task', entityId: t.id, dedupeKey: `guard:${t.id}`, at: ev.created_at }));
    },
    async 'security.resolved'(ev) {
      const t = await one(`SELECT id, title, outcome FROM guard_tasks WHERE id=$1`, [ev.entity_id]);
      if (!t) return [];
      return byRole('security').map((u) => ({ userId: u.id, category: 'security', priority: 'medium', title: `Resolved: ${t.title}`, body: t.outcome || '', link: '/guard', linkModule: 'guard', entity: 'guard_task', entityId: t.id, dedupeKey: `guard-done:${t.id}`, at: ev.created_at }));
    },
    async 'kpi.occupancy_high'(ev) {
      const { pct, occupied, total } = ev.payload;
      return ['ceo', 'coo', 'md'].flatMap(byRole).map((u) => ({
        userId: u.id, category: 'business', priority: 'high', title: `Bed occupancy has reached ${pct}%`,
        body: `${occupied} of ${total} beds are occupied. Above 90%, emergency admissions start waiting for beds and planned admissions may need rescheduling.`,
        link: '/command', linkModule: 'command', dedupeKey: `kpi:occ:${ev.id}`, at: ev.created_at,
      }));
    },
    async 'kpi.revenue_daily'(ev) {
      const { day, revenue, avg, pct } = ev.payload;
      const below = pct < -10;
      return ['ceo', 'cfo'].flatMap(byRole).map((u) => ({
        userId: u.id, category: 'business', priority: below ? 'medium' : 'info',
        title: `Revenue for ${day}: ${inr(revenue)} (${pct >= 0 ? '+' : ''}${pct}% vs 30-day average)`,
        body: `The 30-day daily average is ${inr(avg)}.${below ? ' More than 10% below average.' : ''}`,
        link: '/briefing', linkModule: 'briefing', dedupeKey: `kpi:rev:${day}`, at: ev.created_at,
      }));
    },
    async 'system.reset'(ev) {
      return everyone().map((u) => ({
        userId: u.id, category: 'system', priority: 'info', title: 'Demo hospital was reset',
        body: ev.summary, dedupeKey: `sys:${ev.id}`, at: ev.created_at,
      }));
    },
    async 'system.refreshed'(ev) {
      return everyone().map((u) => ({
        userId: u.id, category: 'system', priority: 'info', title: 'Demo data rebuilt for today',
        body: ev.summary, dedupeKey: `sys:${ev.id}`, at: ev.created_at,
      }));
    },
  };

  return { handlers, loadAlert, alertRecipients, visible };
}

export const groupKeyFor = (draft) => `${draft.group[0]}${draft.groupKeyExtra ? `:${draft.groupKeyExtra}` : ''}:${hourBucket(draft.at)}`;
