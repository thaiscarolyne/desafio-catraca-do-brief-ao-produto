export interface AppConfig {
  port: number;
  host: string;
  databaseUrl: string;
  sessionSecret: string;
  partnerApiKey: string;
  timezone: string;
  gateway: {
    mode: string;
    fastMinMs: number;
    fastMaxMs: number;
    slowMinMs: number;
    slowMaxMs: number;
    workerPollMs: number;
  };
  sessionCookieName: string;
  sessionTtlDays: number;
}

function readIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function loadConfig(): AppConfig {
  return {
    port: readIntEnv('PORT', 3000),
    host: process.env.HOST ?? '0.0.0.0',
    databaseUrl:
      process.env.DATABASE_URL ??
      'postgresql://catraca:catraca@localhost:5432/catraca',
    sessionSecret:
      process.env.SESSION_SECRET ?? 'catraca-dev-session-secret-change-in-prod',
    partnerApiKey:
      process.env.PARTNER_API_KEY ?? 'catraca-partner-dev-key-2026',
    timezone: process.env.APP_TIMEZONE ?? 'America/Sao_Paulo',
    gateway: {
      mode: process.env.GATEWAY_MODE ?? 'simulated',
      fastMinMs: readIntEnv('GATEWAY_FAST_MIN_MS', 2000),
      fastMaxMs: readIntEnv('GATEWAY_FAST_MAX_MS', 5000),
      slowMinMs: readIntEnv('GATEWAY_SLOW_MIN_MS', 30000),
      slowMaxMs: readIntEnv('GATEWAY_SLOW_MAX_MS', 40000),
      workerPollMs: readIntEnv('GATEWAY_WORKER_POLL_MS', 250)
    },
    sessionCookieName: 'catraca_session',
    sessionTtlDays: 7
  };
}
