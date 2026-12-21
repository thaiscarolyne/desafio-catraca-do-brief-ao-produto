import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEvent, publishEvent } from '../../src/modules/events/service.js';
import { getTicketById, purchaseTicket } from '../../src/modules/ticketing/service.js';
import { processDuePaymentJobs } from '../../src/modules/ticketing/worker.js';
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
  timeoutMs = 5000
): Promise<string> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const t = await getTicketById(pool, ticketId);
    if (t && t.status === expected) return t.status;
    await new Promise((r) => setTimeout(r, 60));
  }
  const t = await getTicketById(pool, ticketId);
  return t?.status ?? 'missing';
}

describe('F03 ticketing & async gateway integration', () => {
  let server: Awaited<ReturnType<typeof createTestServer>>;
  let orgACookie: string;
  let partCookie: string;
  let draftEventId: string;
  let pubEventId: string;

  beforeAll(async () => {
    server = await createTestServer();
    orgACookie = await loginAs(
      server.app,
      'org-a@catraca.local',
      'CatracaOrgA!2026'
    );
    partCookie = await loginAs(
      server.app,
      'participante@catraca.local',
      'CatracaPart!2026'
    );

    const draft = await createEvent(
      server.pool,
      'usr_org_a',
      {
        name: 'Rascunho F03',
        startsAt: futureDate(20),
        location: 'Sala 1',
        capacity: '2',
        price: '100,00'
      },
      server.config.timezone
    );
    if (!draft.ok) throw new Error(draft.error);
    draftEventId = draft.event.id;

    const pub = await createEvent(
      server.pool,
      'usr_org_a',
      {
        name: 'Show F03',
        startsAt: futureDate(25),
        location: 'Bar Central',
        capacity: '2',
        price: '100,00'
      },
      server.config.timezone
    );
    if (!pub.ok) throw new Error(pub.error);
    pubEventId = pub.event.id;
    await publishEvent(
      server.pool,
      pubEventId,
      'usr_org_a',
      server.ctx.seatOccupancyReader
    );
  });

  afterAll(async () => {
    await server.close();
  });

  it('C-F03-01: visitor cannot purchase or access /my-tickets', async () => {
    const buy = await server.app.inject({
      method: 'POST',
      url: `/events/${pubEventId}/purchase`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ cardNumber: '4000000000000001' }).toString()
    });
    expect(buy.statusCode).toBe(302);
    expect(buy.headers.location).toBe('/login');

    const myTickets = await server.app.inject({
      method: 'GET',
      url: '/my-tickets'
    });
    expect(myTickets.statusCode).toBe(302);
    expect(myTickets.headers.location).toBe('/login');
  });

  it('C-F03-02: rejects purchase on draft event', async () => {
    const buy = await server.app.inject({
      method: 'POST',
      url: `/events/${draftEventId}/purchase`,
      headers: {
        cookie: partCookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({ cardNumber: '4000000000000001' }).toString()
    });
    expect(buy.statusCode).toBe(404);
  });

  it('C-F03-03: rejects invalid card before creating ticket', async () => {
    const buy = await server.app.inject({
      method: 'POST',
      url: `/events/${pubEventId}/purchase`,
      headers: {
        cookie: partCookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({ cardNumber: '123' }).toString()
    });
    expect(buy.statusCode).toBe(422);

    const count = await server.pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM tickets WHERE event_id = $1`,
      [pubEventId]
    );
    expect(count.rows[0]?.count).toBe(0);
  });

  it('C-F03-04 & C-F03-05 & C-F03-06: pending occupies seat, 0001 confirms, 0004 declines and frees seat, sold out shows exact message', async () => {
    const buy1 = await server.app.inject({
      method: 'POST',
      url: `/events/${pubEventId}/purchase`,
      headers: {
        cookie: partCookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({ cardNumber: '4000000000000001' }).toString()
    });
    expect(buy1.statusCode).toBe(302);

    const myTicketsPending = await server.app.inject({
      method: 'GET',
      url: '/my-tickets',
      headers: { cookie: partCookie }
    });
    expect(myTicketsPending.statusCode).toBe(200);
    expect(myTicketsPending.body).toContain('Show F03');
    expect(myTicketsPending.body).toContain('pendente');

    // Fill the 2nd seat with slow decline card (0004)
    const buy2 = await purchaseTicket(server.pool, server.config, {
      eventId: pubEventId,
      buyerEmail: 't2@example.com',
      cardNumber: '4000000000000004',
      channel: 'partner',
      userId: null
    });
    expect(buy2.ok).toBe(true);
    if (!buy2.ok) throw new Error('expected ok');

    // While pending, vitrine and event page show Ingressos esgotados
    const detailSoldOut = await server.app.inject({
      method: 'GET',
      url: `/events/${pubEventId}`,
      headers: { cookie: partCookie }
    });
    expect(detailSoldOut.body).toContain('Ingressos esgotados');

    const vitrineSoldOut = await server.app.inject({ method: 'GET', url: '/' });
    expect(vitrineSoldOut.body).toContain('Ingressos esgotados');

    const blockedBuy = await server.app.inject({
      method: 'POST',
      url: `/events/${pubEventId}/purchase`,
      headers: {
        cookie: partCookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({ cardNumber: '4000000000000001' }).toString()
    });
    expect(blockedBuy.statusCode).toBe(409);
    expect(blockedBuy.body).toContain('Ingressos esgotados');

    // C-F03-08: while 2 seats occupied, capacity 1 is rejected and capacity 3 is accepted
    const lower = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${pubEventId}/edit`,
      headers: {
        cookie: orgACookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({
        name: 'Show F03',
        startsAt: futureDate(25),
        location: 'Bar Central',
        capacity: '1',
        price: '100,00'
      }).toString()
    });
    expect(lower.statusCode).toBe(400);

    // Wait for 0001 ticket to confirm and 0004 ticket to decline
    const firstTicket = await server.pool.query<{ id: string }>(
      `SELECT id FROM tickets WHERE event_id = $1 AND user_id = 'usr_part_1'`,
      [pubEventId]
    );
    expect(await waitForStatus(server.pool, firstTicket.rows[0]!.id, 'confirmed')).toBe('confirmed');
    expect(await waitForStatus(server.pool, buy2.ticket.ticketId, 'declined')).toBe('declined');

    const myTicketsConfirmed = await server.app.inject({
      method: 'GET',
      url: '/my-tickets',
      headers: { cookie: partCookie }
    });
    expect(myTicketsConfirmed.body).toContain('confirmado');

    // Seat released after decline: vitrine now shows 1 available seat
    const vitrineAfter = await server.app.inject({ method: 'GET', url: '/' });
    expect(vitrineAfter.body).toContain('1 vaga(s) disponível(is)');

    // C-F03-07: raising price and capacity preserves historical price_cents on earlier ticket
    const raise = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${pubEventId}/edit`,
      headers: {
        cookie: orgACookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({
        name: 'Show F03',
        startsAt: futureDate(25),
        location: 'Bar Central',
        capacity: '3',
        price: '150,00'
      }).toString()
    });
    expect(raise.statusCode).toBe(200);

    const buy3 = await purchaseTicket(server.pool, server.config, {
      eventId: pubEventId,
      buyerEmail: 't3@example.com',
      cardNumber: '4000000000000001',
      channel: 'partner',
      userId: null
    });
    expect(buy3.ok).toBe(true);
    if (!buy3.ok) throw new Error('expected ok');
    expect(buy3.ticket.priceCents).toBe(15000);

    const oldTicket = await getTicketById(server.pool, firstTicket.rows[0]!.id);
    expect(oldTicket?.priceCents).toBe(10000);
  });

  it('C-F03-10: worker never overwrites cancelled ticket when event is cancelled before gateway response', async () => {
    const ev = await createEvent(
      server.pool,
      'usr_org_a',
      {
        name: 'Cancel Race Test',
        startsAt: futureDate(40),
        location: 'Palco B',
        capacity: '5',
        price: '50,00'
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

    const buy = await purchaseTicket(server.pool, server.config, {
      eventId: ev.event.id,
      buyerEmail: 'race@example.com',
      cardNumber: '4000000000000003',
      channel: 'partner',
      userId: null
    });
    if (!buy.ok) throw new Error(buy.error);

    // Simulate cancellation directly before job fires
    await server.pool.query(
      `UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`,
      [ev.event.id]
    );
    await server.pool.query(
      `UPDATE tickets SET status = 'cancelled' WHERE id = $1`,
      [buy.ticket.ticketId]
    );
    // Force job to be due right now
    await server.pool.query(
      `UPDATE payment_jobs SET run_at = now() - interval '1 second' WHERE ticket_id = $1`,
      [buy.ticket.ticketId]
    );

    await processDuePaymentJobs(server.pool);

    // The background worker (50ms poll in gates) may own the job via SKIP LOCKED,
    // so wait for whichever processor marks it done instead of asserting synchronously.
    const deadline = Date.now() + 3000;
    let processedAt: Date | null = null;
    while (Date.now() < deadline) {
      const job = await server.pool.query<{ processed_at: Date | null }>(
        `SELECT processed_at FROM payment_jobs WHERE ticket_id = $1`,
        [buy.ticket.ticketId]
      );
      processedAt = job.rows[0]?.processed_at ?? null;
      if (processedAt) break;
      await new Promise((r) => setTimeout(r, 40));
    }
    expect(processedAt).not.toBeNull();

    const after = await getTicketById(server.pool, buy.ticket.ticketId);
    expect(after?.status).toBe('cancelled');
  });
});
