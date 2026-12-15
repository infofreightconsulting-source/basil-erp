// Pharmacy: the dispensing queue and the stock. Dispensing takes stock out (never below zero), records
// the movement, and puts the medicine on the patient's bill. Falling below the reorder level is an event.
import { Router } from 'express';
import { one, many, pool } from '../db.js';
import { requireModule, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { emitEvent } from '../events.js';

const router = Router();
router.use(requireModule('pharmacy'));
const fail = (res, code, error) => { res.status(code).json({ error }); return null; };

router.get('/queue', wrap(async (req, res) => {
  const rows = await many(
    `SELECT m.id, m.dose, m.route, m.frequency, m.days, m.quantity, m.instructions, m.warnings, m.override_reason, m.ordered_at,
            d.code AS drug_code, d.name AS drug, d.strength, d.form, d.unit, d.stock, d.price,
            p.id AS patient_id, p.name AS patient, p.uhid, w.name AS ward, b.code AS bed, u.display_name AS doctor
       FROM medication_orders m JOIN drugs d ON d.code=m.drug_code JOIN patients p ON p.id=m.patient_id
       LEFT JOIN admissions a ON a.id=m.admission_id LEFT JOIN beds b ON b.id=a.bed_id LEFT JOIN wards w ON w.id=b.ward_id
       LEFT JOIN users u ON u.id=m.ordered_by
      WHERE m.status='pending' ORDER BY (jsonb_array_length(m.warnings) > 0) DESC, m.ordered_at LIMIT 200`);
  const today = await one(
    `SELECT count(*)::int AS n, COALESCE(sum(dispensed_qty * unit_price),0)::bigint AS value FROM medication_orders
      WHERE dispensed_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`);
  res.json({ queue: rows, today });
}));

router.get('/stock', wrap(async (req, res) => {
  res.json(await many(
    `SELECT d.code, d.name, d.strength, d.form, d.unit, d.price, d.stock, d.reorder_level,
            (SELECT COALESCE(-sum(change),0) FROM stock_movements s WHERE s.drug_code=d.code AND s.change < 0 AND s.at > now() - interval '7 days')::int AS used_7d
       FROM drugs d ORDER BY (d.stock <= d.reorder_level) DESC, d.name`));
}));

async function moveStock(client, code, change, reason, reference, userId) {
  const d = (await client.query(`UPDATE drugs SET stock = stock + $2 WHERE code=$1 AND stock + $2 >= 0 RETURNING code, name, strength, stock, reorder_level`, [code, change])).rows[0];
  if (!d) return null;
  await client.query(`INSERT INTO stock_movements (drug_code, change, balance, reason, reference, by_user) VALUES ($1,$2,$3,$4,$5,$6)`, [code, change, d.stock, reason, reference, userId]);
  return d;
}

// Dispense one prescription: stock moves, the order is marked, and the event goes on the stream.
// Used by the pharmacy screen, and by the demo autopilot for clinic prescriptions nobody dispensed.
export async function dispenseOrder(orderId, quantity, uid, req = null) {
  const client = await pool.connect();
  let m; let d;
  try {
    await client.query('BEGIN');
    m = (await client.query(`SELECT m.*, p.name AS patient, dr.name AS drug, dr.price FROM medication_orders m JOIN patients p ON p.id=m.patient_id JOIN drugs dr ON dr.code=m.drug_code
                              WHERE m.id=$1 FOR UPDATE OF m`, [orderId])).rows[0];
    if (!m) throw Object.assign(new Error('Prescription not found'), { status: 404 });
    if (m.status !== 'pending') throw Object.assign(new Error(m.status === 'stopped' ? 'The doctor has stopped this medicine' : 'Already dispensed'), { status: 409 });
    const qty = Math.round(Number(quantity ?? m.quantity));
    if (!(qty >= 1 && qty <= m.quantity)) throw Object.assign(new Error(`Dispense between 1 and ${m.quantity}`), { status: 400 });
    d = await moveStock(client, m.drug_code, -qty, 'dispensed', `Rx ${m.id}`, uid);
    if (!d) throw Object.assign(new Error('Not enough stock to dispense this quantity'), { status: 409 });
    await client.query(`UPDATE medication_orders SET status='dispensed', dispensed_by=$2, dispensed_at=now(), dispensed_qty=$3, unit_price=$4 WHERE id=$1`, [m.id, uid, qty, m.price]);
    await client.query('COMMIT');
    m.qty = qty;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  await audit(req || { user: { username: 'demo-autopilot', role: 'system' } }, 'med.dispense', 'medication_order', m.id, { drug: m.drug_code, quantity: m.qty, stockAfter: d.stock, outcome: 'saved' });
  await emitEvent({ type: 'med.dispensed', module: 'Pharmacy', summary: `${m.drug} ×${m.qty} dispensed for ${m.patient}`, entity: 'medication_order', entityId: m.id, patientId: m.patient_id,
    payload: { orderId: m.id, drug: m.drug_code, quantity: m.qty } });
  if (d.stock <= d.reorder_level && d.stock + m.qty > d.reorder_level) {
    await emitEvent({ type: 'stock.low', module: 'Pharmacy', summary: `${d.name} ${d.strength} is below its reorder level (${d.stock} left)`, entity: 'drug',
      payload: { code: d.code, name: `${d.name} ${d.strength}`, stock: d.stock, reorder: d.reorder_level } });
  }
  return d;
}

router.post('/orders/:id/dispense', wrap(async (req, res) => {
  try {
    const d = await dispenseOrder(Number(req.params.id), req.body?.quantity, req.user.uid, req);
    res.json({ ok: true, stock: d.stock });
  } catch (e) {
    if (e.status) return fail(res, e.status, e.message);
    throw e;
  }
}));

router.post('/stock/:code/receive', wrap(async (req, res) => {
  const qty = Math.round(Number(req.body?.quantity));
  const reference = String(req.body?.reference || '').trim().slice(0, 60);
  if (!(qty >= 1 && qty <= 100000)) return fail(res, 400, 'Enter the quantity received');
  if (reference.length < 3) return fail(res, 400, 'Enter the supplier invoice or GRN number');
  const client = await pool.connect();
  let d;
  try {
    await client.query('BEGIN');
    d = await moveStock(client, String(req.params.code), qty, 'received', reference, req.user.uid);
    if (!d) throw Object.assign(new Error('Medicine not found'), { status: 404 });
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    if (e.status) return fail(res, e.status, e.message);
    throw e;
  } finally {
    client.release();
  }
  await audit(req, 'stock.receive', 'drug', d.code, { quantity: qty, reference, stockAfter: d.stock, outcome: 'saved' });
  await emitEvent({ type: 'stock.received', module: 'Pharmacy', summary: `${d.name} ${d.strength}: ${qty} received (${reference})`, entity: 'drug', payload: { code: d.code, quantity: qty } });
  res.json({ ok: true, stock: d.stock });
}));

export default router;
