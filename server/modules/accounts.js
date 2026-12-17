// Accounts: a double-entry ledger that fills itself. Every bill, payment, goods receipt, vendor payment and
// stores issue is posted once, automatically, from the hospital's own records; the accountant reviews,
// pays vendors and reads the books. Nothing is typed twice.
import { Router } from 'express';
import { one, many, q, pool } from '../db.js';
import { requireModule, wrap } from '../auth.js';
import { audit } from '../audit.js';
import { emitEvent } from '../events.js';
import { istDateStr } from '../lib/time.js';

export const INCOME = { op: '4000', ip: '4010', lab: '4020', radiology: '4030', pharmacy: '4040', er: '4050', procedure: '4050' };
const RECEIVABLE = (payer) => (payer === 'cash' ? '1100' : '1110');

async function meta(key, fallback = '0') { return (await one(`SELECT value FROM app_meta WHERE key=$1`, [key]))?.value ?? fallback; }
async function setMeta(key, value) { await q(`INSERT INTO app_meta (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [key, String(value)]); }

// One balanced journal. Lines with nothing on them are dropped; a journal that does not balance is refused.
export async function post({ at = null, kind, reference, narration, sourceId = null, lines, by = 'auto' }, client = null) {
  const ls = lines.filter((l) => (l.debit || 0) > 0 || (l.credit || 0) > 0);
  const dr = ls.reduce((s, l) => s + (l.debit || 0), 0);
  const cr = ls.reduce((s, l) => s + (l.credit || 0), 0);
  if (!ls.length || dr !== cr) throw new Error(`Journal does not balance (${kind} ${reference}: ${dr} / ${cr})`);
  const run = client ? (t, p) => client.query(t, p) : (t, p) => pool.query(t, p);
  const j = (await run(`INSERT INTO journals (at, kind, reference, narration, source_id, posted_by) VALUES (COALESCE($1, now()),$2,$3,$4,$5,$6)
                         ON CONFLICT (source_id) WHERE source_id IS NOT NULL DO NOTHING RETURNING id`, [at, kind, reference, narration, sourceId, by])).rows[0];
  if (!j) return null;
  for (const l of ls) await run(`INSERT INTO journal_lines (journal_id, account_code, debit, credit) VALUES ($1,$2,$3,$4)`, [j.id, l.account, l.debit || 0, l.credit || 0]);
  return j.id;
}

// ---------- automatic posting ----------
let posting = false;
export async function postPending() {
  if (posting) return 0;
  posting = true;
  let n = 0;
  try {
    // Bills raised since the last run: income and a receivable; what was settled at the counter, into cash.
    const wm = Number(await meta('acc_bill_wm'));
    const bills = await many(
      `SELECT b.id, b.bill_no, b.category, b.amount, b.paid, b.payer, b.created_at, p.name,
              (SELECT COALESCE(sum(amount),0) FROM payments x WHERE x.bill_id=b.id)::int AS via_payments
         FROM bills b JOIN patients p ON p.id=b.patient_id WHERE b.id > $1 ORDER BY b.id LIMIT 400`, [wm]);
    for (const b of bills) {
      const rec = RECEIVABLE(b.payer);
      const atCounter = Math.max(0, Math.min(b.amount, b.paid - b.via_payments));
      await post({ at: b.created_at, kind: 'bill', reference: b.bill_no, narration: `${b.category.toUpperCase()} bill — ${b.name}`, sourceId: `bill:${b.id}`,
        lines: [{ account: rec, debit: b.amount }, { account: INCOME[b.category] || '4050', credit: b.amount }, { account: '1010', debit: atCounter }, { account: rec, credit: atCounter }] });
      n++;
    }
    if (bills.length) await setMeta('acc_bill_wm', bills[bills.length - 1].id);
    // Payments received against bills.
    const pwm = Number(await meta('acc_pay_wm'));
    const pays = await many(`SELECT x.id, x.amount, x.mode, x.received_at, b.bill_no, b.payer FROM payments x JOIN bills b ON b.id=x.bill_id WHERE x.id > $1 ORDER BY x.id LIMIT 400`, [pwm]);
    for (const x of pays) {
      await post({ at: x.received_at, kind: 'payment', reference: x.bill_no, narration: `Payment received (${x.mode}) against ${x.bill_no}`, sourceId: `payment:${x.id}`,
        lines: [{ account: ['insurer', 'scheme', 'corporate'].includes(x.mode) ? '1000' : '1010', debit: x.amount }, { account: RECEIVABLE(x.payer), credit: x.amount }] });
      n++;
    }
    if (pays.length) await setMeta('acc_pay_wm', pays[pays.length - 1].id);
    // Goods received: stock in, vendor payable.
    for (const g of await many(`SELECT g.*, v.name AS vendor FROM grns g JOIN vendors v ON v.id=g.vendor_id WHERE NOT EXISTS (SELECT 1 FROM journals j WHERE j.source_id='grn:' || g.id) LIMIT 200`)) {
      await post({ at: g.received_at, kind: 'grn', reference: g.grn_no, narration: `Goods received from ${g.vendor}, invoice ${g.vendor_invoice}`, sourceId: `grn:${g.id}`,
        lines: [{ account: '1200', debit: g.amount }, { account: '2000', credit: g.amount }] });
      n++;
    }
    // Vendor payments.
    for (const v of await many(`SELECT x.*, v.name AS vendor, g.grn_no FROM vendor_payments x JOIN vendors v ON v.id=x.vendor_id LEFT JOIN grns g ON g.id=x.grn_id
                                 WHERE NOT EXISTS (SELECT 1 FROM journals j WHERE j.source_id='vpay:' || x.id) LIMIT 200`)) {
      await post({ at: v.paid_at, kind: 'vendor_payment', reference: v.reference, narration: `Paid ${v.vendor}${v.grn_no ? ` for ${v.grn_no}` : ''} (${v.mode.toUpperCase()})`, sourceId: `vpay:${v.id}`,
        lines: [{ account: '2000', debit: v.amount }, { account: '1000', credit: v.amount }] });
      n++;
    }
    // Performance bonuses approved in the pay review, paid by bank transfer.
    for (const b of await many(`SELECT c.id, c.amount, c.approved_at, c.cycle, s.name FROM salary_changes c JOIN staff s ON s.id=c.staff_id
                                 WHERE c.kind='bonus' AND NOT EXISTS (SELECT 1 FROM journals j WHERE j.source_id='bonus:' || c.id) LIMIT 500`)) {
      await post({ at: b.approved_at, kind: 'salary', reference: b.cycle, narration: `Performance bonus — ${b.name}`, sourceId: `bonus:${b.id}`,
        lines: [{ account: '5000', debit: b.amount }, { account: '1000', credit: b.amount }] });
      n++;
    }
    // Stores issued to wards are consumed.
    for (const i of await many(`SELECT i.id, i.issued_at, COALESCE(w.name, d.name) AS place, COALESCE(sum(l.issued_qty * s.price),0)::int AS value
                                  FROM indents i LEFT JOIN wards w ON w.id=i.ward_id LEFT JOIN departments d ON d.id=i.department_id
                                  JOIN indent_lines l ON l.indent_id=i.id JOIN store_items s ON s.code=l.item_code
                                 WHERE i.status='issued' AND NOT EXISTS (SELECT 1 FROM journals j WHERE j.source_id='issue:' || i.id)
                                 GROUP BY i.id, w.name, d.name LIMIT 200`)) {
      if (i.value > 0) {
        await post({ at: i.issued_at, kind: 'issue', reference: `Indent ${i.id}`, narration: `Supplies issued to ${i.place}`, sourceId: `issue:${i.id}`,
          lines: [{ account: '5010', debit: i.value }, { account: '1200', credit: i.value }] });
        n++;
      }
    }
  } finally {
    posting = false;
  }
  return n;
}

// ---------- reports ----------
const BAL = `SELECT a.code, a.name, a.type, COALESCE(sum(l.debit),0)::bigint AS dr, COALESCE(sum(l.credit),0)::bigint AS cr
               FROM accounts a LEFT JOIN journal_lines l ON l.account_code=a.code LEFT JOIN journals j ON j.id=l.journal_id`;
const signed = (r) => (['asset', 'expense'].includes(r.type) ? Number(r.dr) - Number(r.cr) : Number(r.cr) - Number(r.dr));

const router = Router();
router.use(requireModule('accounts'));
const fail = (res, code, error) => { res.status(code).json({ error }); return null; };

router.get('/overview', wrap(async (req, res) => {
  await postPending();
  const month = `date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`;
  const [balances, mtd, payables, ageing, salaryBill] = await Promise.all([
    many(`${BAL} GROUP BY a.code ORDER BY a.sort`),
    many(`SELECT a.code, a.name, a.type, COALESCE(sum(l.debit),0)::bigint AS dr, COALESCE(sum(l.credit),0)::bigint AS cr
            FROM accounts a JOIN journal_lines l ON l.account_code=a.code JOIN journals j ON j.id=l.journal_id
           WHERE a.type IN ('income','expense') AND j.at >= ${month} AND j.kind <> 'opening' GROUP BY a.code ORDER BY a.sort`),
    one(`SELECT COALESCE(sum(amount - paid),0)::bigint AS total,
                COALESCE(sum(amount - paid) FILTER (WHERE due_on < (now() AT TIME ZONE 'Asia/Kolkata')::date),0)::bigint AS overdue,
                COALESCE(sum(amount - paid) FILTER (WHERE due_on BETWEEN (now() AT TIME ZONE 'Asia/Kolkata')::date AND (now() AT TIME ZONE 'Asia/Kolkata')::date + 7),0)::bigint AS due7
           FROM grns WHERE paid < amount`),
    many(`SELECT CASE WHEN age < 30 THEN 'Under 30 days' WHEN age < 60 THEN '30–60 days' WHEN age < 90 THEN '60–90 days' ELSE 'Over 90 days' END AS bucket,
                 sum(due)::bigint AS value, min(age) AS sort
            FROM (SELECT amount - paid AS due, (now()::date - created_at::date) AS age FROM bills WHERE payer <> 'cash' AND paid < amount) x
           GROUP BY 1 ORDER BY min(age)`),
    one(`SELECT COALESCE(sum(monthly_pay),0)::bigint AS v FROM hr_profiles p JOIN staff s ON s.id=p.staff_id AND s.active`),
  ]);
  const b = Object.fromEntries(balances.map((r) => [r.code, signed(r)]));
  const income = mtd.filter((r) => r.type === 'income').map((r) => { const l = r.name.replace('Income — ', ''); return { label: l[0].toUpperCase() + l.slice(1), value: signed(r) }; });
  const expense = mtd.filter((r) => r.type === 'expense').map((r) => ({ label: r.name, value: signed(r) }));
  res.json({
    balances: { bank: b['1000'], cash: b['1010'], patients: b['1100'], insurers: b['1110'], stores: b['1200'], pharmacy: b['1210'], payables: b['2000'] },
    income, expense,
    incomeTotal: income.reduce((s, r) => s + r.value, 0), expenseTotal: expense.reduce((s, r) => s + r.value, 0),
    payables, ageing: ageing.map((r) => ({ label: r.bucket, value: Number(r.value) })), salaryBill: Number(salaryBill.v),
    monthLabel: new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', month: 'long', year: 'numeric' }),
  });
}));

router.get('/ledger', wrap(async (req, res) => {
  await postPending();
  const account = String(req.query.account || '');
  const page = Math.max(1, Number(req.query.page) || 1);
  const params = [];
  let where = '';
  if (account) { params.push(account); where = `WHERE EXISTS (SELECT 1 FROM journal_lines x WHERE x.journal_id=j.id AND x.account_code=$1)`; }
  const rows = await many(
    `SELECT j.id, j.at, j.kind, j.reference, j.narration, j.posted_by,
            json_agg(json_build_object('account', l.account_code, 'name', a.name, 'debit', l.debit, 'credit', l.credit) ORDER BY l.debit DESC) AS lines
       FROM journals j JOIN journal_lines l ON l.journal_id=j.id JOIN accounts a ON a.code=l.account_code
       ${where} GROUP BY j.id ORDER BY j.at DESC, j.id DESC LIMIT 25 OFFSET ${(page - 1) * 25}`, params);
  const total = (await one(`SELECT count(*)::int AS n FROM journals j ${where}`, params)).n;
  res.json({ rows, total, page, size: 25, accounts: await many(`SELECT code, name FROM accounts ORDER BY sort`) });
}));

router.get('/trial-balance', wrap(async (req, res) => {
  await postPending();
  const rows = (await many(`${BAL} GROUP BY a.code ORDER BY a.sort`)).map((r) => {
    const net = Number(r.dr) - Number(r.cr);
    return { code: r.code, name: r.name, type: r.type, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
  });
  res.json({ rows, debit: rows.reduce((s, r) => s + r.debit, 0), credit: rows.reduce((s, r) => s + r.credit, 0) });
}));

router.get('/payables', wrap(async (req, res) => {
  res.json(await many(
    `SELECT g.id, g.grn_no, g.vendor_invoice, g.amount, g.paid, g.received_at, g.due_on::text AS due_on, v.name AS vendor, po.po_no,
            ((now() AT TIME ZONE 'Asia/Kolkata')::date - g.due_on)::int AS overdue_days,
            EXISTS (SELECT 1 FROM grns d WHERE d.id <> g.id AND d.vendor_id=g.vendor_id AND (d.vendor_invoice=g.vendor_invoice OR (d.amount=g.amount AND abs(extract(epoch FROM d.received_at - g.received_at)) < 7*86400))) AS possible_duplicate
       FROM grns g JOIN vendors v ON v.id=g.vendor_id JOIN purchase_orders po ON po.id=g.po_id
      WHERE g.paid < g.amount ORDER BY g.due_on LIMIT 100`));
}));

router.post('/payables/:id/pay', wrap(async (req, res) => {
  const mode = ['neft', 'rtgs', 'cheque'].includes(req.body?.mode) ? req.body.mode : null;
  const reference = String(req.body?.reference || '').trim().slice(0, 40);
  if (!mode) return fail(res, 400, 'Choose how it was paid');
  if (reference.length < 4) return fail(res, 400, 'Enter the UTR or cheque number');
  const g = await one(`UPDATE grns SET paid = amount WHERE id=$1 AND paid < amount RETURNING id, grn_no, vendor_id, amount, paid`, [Number(req.params.id)]);
  if (!g) return fail(res, 409, 'This bill is already paid');
  const x = await one(`INSERT INTO vendor_payments (vendor_id, grn_id, amount, mode, reference, paid_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [g.vendor_id, g.id, g.amount, mode, reference, req.user.name]);
  const v = await one(`SELECT name FROM vendors WHERE id=$1`, [g.vendor_id]);
  await audit(req, 'accounts.vendor_payment', 'grn', g.id, { amount: g.amount, mode, outcome: 'saved' });
  await emitEvent({ type: 'accounts.vendor_paid', module: 'Accounts', summary: `₹${g.amount.toLocaleString('en-IN')} paid to ${v.name} for ${g.grn_no} (${mode.toUpperCase()})`, entity: 'grn', entityId: g.id, payload: { paymentId: x.id, amount: g.amount } });
  await postPending();
  res.json({ ok: true });
}));

export { istDateStr };
export default router;
