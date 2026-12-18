import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSeed } from '../../src/db/seed.js';
import { createTestServer, extractCookie, loginAs } from '../helpers/test-app.js';

describe('F01 auth & foundation integration', () => {
  let server: Awaited<ReturnType<typeof createTestServer>>;

  beforeAll(async () => {
    server = await createTestServer();
  });

  afterAll(async () => {
    await server.close();
  });

  it('C-F01-01: /health responds 200 ok', async () => {
    const res = await server.app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });

  it('C-F01-02: seed is idempotent with 2 organizers and 1 participant', async () => {
    await runSeed(server.pool);
    await runSeed(server.pool);
    const res = await server.pool.query<{ role: string; count: string }>(
      `SELECT role, COUNT(*)::text AS count FROM users GROUP BY role ORDER BY role`
    );
    expect(res.rows).toEqual([
      { role: 'organizer', count: '2' },
      { role: 'participant', count: '1' }
    ]);
  });

  it('C-F01-03: participant can register, login, and logout', async () => {
    const reg = await server.app.inject({
      method: 'POST',
      url: '/register',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({
        name: 'Maria Teste',
        email: 'maria@example.com',
        password: 'password123'
      }).toString()
    });
    expect(reg.statusCode).toBe(302);
    const regCookie = extractCookie(reg.headers['set-cookie']);
    expect(regCookie).toContain('catraca_session=');
    expect(String(reg.headers['set-cookie'])).toMatch(/HttpOnly/i);

    const dbUser = await server.pool.query<{ role: string }>(
      `SELECT role FROM users WHERE email = 'maria@example.com'`
    );
    expect(dbUser.rows[0]?.role).toBe('participant');

    const logout = await server.app.inject({
      method: 'POST',
      url: '/logout',
      headers: { cookie: regCookie }
    });
    expect(logout.statusCode).toBe(302);

    const token = regCookie.replace('catraca_session=', '');
    const sessionCheck = await server.pool.query(
      `SELECT 1 FROM sessions WHERE token = $1`,
      [token]
    );
    expect(sessionCheck.rowCount).toBe(0);
  });

  it('C-F01-04 & C-F01-05: protects organizer routes and allows seeded organizers', async () => {
    const visitor = await server.app.inject({
      method: 'GET',
      url: '/organizer/events'
    });
    expect(visitor.statusCode).toBe(302);
    expect(visitor.headers.location).toBe('/login');

    const partCookie = await loginAs(
      server.app,
      'participante@catraca.local',
      'CatracaPart!2026'
    );
    const participant = await server.app.inject({
      method: 'GET',
      url: '/organizer/events',
      headers: { cookie: partCookie }
    });
    expect(participant.statusCode).toBe(403);

    const orgACookie = await loginAs(
      server.app,
      'org-a@catraca.local',
      'CatracaOrgA!2026'
    );
    const orgA = await server.app.inject({
      method: 'GET',
      url: '/organizer/events',
      headers: { cookie: orgACookie }
    });
    expect(orgA.statusCode).toBe(200);

    const orgBCookie = await loginAs(
      server.app,
      'org-b@catraca.local',
      'CatracaOrgB!2026'
    );
    const orgB = await server.app.inject({
      method: 'GET',
      url: '/organizer/events',
      headers: { cookie: orgBCookie }
    });
    expect(orgB.statusCode).toBe(200);
  });
});
