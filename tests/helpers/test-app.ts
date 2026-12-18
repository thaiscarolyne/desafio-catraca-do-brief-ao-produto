import { loadConfig } from '../../src/config.js';
import { buildApp } from '../../src/app.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createPool } from '../../src/db/pool.js';
import { runSeed } from '../../src/db/seed.js';

export async function createTestServer() {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  await runMigrations(pool);
  await resetDatabase(pool);
  await runSeed(pool);

  const { app, ctx } = await buildApp({ pool, config, logger: false });
  await app.ready();

  return {
    app,
    ctx,
    pool,
    config,
    async close() {
      await app.close();
      await pool.end();
    }
  };
}

export async function resetDatabase(pool: import('pg').Pool): Promise<void> {
  const tables = ['payment_jobs', 'tickets', 'events', 'sessions', 'users'];
  const existing = await pool.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = ANY($1::text[])`,
    [tables]
  );
  const toTruncate = tables.filter((t) =>
    existing.rows.some((r) => r.tablename === t)
  );
  if (toTruncate.length > 0) {
    await pool.query(`TRUNCATE TABLE ${toTruncate.join(', ')} RESTART IDENTITY CASCADE`);
  }
}

export function extractCookie(setCookieHeader: string | string[] | undefined): string {
  if (!setCookieHeader) return '';
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  const first = list.find((c) => c.startsWith('catraca_session='));
  return first ? first.split(';')[0]! : '';
}

export async function loginAs(
  app: import('fastify').FastifyInstance,
  email: string,
  password: string
): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/login',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ email, password }).toString()
  });
  if (res.statusCode !== 302) {
    throw new Error(`Login failed for ${email}: status ${res.statusCode}`);
  }
  return extractCookie(res.headers['set-cookie']);
}
