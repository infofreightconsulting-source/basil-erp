// Ask Basil, part 1: understanding a question. No outside AI service: the question is matched against
// this hospital's own vocabulary (its departments, wards, tests, medicines, doctors and patients) and a
// fixed set of things Basil knows how to look up. When it is not sure, it says so or asks which one.
import { one, many } from '../db.js';
import { LAB_TESTS } from '../lib/clinical.js';

// ---------- vocabulary ----------
const DEPT_ALIASES = {
  CARD: ['cardio', 'cardiology', 'heart'], CTVS: ['ctvs', 'cardiac surgery', 'cardiothoracic'], 
  NEUR: ['neuro', 'neurology'], NSUR: ['neurosurgery'], ORTH: ['ortho', 'orthopaedics', 'orthopedics', 'bones'], GAST: ['gastro', 'gastroenterology'],
  GMED: ['general medicine'], GSUR: ['general surgery'], NEPH: ['nephro', 'nephrology', 'kidney'], PULM: ['pulmo', 'pulmonology', 'chest', 'lungs'],
  OBGY: ['obs', 'gynae', 'gyn', 'obgyn', 'obstetrics', 'gynaecology'], PAED: ['paeds', 'peds', 'paediatrics', 'pediatrics', 'children'], NEON: ['neonatology', 'nicu'],
  ONCO: ['oncology', 'cancer', 'medical oncology'], RONC: ['radiation oncology', 'radiotherapy'], ENDO: ['endo', 'endocrinology', 'diabetes'],
  EMER: ['emergency', 'er', 'casualty', 'a&e'], DERM: ['derma', 'dermatology', 'skin'], OPHT: ['eye', 'ophthalmology', 'ophtho'], ENT: ['ent'],
  URO: ['uro', 'urology'], PSYC: ['psych', 'psychiatry'], RHEU: ['rheum', 'rheumatology'], HPB: ['liver surgery', 'hpb'], DENT: ['dental', 'dentistry'],
  PLAS: ['plastic surgery', 'plastics'], PMR: ['physio', 'physiotherapy', 'rehab'], FERT: ['ivf', 'fertility'], PSUR: ['paediatric surgery'],
};
const TEST_ALIASES = {
  HB: ['haemoglobin', 'hemoglobin', 'hb'], WBC: ['wbc', 'white cells', 'white count', 'leucocytes'], PLT: ['platelets', 'platelet', 'plt'],
  CREAT: ['creatinine', 'creat', 'kidney function'], NA: ['sodium', 'na'], K: ['potassium', 'k'], GLU: ['glucose', 'sugar', 'blood sugar', 'grbs'],
  TROP: ['troponin', 'trop'], LACT: ['lactate'], INR: ['inr', 'clotting', 'pt inr'],
};

let vocab = { at: 0 };
export async function vocabulary() {
  if (Date.now() - vocab.at < 5 * 60000) return vocab;
  const [departments, wards, drugs, doctors] = await Promise.all([
    many(`SELECT id, code, name, kind, has_opd FROM departments ORDER BY length(name) DESC`),
    many(`SELECT id, code, name, kind FROM wards ORDER BY length(name) DESC`),
    many(`SELECT code, name, strength FROM drugs ORDER BY length(name) DESC`),
    many(`SELECT id, name, department_id FROM staff WHERE role_code='doctor' AND active`),
  ]);
  vocab = { at: Date.now(), departments, wards, drugs, doctors };
  return vocab;
}

const norm = (s) => ` ${String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9&.\s-]/g, ' ').replace(/\s+/g, ' ').trim()} `;
const has = (t, words) => words.some((w) => t.includes(` ${w} `) || t.includes(` ${w}s `));

// ---------- dates (IST) ----------
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
export function period(t) {
  const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const add = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const mStart = new Date(today.getFullYear(), today.getMonth(), 1);
  if (has(t, ['yesterday'])) return { key: 'yesterday', from: iso(add(today, -1)), to: iso(add(today, -1)), label: 'yesterday' };
  if (t.includes(' last month ') || t.includes(' previous month ')) {
    const s = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    return { key: 'last_month', from: iso(s), to: iso(add(mStart, -1)), label: `in ${MONTHS[s.getMonth()][0].toUpperCase()}${MONTHS[s.getMonth()].slice(1)}` };
  }
  if (t.includes(' this month ') || t.includes(' month to date ') || t.includes(' mtd ') || t.includes(' so far this month ')) return { key: 'this_month', from: iso(mStart), to: iso(today), label: 'this month' };
  if (t.includes(' last week ') || t.includes(' last 7 days ') || t.includes(' past week ') || t.includes(' past 7 days ')) return { key: 'last_7', from: iso(add(today, -7)), to: iso(add(today, -1)), label: 'in the last 7 days' };
  if (t.includes(' this week ')) { const dow = (today.getDay() + 6) % 7; return { key: 'this_week', from: iso(add(today, -dow)), to: iso(today), label: 'this week' }; }
  if (t.includes(' last 30 days ') || t.includes(' past 30 days ')) return { key: 'last_30', from: iso(add(today, -30)), to: iso(add(today, -1)), label: 'in the last 30 days' };
  const m = t.match(/ (\d{1,2})(?:st|nd|rd|th)? (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* /) || t.match(/ (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2}) /);
  if (m) {
    const [day, mon] = /\d/.test(m[1]) ? [Number(m[1]), m[2]] : [Number(m[2]), m[1]];
    const mi = MONTHS.findIndex((x) => x.startsWith(mon));
    let d = new Date(today.getFullYear(), mi, day);
    if (d > today) d = new Date(today.getFullYear() - 1, mi, day);
    return { key: 'date', from: iso(d), to: iso(d), label: `on ${day} ${MONTHS[mi][0].toUpperCase()}${MONTHS[mi].slice(1, 3)}` };
  }
  return { key: 'today', from: iso(today), to: iso(today), label: 'today', implicit: !has(t, ['today', 'now', 'right now', 'currently']) };
}

// ---------- things named in the question ----------
function findDepartment(t, v) {
  for (const d of v.departments) if (t.includes(` ${d.name.toLowerCase()} `)) return d;
  for (const [code, words] of Object.entries(DEPT_ALIASES)) if (has(t, words)) return v.departments.find((d) => d.code === code);
  return null;
}
function findWard(t, v) {
  for (const w of v.wards) if (t.includes(` ${w.name.toLowerCase()} `)) return w;
  return null;
}
function findTests(t) {
  return Object.entries(TEST_ALIASES).filter(([, words]) => has(t, words)).map(([code]) => code);
}
function findDrug(t, v) {
  for (const d of v.drugs) if (t.includes(` ${d.name.toLowerCase()} `) || t.includes(` ${d.name.toLowerCase().split(' ')[0]} `)) return d;
  return null;
}
function findDoctor(t, v) {
  const m = t.match(/ (?:dr|dr\.|doctor) ([a-z]+)(?: ([a-z]+))? /);
  if (!m) return null;
  const want = [m[1], m[2]].filter(Boolean);
  const list = v.doctors.filter((d) => want.every((w) => d.name.toLowerCase().includes(w)));
  return list.length === 1 ? list[0] : list.length > 1 ? { many: list.slice(0, 6) } : null;
}

const STOP = new Set(('a an and are as at be bill billing by can could details did do does doing find for from get give has have he her him his how i in ' +
  'is it lab labs latest let me medicine medicines my of on patient patients please report reports result results search share show she status ' +
  'summary tell than that the their them there these they this to today up vitals was what when where which who whom why will with would you your about ' +
  'look case update updates admitted info information record records current currently bed ward much owe owes due paid pay payment charges amount').split(' '));

// Patient by UHID, IP number, or name (two or more words, or one distinctive word when the question is plainly about a patient).
export async function findPatient(raw, t, { allowSingle }) {
  const uhid = raw.match(/\bBSL\d{4,}\b/i);
  if (uhid) return one(`SELECT id, name, uhid FROM patients WHERE upper(uhid)=upper($1)`, [uhid[0]]).then((p) => (p ? [p] : []));
  const ip = raw.match(/\bIP\d{6,}\b/i);
  if (ip) return many(`SELECT p.id, p.name, p.uhid FROM admissions a JOIN patients p ON p.id=a.patient_id WHERE upper(a.ip_no)=upper($1)`, [ip[0]]);
  const words = t.trim().split(' ').filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w));
  const tries = [];
  for (let n = Math.min(3, words.length); n >= (allowSingle ? 1 : 2); n--) {
    for (let i = 0; i + n <= words.length; i++) tries.push(words.slice(i, i + n));
  }
  for (const w of tries) {
    if (w.length === 1 && w[0].length < 4) continue;
    const rows = await many(
      `SELECT p.id, p.name, p.uhid, (a.id IS NOT NULL) AS admitted FROM patients p
         LEFT JOIN admissions a ON a.patient_id=p.id AND a.status='admitted'
        WHERE lower(p.name) LIKE $1 ORDER BY (a.id IS NOT NULL) DESC, p.id DESC LIMIT 6`, [`%${w.join(' ')}%`]);
    if (rows.length) {
      const admitted = rows.filter((r) => r.admitted);
      return admitted.length === 1 ? admitted : rows;
    }
  }
  return [];
}

// ---------- what the question is about ----------
const TOPICS = [
  ['help', /^ ?(hi|hello|hey|help|namaste|good (morning|afternoon|evening)|what can you do|how (do|can) i use|who are you)\b/],
  ['define', /\b(what (is|does|do|are)|meaning of|define|explain the term)\b.*\b(news2|news 2|early warning|occupancy|average (length of )?stay|alos|triage|red triage|reorder level|claim risk|escalat\w*|ack\w*|uhid|abha|ip number)\b/],
  ['notifications', /\bnotifications?\b|\bbell\b|\bunread\b/],
  ['security', /\b(door|doors|access|denied|forced|held open|failed sign|failed log|login attempts|sign-in attempts|intrud|security)\b/],
  ['stock', /\b(stock|inventory|reorder|running low|out of stock|how many .* left)\b/],
  ['bill', /\b(bill|billing|owe|owes|outstanding for|balance due|payment|paid|charges|invoice|receipt)\b/],
  ['labs', /\b(lab|labs|result|results|report|reports|test|tests|investigation|haemoglobin|hemoglobin|creatinine|potassium|sodium|troponin|glucose|sugar|platelet|lactate|inr|wbc)\b/],
  ['meds', /\b(medicine|medicines|medication|medications|drug|drugs|prescri\w*|tablet|tablets|injection|on what)\b/],
  ['vitals', /\b(vitals|vital signs|news2|news 2|early warning|pulse|blood pressure|\bbp\b|oxygen|spo2|saturation|temperature|fever)\b/],
  ['alerts', /\b(alerts?|needs? (my )?attention|flagged|escalat\w*|urgent|critical (cases|patients|issues)|what should i (do|look at)|anything i should)\b/],
  ['list', /\b(who is|who are|who has|who have|which patients|list (of )?patients|patients (in|on|under|admitted|getting)|getting worse|deteriorat\w*|sickest|show (me )?(the )?patients|waiting (in|for|at)|queue)\b/],
  ['why', /\b(why|reason|explain|what (changed|happened) to|what drove)\b/],
  ['metric', /\b(occupancy|beds?|icu|emergency|\ber\b|casualty|outpatients?|\bop\b|\bopd\b|clinic|admissions?|admitted today|discharges?|revenue|billed|income|collections?|collected|outstanding|receivables|average stay|alos|length of stay|theatres?|\bot\b|surger(y|ies)|operations|events?|how many|how much|total|numbers?|figures?|dashboard|kpi|how are we doing|how is the hospital|how did we do|overview|summary)\b/],
  ['search', /^ ?(find|search|look up|lookup|where is|show)\b/],
];

export async function understand(raw, context = {}) {
  const v = await vocabulary();
  const t = norm(raw);
  const topics = TOPICS.filter(([, re]) => re.test(t)).map(([k]) => k);
  const dept = findDepartment(t, v);
  const ward = findWard(t, v);
  const tests = findTests(t);
  const drug = findDrug(t, v);
  const doctor = findDoctor(t, v);
  const pronoun = /\b(he|she|him|her|his|their|this patient|the patient|same patient)\b/.test(t);
  const patientish = topics.some((x) => ['bill', 'labs', 'meds', 'vitals'].includes(x)) || /\b(patient|about|status of|how is|condition of|details of|case of)\b/.test(t);
  return { raw, t, topics, dept, ward, tests, drug, doctor, pronoun, patientish, period: period(t), context, vocab: v };
}
