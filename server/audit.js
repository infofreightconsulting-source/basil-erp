import { q } from './db.js';

// Every sign-in, view of a patient record and change is written here. Nothing in this table is ever updated or deleted by the app.
export async function audit(req, action, entity = null, entityId = null, detail = {}) {
  const u = req?.user || {};
  const ip = req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || req?.socket?.remoteAddress || null;
  try {
    await q(
      `INSERT INTO audit_log (user_id, username, role_code, action, entity, entity_id, detail, ip) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [u.uid || null, u.username || detail.username || null, u.role || null, action, entity, entityId == null ? null : String(entityId), detail, ip],
    );
  } catch (e) {
    console.error('[audit] failed', e.message);
  }
}
