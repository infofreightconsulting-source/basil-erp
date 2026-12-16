// The four new modules, live: the AI's rules for them (on events and on a regular scan) and, in the demo,
// the synthetic activity that keeps their screens moving. AI flags; a person decides.
import { one, many, q } from '../db.js';
import { onEvent, emitEvent } from '../events.js';
import { config } from '../config.js';
import { createAlert, patientContext } from '../ai/monitor.js';
import { makeRng } from '../lib/rng.js';
import { istDateStr } from '../lib/time.js';
import { criticalWordIn, orderScan, performScan, signReport, TEMPLATES } from './radiology.js';
import { coverage, issueIndent } from './stores.js';
import { wardStaffing, floatPool, markAttendance, SHIFT_LABEL, RATIO } from './hr.js';
import { postPending } from './accounts.js';

const money = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const where = (ctx) => (ctx?.bed ? `${ctx.ward}, bed ${ctx.bed}` : 'outpatient');

// ---------- AI on events ----------
async function onReported(ev) {
  const o = await one(`SELECT o.*, c.name AS scan, s.name AS doctor FROM imaging_orders o JOIN imaging_catalogue c ON c.code=o.code LEFT JOIN staff s ON s.id=o.ordering_doctor_id WHERE o.id=$1`, [ev.payload.orderId]);
  if (!o) return;
  const word = criticalWordIn(`${o.impression} ${o.findings}`);
  if (!o.critical && !word) return;
  const ctx = await patientContext(o.patient_id);
  const mins = Math.round((new Date(o.reported_at) - new Date(o.ordered_at)) / 60000);
  await createAlert({
    rule: 'rad.critical', severity: 'critical', category: 'clinical', patientId: o.patient_id, sourceEventId: ev.id,
    title: `Critical scan finding — ${ctx.name}`,
    explanation: `${o.scan} for ${ctx.name} (${ctx.age}${ctx.gender}), ${where(ctx)}: “${o.impression}” Reported by ${o.reported_by} ${mins} min after it was ordered.` +
      (o.critical ? '' : ` The radiologist did not mark it critical; the AI found “${word}” in the report.`),
    why: 'A finding like this needs treatment within the hour. The doctor should not learn of it on the next round.',
    action: `${o.doctor || 'The treating doctor'} to see the patient now and act on the report.`,
    evidence: [{ label: o.scan, value: o.impression, at: o.reported_at }],
    routeRole: 'doctor', routeStaffId: o.ordering_doctor_id, escalateRole: 'md', escalateAfterMin: 10, dedupeKey: `rad.critical:${o.id}`,
  });
}

async function onGrn(ev) {
  const g = await one(`SELECT g.*, v.name AS vendor FROM grns g JOIN vendors v ON v.id=g.vendor_id WHERE g.id=$1`, [ev.payload.grnId]);
  if (!g) return;
  const dup = await one(`SELECT grn_no, vendor_invoice, amount, received_at FROM grns WHERE vendor_id=$1 AND id < $2 AND (vendor_invoice=$3 OR (amount=$4 AND abs(extract(epoch FROM received_at - $5::timestamptz)) < 7*86400))
                         ORDER BY id DESC LIMIT 1`, [g.vendor_id, g.id, g.vendor_invoice, g.amount, g.received_at]);
  if (!dup) return;
  const same = dup.vendor_invoice === g.vendor_invoice;
  await createAlert({
    rule: 'accounts.duplicate_invoice', severity: 'high', category: 'revenue', sourceEventId: ev.id,
    title: `Possible duplicate bill from ${g.vendor}`,
    explanation: `${g.grn_no} (invoice ${g.vendor_invoice}, ${money(g.amount)}) ${same ? `has the same invoice number as ${dup.grn_no}` : `has the same amount as ${dup.grn_no} (invoice ${dup.vendor_invoice}) received within a week`}.`,
    why: 'Paying the same bill twice is the most common leak in hospital purchasing.',
    action: 'Accounts to check with the store and the vendor before paying either bill.',
    routeRole: 'accounts', escalateRole: 'cfo', escalateAfterMin: 240, dedupeKey: `accounts.dup:${g.id}`,
  });
}

async function onPo(ev) {
  const dearer = ev.payload?.dearer || [];
  if (!dearer.length) return;
  const po = await one(`SELECT po.po_no, v.name AS vendor, po.created_by FROM purchase_orders po JOIN vendors v ON v.id=po.vendor_id WHERE po.id=$1`, [ev.payload.poId]);
  const d = dearer[0];
  await createAlert({
    rule: 'stores.price', severity: 'medium', category: 'revenue', sourceEventId: ev.id,
    title: `${po.po_no}: price above the last purchase`,
    explanation: `${po.created_by} ordered ${d.name} from ${po.vendor} at ${money(d.rate)}, ${Math.round(((d.rate - d.last) / d.last) * 100)}% above the last price of ${money(d.last)}.` +
      (dearer.length > 1 ? ` ${dearer.length - 1} more items on this order are also dearer.` : ''),
    why: 'Prices that creep up order by order are easy to miss and add up over a year.',
    action: 'Accounts to confirm the new price with the vendor before the bill is paid.',
    routeRole: 'accounts', dedupeKey: `stores.price:${ev.payload.poId}`,
  });
}

// ---------- AI scans ----------
export async function moduleScan() {
  // Stores: anything that will run out before a delivery could arrive, with nothing on order.
  for (const it of (await coverage()).filter((x) => x.at_risk)) {
    await createAlert({
      rule: 'stores.stockout', severity: it.days_left <= 1 ? 'high' : 'medium', category: 'operations',
      title: `${it.name.split(' (')[0]} will run out in about ${it.days_left} ${it.days_left === 1 ? 'day' : 'days'}`,
      explanation: `${it.stock} ${it.unit}s left in the store; wards use about ${it.per_day} a day. ${it.vendor} takes ${it.lead_days} days to deliver, and nothing is on order.`,
      why: 'A ward that runs out borrows from another ward or buys locally at a higher price.',
      action: `Stores to raise a purchase order. Basil suggests ${it.suggest} ${it.unit}s (30 days of use plus delivery time).`,
      routeRole: 'stores', escalateRole: 'coo', escalateAfterMin: 120, dedupeKey: `stores.stockout:${it.code}:${istDateStr()}`,
    });
  }
  // People: wards with fewer nurses on duty than their patients need, with where help can come from.
  const st = await wardStaffing();
  const surplus = st.wards.filter((w) => w.on_duty - w.needed >= 2).sort((a, b) => (b.on_duty - b.needed) - (a.on_duty - a.needed));
  const pool = await floatPool();
  // Only gaps that matter: two or more nurses short, or any gap in critical care (avoids an alert for every ward that is one short).
  const CC = ['icu', 'nicu', 'picu'];
  for (const w of st.wards.filter((x) => x.patients > 0 && x.rostered > 0 && (x.needed - x.on_duty >= 2 || (CC.includes(x.kind) && x.on_duty < x.needed)))) {
    const gap = w.needed - w.on_duty;
    const help = [pool ? `${pool} nurses in the float pool are on duty` : null, ...surplus.slice(0, 2).map((s) => `${s.name} has ${s.on_duty - s.needed} more than it needs`)].filter(Boolean);
    await createAlert({
      rule: 'hr.understaffed', severity: gap >= 3 || ['icu', 'nicu', 'picu'].includes(w.kind) ? 'high' : 'medium', category: 'operations',
      title: `${w.name} is ${gap} ${gap === 1 ? 'nurse' : 'nurses'} short this shift`,
      explanation: `${SHIFT_LABEL[st.shift]}: ${w.on_duty} nurses on duty for ${w.patients} patients. The ward needs ${w.needed} (one nurse for every ${RATIO[w.kind] || 6} patients). ` +
        `${w.absent} absent, ${w.on_leave} on leave, ${w.off} on a weekly off.`,
      why: 'Too few nurses means late medicines and missed observations, and the sickest patients feel it first.',
      action: `HR and the nursing supervisor to send ${gap} ${gap === 1 ? 'nurse' : 'nurses'} now.${help.length ? ` ${help.join('; ')}.` : ''}`,
      routeRole: 'hr', escalateRole: 'coo', escalateAfterMin: 30, dedupeKey: `hr.short:${w.id}:${st.day}:${st.shift}`,
    });
  }
  // Radiology: urgent scans past their report time.
  for (const o of await many(
    `SELECT o.id, o.patient_id, c.name, o.status, round(extract(epoch FROM now()-o.ordered_at)/60)::int AS mins, c.urgent_tat_min
       FROM imaging_orders o JOIN imaging_catalogue c ON c.code=o.code
      WHERE o.priority='urgent' AND o.status IN ('ordered','done') AND now() - o.ordered_at > c.urgent_tat_min * interval '1 minute' AND o.ordered_at > now() - interval '12 hours'`)) {
    const ctx = await patientContext(o.patient_id);
    await createAlert({
      rule: 'rad.tat', severity: 'high', category: 'operations', patientId: o.patient_id,
      title: `Urgent ${o.name} not reported after ${o.mins} minutes`,
      explanation: `${ctx.name}, ${where(ctx)}. The scan is ${o.status === 'ordered' ? 'not done yet' : 'done and waiting for a report'}. The target for an urgent ${o.name} is ${o.urgent_tat_min} minutes.`,
      why: 'Urgent scans decide treatment now; every minute waiting is a minute the doctor cannot act.',
      action: o.status === 'ordered' ? 'Radiology to scan the patient now.' : 'Radiologist on duty to report it next.',
      routeRole: 'radiologist', escalateRole: 'md', escalateAfterMin: 20, dedupeKey: `rad.tat:${o.id}`,
    });
  }
  // Accounts: unpaid vendor bills that look like a bill already received.
  for (const g of await many(`SELECT g.id FROM grns g WHERE g.paid < g.amount AND EXISTS (SELECT 1 FROM grns d WHERE d.id < g.id AND d.vendor_id=g.vendor_id
                                AND (d.vendor_invoice=g.vendor_invoice OR (d.amount=g.amount AND abs(extract(epoch FROM d.received_at - g.received_at)) < 7*86400)))`)) {
    await onGrn({ id: null, payload: { grnId: g.id } });
  }
  // Accounts: vendor bills past their due date, as one alert a day.
  const od = await many(`SELECT g.grn_no, g.amount - g.paid AS due, ((now() AT TIME ZONE 'Asia/Kolkata')::date - g.due_on)::int AS days, v.name AS vendor
                           FROM grns g JOIN vendors v ON v.id=g.vendor_id WHERE g.paid < g.amount AND g.due_on < (now() AT TIME ZONE 'Asia/Kolkata')::date ORDER BY g.due_on`);
  if (od.length) {
    const total = od.reduce((s, x) => s + Number(x.due), 0);
    await createAlert({
      rule: 'accounts.overdue', severity: od[0].days > 10 ? 'high' : 'medium', category: 'revenue',
      title: `${od.length} vendor ${od.length === 1 ? 'bill is' : 'bills are'} overdue — ${money(total)}`,
      explanation: `Oldest: ${od[0].vendor}, ${od[0].grn_no}, ${money(od[0].due)}, ${od[0].days} days past due.`,
      why: 'Vendors paid late stop supplying on credit or raise their prices.',
      action: 'Accounts to pay or agree a date with the vendor today.',
      routeRole: 'accounts', escalateRole: 'cfo', escalateAfterMin: 480, dedupeKey: `accounts.overdue:${istDateStr()}`,
    });
  }
}

// ---------- demo activity ----------
const r = makeRng(Date.now() % 99991);
const NURSES = ['Sr. Lavanya', 'Sr. Bhavani', 'Br. Naveen', 'Sr. Josephine', 'Sr. Ayesha', 'Sr. Revathi', 'Sr. Kavya', 'Br. Imran'];
const RADS = ['Dr. Sowmya Rao', 'Dr. Arvind Kulkarni'];
const REASONS = ['Family function', 'Child unwell', 'Fever', 'Travelling home', 'Personal work', 'Medical appointment'];

async function simulate() {
  // A new scan for an in-patient now and then.
  if (r.chance(0.18)) {
    const a = await one(`SELECT a.id, a.patient_id, a.doctor_id FROM admissions a WHERE a.status='admitted' ORDER BY random() LIMIT 1`);
    const code = r.weighted([['XR-CHEST', 8], ['USG-ABD', 4], ['CT-BRAIN', 2], ['CT-ABD', 2], ['MRI-BRAIN', 1], ['USG-DOPP', 1], ['CT-CHEST', 1]]);
    if (a) await orderScan({ patientId: a.patient_id, admissionId: a.id, code, priority: r.chance(0.25) ? 'urgent' : 'routine', userId: 0, doctorStaffId: a.doctor_id, by: 'ward doctor' }).catch(() => {});
  }
  // Radiographers scan what is waiting; other radiologists report some of it (always leaving work for the demo radiologist).
  const toScan = await one(`SELECT id FROM imaging_orders WHERE status='ordered' AND ordered_at < now() - (CASE WHEN priority='urgent' THEN 8 ELSE 25 END) * interval '1 minute' ORDER BY (priority='urgent') DESC, ordered_at LIMIT 1`);
  if (toScan && r.chance(0.5)) await performScan(toScan.id, r.pick(['Suresh K (radiographer)', 'Madhavi P (radiographer)', 'Ravi Teja (sonographer)'])).catch(() => {});
  const waiting = (await one(`SELECT count(*)::int AS n FROM imaging_orders WHERE status='done'`)).n;
  if (waiting > 5 && r.chance(0.3)) {
    const o = await one(`SELECT id, code FROM imaging_orders WHERE status='done' AND performed_at < now() - interval '20 minutes' AND NOT (priority='urgent' AND code='CT-BRAIN' AND clinical_note LIKE 'Fall in the ward%') ORDER BY performed_at LIMIT 1`);
    if (o) {
      const t = TEMPLATES[o.code];
      const [findings, impression] = t.abnormal && r.chance(0.3) ? t.abnormal : t.normal;
      await signReport(o.id, { findings, impression, critical: false }, r.pick(RADS)).catch(() => {});
    }
  }
  // Wards ask the store for supplies; if the queue grows long another storekeeper issues the oldest.
  if (r.chance(0.12)) {
    const w = await one(`SELECT id, name FROM wards ORDER BY random() LIMIT 1`);
    const items = await many(`SELECT code, daily_use FROM store_items ORDER BY random() LIMIT ${r.int(2, 4)}`);
    const ind = await one(`INSERT INTO indents (ward_id, requested_by, status) VALUES ($1,$2,'requested') RETURNING id`, [w.id, `${r.pick(NURSES)}, ${w.name}`]);
    for (const it of items) await q(`INSERT INTO indent_lines (indent_id, item_code, qty) VALUES ($1,$2,$3)`, [ind.id, it.code, Math.max(2, Math.round(it.daily_use / r.int(4, 10)))]);
    await emitEvent({ type: 'stores.indent', module: 'Stores', summary: `${w.name} asked the store for ${items.length} items`, entity: 'indent', entityId: ind.id, payload: { indentId: ind.id } });
  }
  const pend = await one(`SELECT count(*)::int AS n, min(id) AS oldest FROM indents WHERE status='requested'`);
  if (pend.n > 12) await issueIndent(pend.oldest, 'Store assistant', 0).catch(() => {});
  // Leave requests trickle in.
  if (r.chance(0.03) && (await one(`SELECT count(*)::int AS n FROM leave_requests WHERE status='pending'`)).n < 15) {
    const s = await one(`SELECT p.staff_id FROM hr_profiles p JOIN staff s ON s.id=p.staff_id WHERE s.role_code IN ('nurse','technician','reception') ORDER BY random() LIMIT 1`);
    const start = r.int(2, 12); const days = r.int(1, 3);
    const l = await one(`INSERT INTO leave_requests (staff_id, kind, from_day, to_day, days, reason, status) VALUES ($1,$2,$3::date + $4::int,$3::date + $4::int + $5::int - 1,$5,$6,'pending') RETURNING id`,
      [s.staff_id, r.pick(['casual', 'sick', 'earned']), istDateStr(), start, days, r.pick(REASONS)]);
    await emitEvent({ type: 'hr.leave_requested', module: 'People', summary: `New leave request (${days} ${days === 1 ? 'day' : 'days'})`, entity: 'leave_request', entityId: l.id });
  }
}

// Paused while the demo is being reset, so nothing is written between the wipe and the fresh seed.
let paused = false;
export const pauseModules = () => { paused = true; };
export const resumeModules = () => { paused = false; };
const guard = (fn, label) => () => (paused ? null : fn().catch((e) => console.error(`[modules] ${label}`, e.message)));

export function startModules() {
  onEvent(async (ev) => {
    if (paused) return;
    if (ev.type === 'rad.reported') return onReported(ev);
    if (ev.type === 'stores.grn') return onGrn(ev);
    if (ev.type === 'stores.po') return onPo(ev);
  });
  setInterval(guard(moduleScan, 'scan'), 90000);
  setTimeout(guard(moduleScan, 'scan'), 8000);
  setInterval(guard(markAttendance, 'attendance'), 60000);
  setInterval(guard(postPending, 'accounts'), 30000);
  if (config.demo) setInterval(guard(simulate, 'sim'), 10000);
}
