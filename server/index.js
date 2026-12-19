import express from 'express';
import compression from 'compression';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { istDateStr } from './lib/time.js';
import { migrate, one } from './db.js';
import { login, requireAuth, wrap } from './auth.js';
import { initRealtime, broadcast } from './realtime.js';
import { seedIfEmpty, resetAndSeed } from './seed/run.js';
import { startMonitor, startupScan, eventsToday } from './ai/monitor.js';
import { startSimulator, stopSimulator } from './simulator.js';
import { startDayRollover } from './stats.js';
import { ensureDemoUsers, ensureDemoPatient } from './seed/demoUsers.js';
import commandRoutes from './routes/command.js';
import briefingRoutes from './routes/briefing.js';
import alertRoutes from './routes/alerts.js';
import patientRoutes from './routes/patients.js';
import homeRoutes from './routes/home.js';
import notificationRoutes from './routes/notifications.js';
import deskRoutes from './routes/desk.js';
import careRoutes from './routes/care.js';
import pharmacyRoutes from './routes/pharmacy.js';
import printRoutes from './routes/print.js';
import assistantRoutes from './routes/assistant.js';
import patientAppRoutes from './routes/patientApp.js';
import { clinic as clinicRoutes, appointments as appointmentRoutes, display as displayRoutes, journey as journeyRoutes } from './routes/clinic.js';
import { startPatientFlow, startPatientScheduler } from './patient/flow.js';
import { startStoryPlayer } from './patient/story.js';
import radiologyRoutes from './modules/radiology.js';
import storesRoutes from './modules/stores.js';
import hrRoutes from './modules/hr.js';
import accountsRoutes from './modules/accounts.js';
import doctorsRoutes from './modules/doctors.js';
import financeRoutes from './modules/finance.js';
import opsRoutes from './modules/ops.js';
import { housekeeping as hkRoutes, lab as labRoutes, theatre as otRoutes, guard as guardRoutes } from './modules/frontline.js';
import { ensureModuleData } from './modules/seed.js';
import { startModules, pauseModules, resumeModules } from './modules/live.js';
import { startAnalyser } from './lab/analyser.js';
import { startNotifier, pauseNotifier, resumeNotifier } from './notify/worker.js';
import { emitEvent } from './events.js';
import { dateTime as istDateTime } from './lib/time.js';
import { access, auditRouter, users, adminRouter } from './routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(compression());
app.use(express.json({ limit: '1mb' }));

let ready = false;
let resetting = false;

app.get('/api/health', async (req, res) => {
  try {
    await one('SELECT 1');
    res.json({ ok: true, ready, resetting });
  } catch {
    res.status(503).json({ ok: false });
  }
});
app.use('/api', (req, res, next) => (ready && !resetting) || req.path === '/meta' ? next() : res.status(503).json({ error: resetting ? 'The demo is being reset. Back in a few seconds.' : 'Starting up…' }));

app.post('/api/auth/login', wrap(login));
// Public: whether this is the demo environment (demo sign-in cards are shown only there).
app.get('/api/meta', (req, res) => res.json({ demo: config.demo }));
// The patient app and the waiting-hall display have their own access rules (OTP sessions; token numbers only).
app.use('/api/p', patientAppRoutes);
app.use('/api/display', displayRoutes);
app.use('/api', requireAuth);
app.get('/api/me', wrap(async (req, res) => {
  const u = await one(`SELECT u.username, u.display_name AS name, u.title, u.role_code AS role, r.modules, r.name AS role_name
                         FROM users u JOIN roles r ON r.code=u.role_code WHERE u.id=$1`, [req.user.uid]);
  const hospital = await one('SELECT name, city, tagline, beds_total FROM hospital');
  res.json({ user: { ...u, staffId: req.user.staffId }, hospital, aiEventsToday: await eventsToday() });
}));
app.use('/api/home', homeRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/desk', deskRoutes);
app.use('/api/care', careRoutes);
app.use('/api/pharmacy', pharmacyRoutes);
app.use('/api/print', printRoutes);
app.use('/api/assistant', assistantRoutes);
app.use('/api/clinic', clinicRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/journey', journeyRoutes);
app.use('/api/radiology', radiologyRoutes);
app.use('/api/stores', storesRoutes);
app.use('/api/hr', hrRoutes);
app.use('/api/accounts', accountsRoutes);
app.use('/api/doctors', doctorsRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/ops', opsRoutes);
app.use('/api/housekeeping', hkRoutes);
app.use('/api/lab', labRoutes);
app.use('/api/theatre', otRoutes);
app.use('/api/guard', guardRoutes);
app.use('/api/command', commandRoutes);
app.use('/api/briefing', briefingRoutes);
app.use('/api/alerts', alertRoutes);
app.use('/api/patients', patientRoutes);
app.use('/api/access', access);
app.use('/api/audit', auditRouter);
app.use('/api/users', users);
app.use('/api/admin', adminRouter({
  onReset: async (by) => {
    if (!config.demo) throw Object.assign(new Error('Demo reset is switched off outside the demo environment'), { status: 403 });
    resetting = true;
    pauseModules();
    stopSimulator();
    pauseNotifier();
    broadcast('system', { resetting: true });
    try {
      await resetAndSeed();
      await ensureDemoUsers();
      await ensureDemoPatient(); await ensureModuleData();
      await emitEvent({ type: 'system.reset', module: 'System', summary: `${by?.name || 'An administrator'} reset the demo hospital at ${istDateTime()}. Every record was rebuilt from the synthetic data generator.` });
      await startupScan();
    } finally {
      resumeNotifier();
      resumeModules();
      resetting = false;
      if (config.simulatorEnabled) startSimulator(config.simulatorTickMs);
      broadcast('system', { resetting: false });
    }
  },
}));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Client (built by Vite)
const dist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, req, res, _next) => {
  console.error('[api]', req.method, req.path, err);
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  res.status(500).json({ error: 'Something went wrong. It has been logged.' });
});

const server = http.createServer(app);
initRealtime(server);
server.listen(config.port, () => console.log(`[basil] listening on :${config.port}`));

(async () => {
  await migrate();
  const seeded = config.demo ? await seedIfEmpty() : false;
  if (config.demo) { await ensureDemoUsers(); await ensureDemoPatient(); await ensureModuleData(); }
  if (seeded) console.log('[basil] synthetic hospital created');
  else if (config.demo && process.env.AUTO_REFRESH_STALE !== 'off') {
    // The demo is built around "today". If the server slept past midnight (free hosting), rebuild it for the new day.
    const meta = await one(`SELECT value FROM app_meta WHERE key='seeded_at'`);
    if (!meta || istDateStr(new Date(meta.value)) !== istDateStr()) {
      console.log('[basil] demo data is from an earlier day — rebuilding for today');
      await resetAndSeed();
      await ensureDemoUsers();
      await ensureDemoPatient(); await ensureModuleData();
      await emitEvent({ type: 'system.refreshed', module: 'System', summary: `The demo hospital was rebuilt for ${istDateTime()} because the server had been asleep since an earlier day.` });
    }
  }
  startMonitor();
  await startupScan();
  startNotifier();
  startPatientFlow();
  startPatientScheduler();
  startStoryPlayer();
  startModules();
  startDayRollover();
  if (config.demo) startAnalyser();
  ready = true;
  if (config.simulatorEnabled) startSimulator(config.simulatorTickMs);
  console.log('[basil] ready');
})().catch((e) => {
  console.error('[basil] failed to start', e);
  process.exit(1);
});
