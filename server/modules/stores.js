// Stores and purchasing: everything a hospital uses that is not a medicine. Wards ask for supplies (indents),
// the store issues them, purchase orders go to vendors, and goods received (GRN) add stock and a payable.
// The AI works out how many days each item will last and suggests what to order; a person places the order.
import { Router } from 'express';
import { one, many, pool } from '../db.js';
import { requireModule, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { emitEvent } from '../events.js';
import { istDateStr } from '../lib/time.js';

async function move(client, code, change, reason, reference, userId) {
  const s = (await client.query(`UPDATE store_items SET stock = stock + $2 WHERE code=$1 AND stock + $2 >= 0 RETURNING code, name, stock, reorder_level`, [code, change])).rows[0];
  if (!s) return null;
  await client.query(`INSERT INTO store_movements (item_code, change, balance, reason, reference, by_user) VALUES ($1,$2,$3,$4,$5,$6)`, [code, change, s.stock, reason, reference, userId]);
  return s;
}

// Average daily issues over the last 14 days (falls back to the item's usual use) and days of stock left.
export async function coverage() {
  return many(
    `SELECT i.code, i.name, i.category, i.unit, i.price, i.stock, i.reorder_level, i.vendor_id, v.name AS vendor, v.lead_days,
            GREATEST(1, COALESCE(u.used, 0) / 14.0, CASE WHEN u.used IS NULL THEN i.daily_use ELSE 0 END)::numeric(10,1) AS per_day,
            (SELECT COALESCE(sum(l.qty),0) FROM po_lines l JOIN purchase_orders po ON po.id=l.po_id WHERE l.item_code=i.code AND po.status='sent')::int AS on_order
       FROM store_items i LEFT JOIN vendors v ON v.id=i.vendor_id
       LEFT JOIN (SELECT item_code, -sum(change) AS used FROM store_movements WHERE change < 0 AND reason='issued' AND at > now() - interval '14 days' GROUP BY item_code) u ON u.item_code=i.code
      ORDER BY i.category, i.name`).then((rows) => rows.map((r) => {
    const perDay = Number(r.per_day);
    const daysLeft = Math.floor(r.stock / perDay);
    // Order enough for 30 days of use, less what is in stock and already on order; round to tens.
    const suggest = Math.max(0, Math.ceil((perDay * (30 + r.lead_days) - r.stock - r.on_order) / 10) * 10);
    return { ...r, per_day: perDay, days_left: daysLeft, suggest, at_risk: daysLeft <= r.lead_days + 2 && r.on_order === 0 };
  }));
}

export async function issueIndent(id, by, userId, req = null) {
  const client = await pool.connect();
  let ind; const issued = [];
  try {
    await client.query('BEGIN');
    ind = (await client.query(`SELECT i.*, COALESCE(w.name, d.name) AS place FROM indents i LEFT JOIN wards w ON w.id=i.ward_id LEFT JOIN departments d ON d.id=i.department_id WHERE i.id=$1 FOR UPDATE OF i`, [id])).rows[0];
    if (!ind) throw Object.assign(new Error('Request not found'), { status: 404 });
    if (ind.status !== 'requested') throw Object.assign(new Error('This request has already been handled'), { status: 409 });
    const lines = (await client.query(`SELECT l.*, s.name, s.stock FROM indent_lines l JOIN store_items s ON s.code=l.item_code WHERE l.indent_id=$1`, [id])).rows;
    for (const l of lines) {
      const qty = Math.min(l.qty, l.stock);
      if (qty > 0) await move(client, l.item_code, -qty, 'issued', `Indent ${id} — ${ind.place}`, userId);
      await client.query(`UPDATE indent_lines SET issued_qty=$3 WHERE indent_id=$1 AND item_code=$2`, [id, l.item_code, qty]);
      issued.push({ ...l, issued: qty });
    }
    await client.query(`UPDATE indents SET status='issued', issued_at=now(), issued_by=$2 WHERE id=$1`, [id, by]);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  const short = issued.filter((l) => l.issued < l.qty);
  const value = (await one(`SELECT COALESCE(sum(l.issued_qty * s.price),0)::int AS v FROM indent_lines l JOIN store_items s ON s.code=l.item_code WHERE l.indent_id=$1`, [id])).v;
  await audit(req || { user: { username: by, role: 'system' } }, 'stores.issue', 'indent', id, { lines: issued.length, short: short.length, outcome: 'saved' });
  await emitEvent({ type: 'stores.issued', module: 'Stores', summary: `Supplies issued to ${ind.place} (${issued.length} items${short.length ? `, ${short.length} short` : ''})`,
    entity: 'indent', entityId: id, payload: { indentId: id, value, short: short.map((l) => l.name) } });
  for (const l of issued) {
    const s = await one(`SELECT name, stock, reorder_level FROM store_items WHERE code=$1`, [l.item_code]);
    if (s.stock <= s.reorder_level && s.stock + l.issued > s.reorder_level) {
      await emitEvent({ type: 'stores.low', module: 'Stores', summary: `${s.name} is below its reorder level (${s.stock} left)`, entity: 'store_item', payload: { code: l.item_code, stock: s.stock } });
    }
  }
  return { issued, value };
}

export async function createPo({ vendorId, lines, by }) {
  const v = await one(`SELECT * FROM vendors WHERE id=$1`, [vendorId]);
  if (!v) throw Object.assign(new Error('Choose a vendor'), { status: 400 });
  const items = await many(`SELECT code, name, price FROM store_items WHERE code = ANY($1)`, [lines.map((l) => l.code)]);
  const clean = lines.map((l) => ({ ...l, item: items.find((i) => i.code === l.code) })).filter((l) => l.item && l.qty > 0 && l.rate > 0);
  if (!clean.length) throw Object.assign(new Error('Add at least one item with a quantity and rate'), { status: 400 });
  const total = clean.reduce((s, l) => s + l.qty * l.rate, 0);
  const n = (await one(`SELECT count(*)::int + 1 AS n FROM purchase_orders`)).n;
  const po = await one(`INSERT INTO purchase_orders (po_no, vendor_id, status, total, created_by, expected_on) VALUES ($1,$2,'sent',$3,$4, (now() AT TIME ZONE 'Asia/Kolkata')::date + $5::int) RETURNING *`,
    [`PO/${istDateStr().slice(2, 4)}/${String(n).padStart(5, '0')}`, vendorId, total, by, v.lead_days]);
  for (const l of clean) await one(`INSERT INTO po_lines (po_id, item_code, qty, rate) VALUES ($1,$2,$3,$4) RETURNING po_id`, [po.id, l.code, l.qty, l.rate]);
  const dearer = clean.filter((l) => l.rate > l.item.price * 1.1).map((l) => ({ name: l.item.name, rate: l.rate, last: l.item.price }));
  await emitEvent({ type: 'stores.po', module: 'Stores', summary: `Purchase order ${po.po_no} sent to ${v.name} — ₹${total.toLocaleString('en-IN')}`, entity: 'purchase_order', entityId: po.id,
    payload: { poId: po.id, vendorId, total, dearer } });
  return po;
}

export async function receivePo(poId, vendorInvoice, by, userId) {
  const client = await pool.connect();
  let po; let grn;
  try {
    await client.query('BEGIN');
    po = (await client.query(`SELECT po.*, v.name AS vendor, v.payment_days FROM purchase_orders po JOIN vendors v ON v.id=po.vendor_id WHERE po.id=$1 FOR UPDATE OF po`, [poId])).rows[0];
    if (!po) throw Object.assign(new Error('Purchase order not found'), { status: 404 });
    if (po.status !== 'sent') throw Object.assign(new Error('This order has already been received or cancelled'), { status: 409 });
    const lines = (await client.query(`SELECT * FROM po_lines WHERE po_id=$1`, [poId])).rows;
    const n = (await client.query(`SELECT count(*)::int + 1 AS n FROM grns`)).rows[0].n;
    const grnNo = `GRN/${istDateStr().slice(2, 4)}/${String(n).padStart(5, '0')}`;
    for (const l of lines) {
      await move(client, l.item_code, l.qty, 'received', grnNo, userId);
      await client.query(`UPDATE store_items SET price=$2 WHERE code=$1`, [l.item_code, l.rate]);
    }
    grn = (await client.query(`INSERT INTO grns (grn_no, po_id, vendor_id, vendor_invoice, amount, received_by, due_on)
      VALUES ($1,$2,$3,$4,$5,$6,(now() AT TIME ZONE 'Asia/Kolkata')::date + $7::int) RETURNING *`, [grnNo, poId, po.vendor_id, vendorInvoice, po.total, by, po.payment_days])).rows[0];
    await client.query(`UPDATE purchase_orders SET status='received' WHERE id=$1`, [poId]);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  await emitEvent({ type: 'stores.grn', module: 'Stores', summary: `Goods received from ${po.vendor} against ${po.po_no} — ₹${po.total.toLocaleString('en-IN')} (invoice ${vendorInvoice})`,
    entity: 'grn', entityId: grn.id, payload: { grnId: grn.id, vendorId: po.vendor_id, amount: po.total, invoice: vendorInvoice } });
  return grn;
}

// ---------- routes ----------
const router = Router();
router.use(requireModule('stores'));
const fail = (res, code, error) => { res.status(code).json({ error }); return null; };
const send = (res, e) => { if (e.status) return fail(res, e.status, e.message); throw e; };

router.get('/indents', wrap(async (req, res) => {
  const rows = await many(
    `SELECT i.id, i.status, i.requested_by, i.note, i.created_at, i.issued_at, i.issued_by, COALESCE(w.name, d.name) AS place,
            json_agg(json_build_object('code', l.item_code, 'name', s.name, 'unit', s.unit, 'qty', l.qty, 'issued', l.issued_qty, 'stock', s.stock) ORDER BY s.name) AS lines
       FROM indents i LEFT JOIN wards w ON w.id=i.ward_id LEFT JOIN departments d ON d.id=i.department_id
       JOIN indent_lines l ON l.indent_id=i.id JOIN store_items s ON s.code=l.item_code
      WHERE i.status='requested' OR i.created_at > now() - interval '24 hours'
      GROUP BY i.id, w.name, d.name ORDER BY (i.status='requested') DESC, i.created_at LIMIT 120`);
  res.json(rows);
}));

router.post('/indents/:id/issue', wrap(async (req, res) => {
  try {
    const r = await issueIndent(Number(req.params.id), req.user.name, req.user.uid, req);
    res.json({ ok: true, short: r.issued.filter((l) => l.issued < l.qty).map((l) => l.name) });
  } catch (e) { send(res, e); }
}));

router.get('/stock', wrap(async (req, res) => res.json(await coverage())));

router.get('/purchase-orders', wrap(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const status = ['sent', 'received'].includes(req.query.status) ? req.query.status : null;
  const [orders, vendors, count] = await Promise.all([
    many(`SELECT po.id, po.po_no, po.status, po.total, po.created_at, po.created_by, po.expected_on::text, v.name AS vendor, g.grn_no, g.vendor_invoice, g.received_at,
                 json_agg(json_build_object('name', s.name, 'unit', s.unit, 'qty', l.qty, 'rate', l.rate) ORDER BY s.name) AS lines
            FROM purchase_orders po JOIN vendors v ON v.id=po.vendor_id JOIN po_lines l ON l.po_id=po.id JOIN store_items s ON s.code=l.item_code
            LEFT JOIN grns g ON g.po_id=po.id
           ${status ? `WHERE po.status='${status}'` : ''}
           GROUP BY po.id, v.name, g.grn_no, g.vendor_invoice, g.received_at ORDER BY (po.status='sent') DESC, po.created_at DESC LIMIT 15 OFFSET ${(page - 1) * 15}`),
    many(`SELECT id, name, category, lead_days, payment_days FROM vendors ORDER BY name`),
    one(`SELECT count(*)::int AS n FROM purchase_orders ${status ? `WHERE status='${status}'` : ''}`),
  ]);
  res.json({ orders, vendors, total: count.n, page, size: 15 });
}));

router.post('/purchase-orders', wrap(async (req, res) => {
  const lines = (Array.isArray(req.body?.lines) ? req.body.lines : []).slice(0, 30)
    .map((l) => ({ code: String(l.code), qty: Math.round(Number(l.qty)), rate: Math.round(Number(l.rate)) }))
    .filter((l) => l.qty > 0 && l.qty <= 100000 && l.rate > 0 && l.rate <= 1000000);
  try {
    const po = await createPo({ vendorId: Number(req.body?.vendorId), lines, by: req.user.name });
    await audit(req, 'stores.po', 'purchase_order', po.id, { total: po.total, lines: lines.length, outcome: 'saved' });
    res.status(201).json({ id: po.id, poNo: po.po_no });
  } catch (e) { send(res, e); }
}));

router.post('/purchase-orders/:id/receive', wrap(async (req, res) => {
  const invoice = String(req.body?.invoice || '').trim().slice(0, 40);
  if (invoice.length < 3) return fail(res, 400, 'Enter the vendor invoice number');
  try {
    const g = await receivePo(Number(req.params.id), invoice, req.user.name, req.user.uid);
    await audit(req, 'stores.grn', 'grn', g.id, { invoice, amount: g.amount, outcome: 'saved' });
    res.json({ ok: true, grnNo: g.grn_no });
  } catch (e) { send(res, e); }
}));

export default router;
