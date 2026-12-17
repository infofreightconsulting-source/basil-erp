// The patient side of Basil: clinic sessions, rooms, live queues and the patient's inbox.
// Shared by the patient app, the staff clinic screens, the waiting-hall display and the journey view.
import { one, many } from '../db.js';
import { config } from '../config.js';
import { istAt, istDateStr, istParts } from '../lib/time.js';
import { toAccount } from '../realtime.js';

export const SESSIONS = [
  { key: 'morning', label: 'Morning', start: [9, 0], end: [13, 0] },
  { key: 'afternoon', label: 'Afternoon', start: [14, 0], end: [17, 0] },
  { key: 'evening', label: 'Evening', start: [17, 30], end: [20, 30] },
];
export const TOKENS_PER_SESSION = 24;
// Minutes a consultation takes on average. The demo runs faster so a whole visit fits in a short meeting.
export const AVG_MINUTES = config.demo ? 3 : 10;

const dayOffset = (date) => Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${istDateStr()}T12:00:00Z`)) / 86400000);

// The clinic sessions on a date. In the demo a "now" session is always open today, so the journey can be
// shown at any hour; it is labelled as a demo session to the patient and the staff.
export function sessionsOn(date) {
  const off = dayOffset(date);
  const dow = istParts(istAt(off, 12)).dow;
  const list = SESSIONS.filter((s) => dow !== 0 || s.key === 'morning').map((s) => ({
    ...s, startAt: istAt(off, ...s.start), endAt: istAt(off, ...s.end), demo: false,
  }));
  if (config.demo && off === 0) {
    const now = Date.now();
    if (!list.some((s) => now >= s.startAt.getTime() - 30 * 60000 && now < s.endAt.getTime() - 30 * 60000)) {
      list.unshift({ key: 'demo', label: 'Now (demo session)', startAt: new Date(now - 5 * 60000), endAt: new Date(now + 4 * 3600000), demo: true });
    }
  }
  return list;
}
export const sessionOf = (date, key) => sessionsOn(date).find((s) => s.key === key) || null;

// Where a doctor sees patients: block, floor and room, derived from the department's building.
export function roomFor(doc) {
  const floor = 1 + ((doc.department_id * 3) % Math.max(1, (doc.floors || 6) - 1));
  const room = floor * 100 + 10 + (doc.id % 40);
  return { block: doc.building_code, blockName: doc.building_name, floor, room: String(room), label: `Room ${room}, floor ${floor}, ${doc.building_name} (Block ${doc.building_code})` };
}

export async function doctorInfo(doctorId) {
  return one(
    `SELECT s.id, s.name, s.designation, s.department_id, d.name AS department, d.opd_fee AS fee, d.building_id,
            b.code AS building_code, b.name AS building_name, b.floors
       FROM staff s JOIN departments d ON d.id=s.department_id JOIN buildings b ON b.id=d.building_id
      WHERE s.id=$1 AND s.role_code='doctor' AND s.active AND d.has_opd`, [doctorId]);
}

// Doctors work most sessions; each has one weekday afternoon off, so the choice looks real.
export const worksSession = (doctorId, date, key) => {
  if (key === 'demo') return true;
  const dow = istParts(istAt(dayOffset(date), 12)).dow;
  return !(key !== 'morning' && dow === 1 + (doctorId % 6));
};

// The live queue of one doctor's session: who is with the doctor, who is waiting, and estimates for each.
export async function sessionQueue(doctorId, date, key) {
  const s = sessionOf(date, key);
  const rows = await many(
    `SELECT v.id, v.patient_id, v.token_no, v.status, v.account_id, v.checked_in_at, v.called_at, v.on_the_way_at, v.done_at, v.booked_at, v.visit_type, v.late_minutes, v.reason,
            p.name, p.uhid
       FROM op_visits v JOIN patients p ON p.id=v.patient_id
      WHERE v.doctor_id=$1 AND v.visit_date=$2 AND v.session=$3 AND v.source='app' AND v.status <> 'cancelled'
      ORDER BY v.token_no`, [doctorId, date, key]);
  const current = rows.find((r) => r.status === 'in_consult') || null;
  const waiting = rows.filter((r) => r.status === 'booked' || r.status === 'waiting');
  const start = Math.max(Date.now(), s ? s.startAt.getTime() : Date.now());
  waiting.forEach((r, i) => {
    r.ahead = i + (current ? 1 : 0);
    r.estMinutes = Math.max(0, Math.round((start - Date.now()) / 60000 + (i + (current ? 0.5 : 0)) * AVG_MINUTES));
    r.estAt = new Date(Date.now() + r.estMinutes * 60000).toISOString();
  });
  const done = rows.filter((r) => r.status === 'done').length;
  return { session: s, current, waiting, done, total: rows.length, rows, nextPresent: waiting.find((r) => r.status === 'waiting') || null };
}

// Accounts linked to a patient, so the right phones hear about that patient's care.
export async function accountsFor(patientId) {
  if (!patientId) return [];
  return many(`SELECT m.account_id, m.relation, a.phone FROM account_members m JOIN patient_accounts a ON a.id=m.account_id WHERE m.patient_id=$1`, [patientId]);
}

// A message to the patient's phone (WhatsApp in production; the app inbox in the demo). With a dedupe key,
// messages within the same minute are merged into one so a batch of results is a single message.
// replace: true keeps one up-to-date message instead (the latest check on an admitted family member).
export async function sendToPatient(accountId, { kind, title, body = '', link = null, dedupeKey = null, eventId = null, replace = false, patientId = null }) {
  const row = dedupeKey
    ? await one(
      `INSERT INTO patient_inbox (account_id, kind, title, body, link, dedupe_key, source_event_id, patient_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$9)
       ON CONFLICT (account_id, dedupe_key) WHERE dedupe_key IS NOT NULL
       DO UPDATE SET title = EXCLUDED.title, body = CASE WHEN $8 THEN EXCLUDED.body WHEN position(EXCLUDED.body IN patient_inbox.body) > 0 THEN patient_inbox.body ELSE patient_inbox.body || ' · ' || EXCLUDED.body END,
                     read_at = NULL, created_at = now()
       RETURNING id`, [accountId, kind, title, body, link, dedupeKey, eventId, replace, patientId])
    : await one(`INSERT INTO patient_inbox (account_id, kind, title, body, link, source_event_id, patient_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [accountId, kind, title, body, link, eventId, patientId]);
  toAccount(accountId, 'inbox', { id: row.id, kind, title });
  return row;
}

export const ageOf = (dob) => {
  const d = new Date(dob); const n = new Date();
  let a = n.getFullYear() - d.getFullYear();
  if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--;
  return a;
};

export const hm = (d) => new Date(d).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true });
