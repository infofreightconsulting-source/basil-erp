import { one } from './db.js';
import { broadcast } from './realtime.js';

const listeners = [];
export const onEvent = (fn) => listeners.push(fn);

// The event stream: every action is recorded once here, pushed to live screens, then handed to the AI monitor.
export async function emitEvent({ type, module, summary, entity = null, entityId = null, patientId = null, buildingId = null, payload = {}, at = null }) {
  const ev = await one(
    `INSERT INTO events (type, module, summary, entity, entity_id, patient_id, building_id, payload, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8, COALESCE($9, now())) RETURNING *`,
    [type, module, summary, entity, entityId, patientId, buildingId, payload, at],
  );
  broadcast('event', { id: ev.id, type, module, summary, building_id: buildingId, created_at: ev.created_at });
  for (const fn of listeners) {
    try {
      await fn(ev);
    } catch (e) {
      console.error(`[events] listener failed on ${type}:`, e.message);
    }
  }
  return ev;
}
