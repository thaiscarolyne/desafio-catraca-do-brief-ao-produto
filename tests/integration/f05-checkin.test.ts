import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEvent, publishEvent } from '../../src/modules/events/service.js';
import { purchaseTicket } from '../../src/modules/ticketing/service.js';
import { generateId, generateTicketCode } from '../../src/shared/ids.js';
import { createTestServer, loginAs } from '../helpers/test-app.js';

function futureDate(days = 30): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T20:00`;
}

async function waitForStatus(
  pool: import('pg').Pool,
  ticketId: string,
  expected: string,
  timeoutMs = 10000
): Promise<string> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await pool.query<{ status: string }>(
      `SELECT status FROM tickets WHERE id = $1`,
      [ticketId]
    );
    if (res.rows[0]?.status === expected) return expected;
    await new Promise((r) => setTimeout(r, 60));
  }
  const res = await pool.query<{ status: string }>(
    `SELECT status FROM tickets WHERE id = $1`,
    [ticketId]
  );
  return res.rows[0]?.status ?? 'missing';
}

describe('F05 check-in integration (R10, R13)', () => {
  let server: Awaited<ReturnType<typeof createTestServer>>;
  let orgACookie: string;
  let orgBCookie: string;
  let partCookie: string;

  async function createPublishedEvent(
    name: string,
    capacity = 20,
    price = '100,00'
  ): Promise<string> {
    const ev = await createEvent(
      server.pool,
      'usr_org_a',
      {
        name,
        startsAt: futureDate(30),
        location: 'Portaria Principal',
        capacity: String(capacity),
        price
      },
      server.config.timezone
    );
    if (!ev.ok) throw new Error(ev.error);
    await publishEvent(
      server.pool,
      ev.event.id,
      'usr_org_a',
      server.ctx.seatOccupancyReader
    );
    return ev.event.id;
  }

  async function buyTicket(
    eventId: string,
    cardNumber: string,
    buyerEmail = 'checkin@example.com'
  ): Promise<{ ticketId: string; code: string }> {
    const result = await purchaseTicket(server.pool, server.config, {
      eventId,
      buyerEmail,
      cardNumber,
      channel: 'partner',
      userId: null
    });
    if (!result.ok) throw new Error(result.error);
    return { ticketId: result.ticket.ticketId, code: result.ticket.code };
  }

  async function postCheckIn(
    eventId: string,
    code: string,
    cookie: string
  ): Promise<{ statusCode: number; body: string }> {
    const res = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/check-in`,
      headers: {
        cookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({ code }).toString()
    });
    return { statusCode: res.statusCode, body: res.body };
  }

  async function isCheckedIn(ticketId: string): Promise<boolean> {
    const res = await server.pool.query<{ checked_in: boolean }>(
      `SELECT checked_in FROM tickets WHERE id = $1`,
      [ticketId]
    );
    return res.rows[0]?.checked_in ?? false;
  }

  beforeAll(async () => {
    server = await createTestServer();
    orgACookie = await loginAs(
      server.app,
      'org-a@catraca.local',
      'CatracaOrgA!2026'
    );
    orgBCookie = await loginAs(
      server.app,
      'org-b@catraca.local',
      'CatracaOrgB!2026'
    );
    partCookie = await loginAs(
      server.app,
      'participante@catraca.local',
      'CatracaPart!2026'
    );
  });

  afterAll(async () => {
    await server.close();
  });

  it('C-F05-01: unknown code and code from another event show Ingresso inválido para este evento', async () => {
    const e1 = await createPublishedEvent('Checkin E1');
    const e2 = await createPublishedEvent('Checkin E2');
    const otherTicket = await buyTicket(e2, '4000000000000001', 'other@example.com');
    expect(await waitForStatus(server.pool, otherTicket.ticketId, 'confirmed')).toBe(
      'confirmed'
    );

    const unknown = await postCheckIn(e1, 'ZZZZZZZZ', orgACookie);
    expect(unknown.statusCode).toBe(200);
    expect(unknown.body).toContain('Ingresso inválido para este evento');

    const foreign = await postCheckIn(e1, otherTicket.code, orgACookie);
    expect(foreign.statusCode).toBe(200);
    expect(foreign.body).toContain('Ingresso inválido para este evento');
    expect(await isCheckedIn(otherTicket.ticketId)).toBe(false);
  });

  it('C-F05-03: pending, declined, cancelled and refunded tickets show Ingresso não confirmado', async () => {
    const eventId = await createPublishedEvent('Checkin Status');

    const pending = await buyTicket(
      eventId,
      '4000000000000003',
      'pending@example.com'
    );
    const pendingRes = await postCheckIn(eventId, pending.code, orgACookie);
    expect(pendingRes.statusCode).toBe(200);
    expect(pendingRes.body).toContain('Ingresso não confirmado');
    expect(await isCheckedIn(pending.ticketId)).toBe(false);

    const declined = await buyTicket(
      eventId,
      '4000000000000002',
      'declined@example.com'
    );
    expect(await waitForStatus(server.pool, declined.ticketId, 'declined')).toBe(
      'declined'
    );
    const declinedRes = await postCheckIn(eventId, declined.code, orgACookie);
    expect(declinedRes.body).toContain('Ingresso não confirmado');
    expect(await isCheckedIn(declined.ticketId)).toBe(false);

    for (const status of ['cancelled', 'refunded'] as const) {
      const id = generateId('tkt');
      const code = generateTicketCode(8);
      await server.pool.query(
        `INSERT INTO tickets (id, event_id, user_id, buyer_email, code, price_cents, status, checked_in, channel, card_last4)
         VALUES ($1, $2, NULL, $3, $4, 10000, $5, false, 'partner', '0001')`,
        [id, eventId, `${status}@example.com`, code, status]
      );
      const res = await postCheckIn(eventId, code, orgACookie);
      expect(res.body).toContain('Ingresso não confirmado');
      expect(await isCheckedIn(id)).toBe(false);
    }
  });

  it('C-F05-02: cancelled event shows Evento cancelado for a valid ticket of that event', async () => {
    const eventId = await createPublishedEvent('Checkin Cancelado');
    const ticket = await buyTicket(eventId, '4000000000000001', 'cancelled-ev@example.com');
    expect(await waitForStatus(server.pool, ticket.ticketId, 'confirmed')).toBe(
      'confirmed'
    );
    await server.pool.query(
      `UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`,
      [eventId]
    );

    const res = await postCheckIn(eventId, ticket.code, orgACookie);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('Evento cancelado');
    expect(await isCheckedIn(ticket.ticketId)).toBe(false);

    const page = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`,
      headers: { cookie: orgACookie }
    });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Evento cancelado');
    expect(page.body).not.toContain(`/organizer/events/${eventId}/check-in`);
  });

  it('C-F05-04 & C-F05-05: confirmed ticket releases entry once and reuses are rejected', async () => {
    const eventId = await createPublishedEvent('Checkin Liberado');
    const ticket = await buyTicket(eventId, '4000000000000001', 'release@example.com');
    expect(await waitForStatus(server.pool, ticket.ticketId, 'confirmed')).toBe(
      'confirmed'
    );

    const first = await postCheckIn(eventId, ticket.code, orgACookie);
    expect(first.statusCode).toBe(200);
    expect(first.body).toContain('Entrada liberada');
    expect(await isCheckedIn(ticket.ticketId)).toBe(true);
    const checkedAt = await server.pool.query<{ checked_in_at: Date | null }>(
      `SELECT checked_in_at FROM tickets WHERE id = $1`,
      [ticket.ticketId]
    );
    expect(checkedAt.rows[0]?.checked_in_at).not.toBeNull();

    const second = await postCheckIn(eventId, ticket.code, orgACookie);
    expect(second.statusCode).toBe(200);
    expect(second.body).toContain('Ingresso já utilizado');

    // Simultaneous double check-in: exactly one release and one reuse rejection.
    const raceTicket = await buyTicket(
      eventId,
      '4000000000000001',
      'race@example.com'
    );
    expect(await waitForStatus(server.pool, raceTicket.ticketId, 'confirmed')).toBe(
      'confirmed'
    );
    const [a, b] = await Promise.all([
      postCheckIn(eventId, raceTicket.code.toLowerCase(), orgACookie),
      postCheckIn(eventId, raceTicket.code, orgACookie)
    ]);
    const bodies = [a.body, b.body];
    expect(bodies.filter((body) => body.includes('Entrada liberada'))).toHaveLength(1);
    expect(bodies.filter((body) => body.includes('Ingresso já utilizado'))).toHaveLength(1);
  });

  it('C-F05-06: organizer B cannot check in on organizer A event and no data leaks', async () => {
    const eventId = await createPublishedEvent('Checkin Isolado A');
    const ticket = await buyTicket(eventId, '4000000000000001', 'isolated@example.com');
    expect(await waitForStatus(server.pool, ticket.ticketId, 'confirmed')).toBe(
      'confirmed'
    );

    const orgB = await postCheckIn(eventId, ticket.code, orgBCookie);
    expect(orgB.statusCode).toBe(404);
    expect(orgB.body).not.toContain('Checkin Isolado A');
    expect(orgB.body).not.toContain(ticket.code);
    expect(await isCheckedIn(ticket.ticketId)).toBe(false);

    const participant = await postCheckIn(eventId, ticket.code, partCookie);
    expect(participant.statusCode).toBe(403);

    const visitor = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/check-in`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ code: ticket.code }).toString()
    });
    expect(visitor.statusCode).toBe(302);
    expect(visitor.headers.location).toBe('/login');
    expect(await isCheckedIn(ticket.ticketId)).toBe(false);

    // Owner sees the check-in form on the management page.
    const ownerPage = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`,
      headers: { cookie: orgACookie }
    });
    expect(ownerPage.statusCode).toBe(200);
    expect(ownerPage.body).toContain(`/organizer/events/${eventId}/check-in`);
  });
});
