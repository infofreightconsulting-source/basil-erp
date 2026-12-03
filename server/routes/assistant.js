// Ask Basil: questions in plain words, answered from this hospital's records within the asker's role.
// Runs entirely on this server; nothing is sent to an outside AI service. Every question is audited,
// and a patient looked up through the assistant counts as a record view.
import { Router } from 'express';
import { one } from '../db.js';
import { wrap } from '../auth.js';
import { audit } from '../audit.js';
import { ask, suggestionsFor } from '../assistant/answer.js';

const router = Router();
const recent = new Map(); // user id -> timestamps, to keep one person from flooding the server

router.get('/hello', wrap(async (req, res) => {
  const u = await one(`SELECT count(*) FILTER (WHERE read_at IS NULL)::int AS unread, count(*) FILTER (WHERE read_at IS NULL AND priority='critical')::int AS critical
                         FROM notifications WHERE user_id=$1 AND archived_at IS NULL`, [req.user.uid]);
  res.json({ suggestions: suggestionsFor(req.user.role), unread: u.unread, critical: u.critical });
}));

router.post('/ask', wrap(async (req, res) => {
  const q = String(req.body?.q || '').trim().slice(0, 300);
  if (q.length < 2) return res.status(400).json({ error: 'Type a question' });
  const now = Date.now();
  const list = (recent.get(req.user.uid) || []).filter((t) => now - t < 60000);
  if (list.length >= 30) return res.status(429).json({ error: 'Too many questions in a minute. Please wait a moment.' });
  recent.set(req.user.uid, [...list, now]);
  const context = { patientId: Number(req.body?.context?.patientId) || null, pick: !!req.body?.context?.pick };
  const viewed = new Set();
  req.auditView = async (patientId) => {
    if (viewed.has(patientId)) return;
    viewed.add(patientId);
    await audit(req, 'patient.view', 'patient', patientId, { via: 'Ask Basil' });
  };
  const started = Date.now();
  const r = await ask(req.user, q, context, req);
  await audit(req, 'assistant.ask', 'assistant', null, { question: q, intent: r.intent, ms: Date.now() - started });
  res.json(r);
}));

export default router;
