export const config = {
  port: Number(process.env.PORT || 3000),
  jwtSecret: process.env.JWT_SECRET || 'basil-local-dev-secret',
  jwtTtl: '12h',
  simulatorEnabled: process.env.SIMULATOR !== 'off',
  simulatorTickMs: Number(process.env.SIM_TICK_MS || 4000),
  isProd: process.env.NODE_ENV === 'production',
};
