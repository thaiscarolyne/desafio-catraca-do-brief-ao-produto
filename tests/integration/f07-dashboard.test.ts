import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getEventDashboard } from '../../src/modules/dashboard/service.js';
import { createEvent, publishEvent } from '../../src/modules/events/service.js';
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

async function waitForJobProcessed(
  pool: import('pg').Pool,
  ticketId: string,
  timeoutMs = 10000
): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await pool.query<{ processed_at: Date | null }>(
      `SELECT processed_at FROM payment_jobs WHERE ticket_id = $1`,
      [ticketId]
    );
    if (res.rows[0]?.processed_at) return true;
    await new Promise((r) => setTimeout(r, 60));
  }
  return false;
}

function expectStat(body: string, label: string, value: string): void {
  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  expect(body).toMatch(
    new RegExp(
      `aria-label="${escapedLabel} ${escapedValue}"[^>]*>\\s*<div class="stat-label">${escapedLabel}</div>\\s*<div class="stat-value">${escapedValue}</div>`
    )
  );
}

interface DashboardExpectation {
  confirmed: number;
  pending: number;
  checkIns: number;
  availableSeats: number;
  revenue: string;
  refunded: number;
}

function expectDashboard(
  body: string,
  expected: DashboardExpectation
): void {
  expect(body).toContain('id="dashboard-panel"');
  expectStat(body, 'Confirmados', String(expected.confirmed));
  expectStat(body, 'Pendentes', String(expected.pending));
  expectStat(body, 'Check-ins', String(expected.checkIns));
  expectStat(body, 'Vagas disponíveis', String(expected.availableSeats));
  expectStat(body, 'Receita', expected.revenue);
  expectStat(body, 'Estornados', String(expected.refunded));
}

describe('F07 organizer dashboard integration', () => {
  let server: Awaited<ReturnType<typeof createTestServer>>;
  let orgACookie: string;
  let orgBCookie: string;
  let partCookie: string;

  async function createPublishedEvent(
    name: string,
    capacity: number,
    price: string
  ): Promise<string> {
    const ev = await createEvent(
      server.pool,
      'usr_org_a',
      {
        name,
        startsAt: futureDate(30),
        location: 'Teatro F07',
        capacity: String(capacity),
        price
      },
      server.config.timezone
    );
    if (!ev.ok) throw new Error(ev.error);
    const published = await publishEvent(
      server.pool,
      ev.event.id,
      'usr_org_a',
      server.ctx.seatOccupancyReader
    );
    if (!published.ok) throw new Error(published.error);
    return ev.event.id;
  }

  async function getDashboardPage(
    eventId: string,
    cookie: string = orgACookie
  ): Promise<string> {
    const res = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`,
      headers: { cookie }
    });
    expect(res.statusCode).toBe(200);
    return res.body;
  }

  async function apiBuy(
    eventId: string,
    buyerEmail: string,
    cardNumber: string
  ) {
    return server.app.inject({
      method: 'POST',
      url: `/api/partner/events/${eventId}/purchases`,
      headers: {
        'x-api-key': server.config.partnerApiKey,
        'content-type': 'application/json'
      },
      payload: JSON.stringify({ buyerEmail, cardNumber })
    });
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

  it('C-F07-01..04: dashboard reflects web/partner sales, pending, price snapshot, capacity and check-in', async () => {
    const eventId = await createPublishedEvent('F07 Painel Principal', 2, '100,00');

    expectDashboard(await getDashboardPage(eventId), {
      confirmed: 0,
      pending: 0,
      checkIns: 0,
      availableSeats: 2,
      revenue: 'R$ 0,00',
      refunded: 0
    });

    // 1) Vitrine purchase 0001 -> confirmed at R$ 100.
    const webPurchase = await server.app.inject({
      method: 'POST',
      url: `/events/${eventId}/purchase`,
      headers: {
        cookie: partCookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({
        cardNumber: '4000000000000001'
      }).toString()
    });
    expect(webPurchase.statusCode).toBe(302);

    const webTicketRow = await server.pool.query<{
      id: string;
      code: string;
    }>(
      `SELECT id, code FROM tickets WHERE event_id = $1 ORDER BY created_at ASC LIMIT 1`,
      [eventId]
    );
    const webTicket = webTicketRow.rows[0]!;
    expect(await waitForStatus(server.pool, webTicket.id, 'confirmed')).toBe(
      'confirmed'
    );

    expectDashboard(await getDashboardPage(eventId), {
      confirmed: 1,
      pending: 0,
      checkIns: 0,
      availableSeats: 1,
      revenue: 'R$ 100,00',
      refunded: 0
    });

    // 2) Partner API purchase with slow declining card 0004 -> pending state
    // occupies a seat and is excluded from revenue.
    const slowDecline = await apiBuy(
      eventId,
      'slow-decline-f07@example.com',
      '4000000000000004'
    );
    expect(slowDecline.statusCode).toBe(202);
    const slowDeclineBody = slowDecline.json() as {
      ticketId: string;
      status: string;
    };
    expect(slowDeclineBody.status).toBe('pending');

    expectDashboard(await getDashboardPage(eventId), {
      confirmed: 1,
      pending: 1,
      checkIns: 0,
      availableSeats: 0,
      revenue: 'R$ 100,00',
      refunded: 0
    });

    expect(
      await waitForStatus(server.pool, slowDeclineBody.ticketId, 'declined')
    ).toBe('declined');

    expectDashboard(await getDashboardPage(eventId), {
      confirmed: 1,
      pending: 0,
      checkIns: 0,
      availableSeats: 1,
      revenue: 'R$ 100,00',
      refunded: 0
    });

    // 3) Second partner purchase 0001 -> confirmed at R$ 100.
    const secondBuy = await apiBuy(
      eventId,
      'second-f07@example.com',
      '4000000000000001'
    );
    expect(secondBuy.statusCode).toBe(202);
    const secondBuyBody = secondBuy.json() as { ticketId: string };
    expect(
      await waitForStatus(server.pool, secondBuyBody.ticketId, 'confirmed')
    ).toBe('confirmed');

    expectDashboard(await getDashboardPage(eventId), {
      confirmed: 2,
      pending: 0,
      checkIns: 0,
      availableSeats: 0,
      revenue: 'R$ 200,00',
      refunded: 0
    });

    // 4) Capacity increase to 3 and price change to R$ 150 via F02 HTTP edit.
    const edit = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/edit`,
      headers: {
        cookie: orgACookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({
        name: 'F07 Painel Principal',
        startsAt: futureDate(30),
        location: 'Teatro F07',
        capacity: '3',
        price: '150,00'
      }).toString()
    });
    expect(edit.statusCode).toBe(200);

    expectDashboard(await getDashboardPage(eventId), {
      confirmed: 2,
      pending: 0,
      checkIns: 0,
      availableSeats: 1,
      revenue: 'R$ 200,00',
      refunded: 0
    });

    // 5) Third partner purchase 0001 uses the new R$ 150 price.
    const thirdBuy = await apiBuy(
      eventId,
      'third-f07@example.com',
      '4000000000000001'
    );
    expect(thirdBuy.statusCode).toBe(202);
    const thirdBuyBody = thirdBuy.json() as { ticketId: string };
    expect(
      await waitForStatus(server.pool, thirdBuyBody.ticketId, 'confirmed')
    ).toBe('confirmed');

    expectDashboard(await getDashboardPage(eventId), {
      confirmed: 3,
      pending: 0,
      checkIns: 0,
      availableSeats: 0,
      revenue: 'R$ 350,00',
      refunded: 0
    });

    const serviceDashboard = await getEventDashboard(server.pool, eventId);
    expect(serviceDashboard).toMatchObject({
      capacity: 3,
      status: 'published',
      confirmed: 3,
      pending: 0,
      checkIns: 0,
      refunded: 0,
      revenueCents: 35000,
      availableSeats: 0
    });

    const snapshotPrices = await server.pool.query<{
      status: string;
      price_cents: number;
    }>(
      `SELECT status, price_cents FROM tickets WHERE event_id = $1 ORDER BY created_at ASC`,
      [eventId]
    );
    expect(
      snapshotPrices.rows
        .filter((r) => r.status === 'confirmed')
        .map((r) => r.price_cents)
        .sort((a, b) => a - b)
    ).toEqual([10000, 10000, 15000]);
    expect(
      snapshotPrices.rows
        .filter((r) => r.status === 'declined')
        .map((r) => r.price_cents)
    ).toEqual([10000]);

    // 6) Valid check-in increments Check-ins while keeping Confirmados.
    const checkIn = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/check-in`,
      headers: {
        cookie: orgACookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({ code: webTicket.code }).toString()
    });
    expect(checkIn.statusCode).toBe(200);
    expect(checkIn.body).toContain('Entrada liberada');
    expectDashboard(checkIn.body, {
      confirmed: 3,
      pending: 0,
      checkIns: 1,
      availableSeats: 0,
      revenue: 'R$ 350,00',
      refunded: 0
    });

    expectDashboard(await getDashboardPage(eventId), {
      confirmed: 3,
      pending: 0,
      checkIns: 1,
      availableSeats: 0,
      revenue: 'R$ 350,00',
      refunded: 0
    });
  });

  it('C-F07-05: cancelled event shows zeroed dashboard with refunded count and rejects API/check-in', async () => {
    const eventId = await createPublishedEvent('F07 Evento Cancelado', 2, '50,00');

    const confirmedBuy = await apiBuy(
      eventId,
      'cancel-confirmed-f07@example.com',
      '4000000000000001'
    );
    expect(confirmedBuy.statusCode).toBe(202);
    const confirmedBody = confirmedBuy.json() as { ticketId: string };
    expect(
      await waitForStatus(server.pool, confirmedBody.ticketId, 'confirmed')
    ).toBe('confirmed');

    const pendingBuy = await apiBuy(
      eventId,
      'cancel-pending-f07@example.com',
      '4000000000000003'
    );
    expect(pendingBuy.statusCode).toBe(202);
    const pendingBody = pendingBuy.json() as { ticketId: string };
    expect(pendingBody.ticketId).toMatch(/^tkt_/);

    const confirmedTicket = await server.pool.query<{ code: string }>(
      `SELECT code FROM tickets WHERE id = $1`,
      [confirmedBody.ticketId]
    );
    const confirmedCode = confirmedTicket.rows[0]!.code;

    expectDashboard(await getDashboardPage(eventId), {
      confirmed: 1,
      pending: 1,
      checkIns: 0,
      availableSeats: 0,
      revenue: 'R$ 50,00',
      refunded: 0
    });

    const cancel = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/cancel`,
      headers: { cookie: orgACookie }
    });
    expect(cancel.statusCode).toBe(302);

    const cancelledExpectation: DashboardExpectation = {
      confirmed: 0,
      pending: 0,
      checkIns: 0,
      availableSeats: 0,
      revenue: 'R$ 0,00',
      refunded: 1
    };
    expectDashboard(await getDashboardPage(eventId), cancelledExpectation);

    // Wait for the slow gateway response (0003) to be processed and ensure the
    // late response never overwrites the cancelled ticket.
    expect(
      await waitForJobProcessed(server.pool, pendingBody.ticketId)
    ).toBe(true);
    expect(
      (await getEventDashboard(server.pool, eventId))?.refunded
    ).toBe(1);
    expectDashboard(await getDashboardPage(eventId), cancelledExpectation);

    const statuses = await server.pool.query<{ id: string; status: string }>(
      `SELECT id, status FROM tickets WHERE event_id = $1 ORDER BY id`,
      [eventId]
    );
    expect(statuses.rows).toEqual(
      expect.arrayContaining([
        { id: confirmedBody.ticketId, status: 'refunded' },
        { id: pendingBody.ticketId, status: 'cancelled' }
      ])
    );

    const apiPurchase = await apiBuy(
      eventId,
      'after-cancel-f07@example.com',
      '4000000000000001'
    );
    expect(apiPurchase.statusCode).toBe(404);
    expect(apiPurchase.json()).toEqual({ error: 'event_not_available' });

    const apiEvents = await server.app.inject({
      method: 'GET',
      url: '/api/partner/events',
      headers: { 'x-api-key': server.config.partnerApiKey }
    });
    expect(apiEvents.statusCode).toBe(200);
    const eventsBody = apiEvents.json() as Array<{ id: string }>;
    expect(eventsBody.some((e) => e.id === eventId)).toBe(false);

    const checkIn = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/check-in`,
      headers: {
        cookie: orgACookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({ code: confirmedCode }).toString()
    });
    expect(checkIn.statusCode).toBe(200);
    expect(checkIn.body).toContain('Evento cancelado');
    expectDashboard(checkIn.body, cancelledExpectation);
  });

  it('C-F07-06: another organizer, participant and visitor never see dashboard data', async () => {
    const eventId = await createPublishedEvent('F07 Evento Secreto', 3, '210,00');
    const buy = await apiBuy(
      eventId,
      'secret-f07@example.com',
      '4000000000000001'
    );
    expect(buy.statusCode).toBe(202);
    const buyBody = buy.json() as { ticketId: string; code: string };
    expect(await waitForStatus(server.pool, buyBody.ticketId, 'confirmed')).toBe(
      'confirmed'
    );

    const forbiddenTerms = [
      'F07 Evento Secreto',
      'dashboard-panel',
      'Confirmados',
      'Pendentes',
      'Check-ins',
      'Vagas disponíveis',
      'Receita',
      'Estornados',
      buyBody.code
    ];

    const orgB = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`,
      headers: { cookie: orgBCookie }
    });
    expect(orgB.statusCode).toBe(404);
    for (const term of forbiddenTerms) {
      expect(orgB.body).not.toContain(term);
    }

    const participant = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`,
      headers: { cookie: partCookie }
    });
    expect(participant.statusCode).toBe(403);
    for (const term of forbiddenTerms) {
      expect(participant.body).not.toContain(term);
    }

    const visitor = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`
    });
    expect(visitor.statusCode).toBe(302);
    expect(visitor.headers.location).toBe('/login');
    for (const term of forbiddenTerms) {
      expect(visitor.body).not.toContain(term);
    }

    const ownerPage = await getDashboardPage(eventId);
    expect(ownerPage).toContain('aria-label="Confirmados 1"');
    expect(ownerPage).toContain('aria-label="Receita R$ 210,00"');
  });
});
