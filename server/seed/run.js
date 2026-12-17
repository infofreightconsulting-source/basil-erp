// Seeds the synthetic hospital. Used on first start (empty database) and by "Reset demo".
import { pool, migrate, one } from '../db.js';
import { generate } from './generate.js';

const TABLES = [
  'journal_lines', 'journals', 'vendor_payments', 'grns', 'po_lines', 'purchase_orders', 'indent_lines', 'indents', 'store_movements',
  'consult_requests', 'imaging_orders', 'salary_changes', 'hospital_costs', 'leave_requests', 'attendance', 'hr_profiles',
  'demo_stories', 'patient_inbox', 'visit_feedback', 'account_members', 'patient_otps', 'patient_accounts',
  'stock_movements', 'medication_orders', 'payments', 'bill_items', 'clinical_notes', 'lab_orders', 'notifications', 'notification_prefs', 'notifier_state', 'notification_failures', 'alerts', 'events', 'audit_log', 'door_events', 'access_zones', 'dept_daily', 'daily_stats', 'bills', 'vitals', 'lab_results',
  'ot_cases', 'ot_rooms', 'er_visits', 'op_visits', 'admissions', 'beds', 'patients', 'users', 'staff', 'roles', 'wards',
  'departments', 'buildings', 'hospital', 'app_meta',
];

export async function resetAndSeed({ log = console.log } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
    await generate(client, { log });
    await client.query(`UPDATE drugs SET stock = initial_stock WHERE initial_stock IS NOT NULL`);
    await client.query(`UPDATE store_items SET stock = initial_stock WHERE initial_stock IS NOT NULL`);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export async function seedIfEmpty(opts) {
  const row = await one('SELECT 1 AS ok FROM hospital LIMIT 1');
  if (row) return false;
  await resetAndSeed(opts);
  return true;
}

if (process.argv[1] && process.argv[1].endsWith('run.js')) {
  await migrate();
  if (process.argv.includes('--force')) await resetAndSeed();
  else await seedIfEmpty();
  await pool.end();
}
