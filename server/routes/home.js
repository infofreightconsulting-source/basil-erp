import { Router } from 'express';
import { one, many } from '../db.js';
import { requireModule, wrap } from '../auth.js';
import { visibility } from './alerts.js';
import { liveToday } from './command.js';
import { istParts } from '../lib/time.js';
import { homeFor } from '../home/views.js';

const router = Router();

// Home: a different first screen for each role (server/home/views.js). `needs` and `facts` remain for the guided tour.
router.get('/', requireModule('home'), wrap(async (req, res) => {
  const params = [];
  const vis = visibility(req.user, params);
  const [needs, live, hospital, firstPatient] = await Promise.all([
    // The three most important items. Ones already acknowledged in the last 12 hours stay visible (they are not resolved).
    many(`SELECT a.id, a.rule, a.severity, a.category, a.title, a.explanation, a.why, a.action, a.patient_id, a.status,
                 a.created_at, a.ack_at, a.ack_by, p.name AS patient_name
            FROM alerts a LEFT JOIN patients p ON p.id=a.patient_id
           WHERE ${vis} AND (a.status='open' OR (a.status='acknowledged' AND a.ack_at > now() - interval '12 hours'))
           ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, a.created_at DESC LIMIT 3`, params),
    liveToday(),
    one('SELECT name FROM hospital'),
    one(`SELECT a.patient_id FROM alerts a WHERE a.status='open' AND a.category='clinical' AND a.patient_id IS NOT NULL
          ORDER BY CASE a.severity WHEN 'critical' THEN 0 ELSE 1 END, a.created_at DESC LIMIT 1`),
  ]);
  const vParams = [];
  const openCount = await one(`SELECT count(*)::int AS n FROM alerts a WHERE a.status='open' AND ${visibility(req.user, vParams)}`, vParams);
  const h = istParts().h;
  const view = await homeFor(req.user);
  res.json({
    greeting: h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening',
    hospital: hospital.name,
    title: view.title,
    blocks: view.blocks,
    layout: view.layout,
    asOf: new Date().toISOString(),
    needs,
    openCount: openCount.n,
    tourPatientId: firstPatient?.patient_id || null,
    facts: [
      { label: 'Patients in the hospital', value: live.inpatients },
      { label: 'Beds free right now', value: live.beds_vacant },
      { label: 'Outpatients seen today', value: live.op_today },
      { label: 'Billed today', value: live.billed_today, money: true },
    ],
  });
}));

export default router;
