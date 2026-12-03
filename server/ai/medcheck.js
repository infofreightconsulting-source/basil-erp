// Prescription checks. Before a medicine is saved, Basil compares it with the patient's latest results
// and current medicines and explains anything risky. The doctor decides: a warning can be overridden,
// but only with a reason, which is kept with the prescription and shown to pharmacy.
import { one, many } from '../db.js';

async function latest(patientId, code) {
  return one(
    `SELECT value, unit, flag, resulted_at FROM lab_results WHERE patient_id=$1 AND test_code=$2 AND resulted_at > now() - interval '7 days'
      ORDER BY resulted_at DESC LIMIT 1`, [patientId, code],
  );
}
const when = (r) => new Date(r.resulted_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export async function checkPrescription(patientId, drug) {
  const out = [];
  const flags = drug.flags || [];
  const [k, creat, inr, plt, glu, active] = await Promise.all([
    latest(patientId, 'K'), latest(patientId, 'CREAT'), latest(patientId, 'INR'), latest(patientId, 'PLT'), latest(patientId, 'GLU'),
    many(`SELECT m.drug_code, d.name, d.flags FROM medication_orders m JOIN drugs d ON d.code=m.drug_code
           WHERE m.patient_id=$1 AND m.status IN ('pending','dispensed') AND m.ordered_at > now() - (m.days * interval '1 day')`, [patientId]),
  ]);

  if (active.some((m) => m.drug_code === drug.code)) {
    out.push({ level: 'medium', code: 'duplicate', message: `${drug.name} is already prescribed for this patient and still active.` });
  }
  if (flags.includes('raises_k') && k && Number(k.value) > 5.1) {
    out.push({ level: Number(k.value) >= 6 ? 'critical' : 'high', code: 'potassium_high',
      message: `Latest potassium is ${k.value} ${k.unit} (${when(k)}), above the safe range. ${drug.name} can raise potassium further and trigger a dangerous heart rhythm.` });
  }
  if (flags.includes('lowers_k') && k && Number(k.value) < 3.5) {
    out.push({ level: 'high', code: 'potassium_low', message: `Latest potassium is ${k.value} ${k.unit} (${when(k)}), below the safe range. ${drug.name} lowers it further.` });
  }
  if ((flags.includes('nephrotoxic') || flags.includes('kidney_caution')) && creat && Number(creat.value) > 1.2) {
    out.push({ level: flags.includes('nephrotoxic') ? 'high' : 'medium', code: 'kidney',
      message: `Latest creatinine is ${creat.value} ${creat.unit} (${when(creat)}): the kidneys are not clearing well. ${drug.name} ${flags.includes('nephrotoxic') ? 'can damage the kidneys further' : 'needs a lower dose or another choice when kidney function is poor'}.` });
  }
  if ((flags.includes('anticoagulant') || flags.includes('bleeding_risk')) && ((inr && Number(inr.value) > 1.5) || (plt && Number(plt.value) < 100))) {
    const r = inr && Number(inr.value) > 1.5 ? `INR is ${inr.value}` : `platelets are ${plt.value} ${plt.unit}`;
    out.push({ level: 'high', code: 'bleeding', message: `Latest ${r}: the blood is already slow to clot. ${drug.name} adds to the risk of serious bleeding.` });
  }
  if (flags.includes('anticoagulant')) {
    const other = active.find((m) => m.drug_code !== drug.code && (m.flags || []).includes('anticoagulant'));
    if (other) out.push({ level: 'high', code: 'double_anticoagulant', message: `${other.name} is already prescribed. Two anticoagulants together greatly increase bleeding risk.` });
  }
  if (flags.includes('lowers_glucose') && glu && Number(glu.value) < 70) {
    out.push({ level: 'high', code: 'glucose_low', message: `Latest blood sugar is ${glu.value} ${glu.unit} (${when(glu)}), already low. ${drug.name} lowers it further.` });
  }
  const rank = { critical: 0, high: 1, medium: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
