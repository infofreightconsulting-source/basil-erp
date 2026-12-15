export const config = {
  port: Number(process.env.PORT || 3000),
  jwtSecret: process.env.JWT_SECRET || 'basil-local-dev-secret',
  jwtTtl: '12h',
  // Patient app sessions are signed with a separate key, so a patient token can never open a staff API.
  get patientSecret() { return `${this.jwtSecret}:patient-app`; },
  // Synthetic data (generator, live simulator, demo reset) exists only in the demo environment. DEMO_MODE=off shuts all of it out.
  demo: process.env.DEMO_MODE !== 'off',
  simulatorEnabled: process.env.DEMO_MODE !== 'off' && process.env.SIMULATOR !== 'off',
  simulatorTickMs: Number(process.env.SIM_TICK_MS || 4000),
  isProd: process.env.NODE_ENV === 'production',
};
