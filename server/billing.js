// Inpatient charges, worked out from what actually happened during the stay. The tariff below is the
// demo hospital's own price list (synthetic). Days are counted as started 24-hour periods, minimum one.
import { one, many } from './db.js';

export const TARIFF = {
  admission: 1000,      // admission and medical records, once
  doctorVisit: 1500,    // consultant visit, per day
  nursing: 800,         // nursing care, per day
};

export async function chargesFor(admissionId, until = new Date()) {
  const a = await one(
    `SELECT a.id, a.admitted_at, a.discharged_at, a.payer, w.name AS ward, w.bed_rate
       FROM admissions a LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id WHERE a.id=$1`, [admissionId],
  );
  if (!a) return null;
  const end = a.discharged_at ? new Date(a.discharged_at) : until;
  const days = Math.max(1, Math.ceil((end - new Date(a.admitted_at)) / 86400000));
  const tests = await many(
    `SELECT c.name, o.price, count(*)::int AS n FROM lab_orders o JOIN test_catalogue c ON c.code=o.test_code
      WHERE o.admission_id=$1 AND o.status <> 'cancelled' GROUP BY c.name, o.price ORDER BY c.name`, [admissionId],
  );
  const items = [
    { kind: 'admission', label: 'Admission and medical records', qty: 1, rate: TARIFF.admission },
    { kind: 'bed', label: `Bed charges — ${a.ward || 'ward'}`, qty: days, rate: a.bed_rate || 0 },
    { kind: 'doctor', label: 'Consultant visits', qty: days, rate: TARIFF.doctorVisit },
    { kind: 'nursing', label: 'Nursing care', qty: days, rate: TARIFF.nursing },
    ...tests.map((t) => ({ kind: 'lab', label: `Laboratory — ${t.name}`, qty: t.n, rate: t.price })),
  ].map((i) => ({ ...i, amount: i.qty * i.rate }));
  return { days, items, total: items.reduce((s, i) => s + i.amount, 0), payer: a.payer };
}
