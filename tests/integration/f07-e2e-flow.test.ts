import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getEventDashboard } from '../../src/modules/dashboard/service.js';
import {
  createTestServer,
  extractCookie,
  loginAs
} from '../helpers/test-app.js';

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
  timeoutMs = 15000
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

function expectDashboard(body: string, expected: DashboardExpectation): void {
  expect(body).toContain('id="dashboard-panel"');
  expectStat(body, 'Confirmados', String(expected.confirmed));
  expectStat(body, 'Pendentes', String(expected.pending));
  expectStat(body, 'Check-ins', String(expected.checkIns));
  expectStat(body, 'Vagas disponíveis', String(expected.availableSeats));
  expectStat(body, 'Receita', expected.revenue);
  expectStat(body, 'Estornados', String(expected.refunded));
}

describe('F07 end-to-end cross-feature flow (F01–F07)', () => {
  let server: Awaited<ReturnType<typeof createTestServer>>;
  let orgACookie: string;
  let orgBCookie: string;
  let seededPartCookie: string;

  async function createDraftEventViaHttp(
    cookie: string,
    name: string,
    capacity: number,
    price: string
  ): Promise<string> {
    const res = await server.app.inject({
      method: 'POST',
      url: '/organizer/events',
      headers: {
        cookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({
        name,
        startsAt: futureDate(30),
        location: 'Casa E2E',
        capacity: String(capacity),
        price
      }).toString()
    });
    expect(res.statusCode).toBe(302);
    const location = String(res.headers.location);
    const match = location.match(/^\/organizer\/events\/([^/?]+)$/);
    expect(match).not.toBeNull();
    return match![1]!;
  }

  async function publishEventViaHttp(
    cookie: string,
    eventId: string
  ): Promise<void> {
    const res = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/publish`,
      headers: { cookie }
    });
    expect(res.statusCode).toBe(302);
  }

  async function editEventViaHttp(
    cookie: string,
    eventId: string,
    name: string,
    capacity: number,
    price: string
  ): Promise<void> {
    const res = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/edit`,
      headers: {
        cookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({
        name,
        startsAt: futureDate(30),
        location: 'Casa E2E',
        capacity: String(capacity),
        price
      }).toString()
    });
    expect(res.statusCode).toBe(200);
  }

  async function apiBuy(eventId: string, buyerEmail: string, cardNumber: string) {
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

  async function getPartnerEvents(): Promise<
    Array<{
      id: string;
      name: string;
      startsAt: string;
      priceCents: number;
      availableSeats: number;
    }>
  > {
    const res = await server.app.inject({
      method: 'GET',
      url: '/api/partner/events',
      headers: { 'x-api-key': server.config.partnerApiKey }
    });
    expect(res.statusCode).toBe(200);
    return res.json();
  }

  async function getOrganizerPage(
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
    seededPartCookie = await loginAs(
      server.app,
      'participante@catraca.local',
      'CatracaPart!2026'
    );
  });

  afterAll(async () => {
    await server.close();
  });

  it('CF-10..13 & AC-F07-01..04: draft → publish → vitrine/API sales → price/capacity change → check-in → dashboard', async () => {
    // F01: a brand-new participant registers through the public form.
    const registration = await server.app.inject({
      method: 'POST',
      url: '/register',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({
        name: 'Comprador E2E',
        email: 'e2e-buyer@example.com',
        password: 'password123'
      }).toString()
    });
    expect(registration.statusCode).toBe(302);
    const buyerCookie = extractCookie(registration.headers['set-cookie']);
    expect(buyerCookie).toContain('catraca_session=');

    // F02: event is created as draft; not present in vitrine or partner API.
    const eventName = 'E2E Show Catraca';
    const eventId = await createDraftEventViaHttp(
      orgACookie,
      eventName,
      2,
      '100,00'
    );

    const draftEvents = await getPartnerEvents();
    expect(draftEvents.some((e) => e.id === eventId)).toBe(false);
    const draftVitrine = await server.app.inject({ method: 'GET', url: '/' });
    expect(draftVitrine.statusCode).toBe(200);
    expect(draftVitrine.body).not.toContain(eventName);

    // R13: organizer B cannot read A's draft management page.
    const orgBDraft = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`,
      headers: { cookie: orgBCookie }
    });
    expect(orgBDraft.statusCode).toBe(404);
    expect(orgBDraft.body).not.toContain(eventName);
    expect(orgBDraft.body).not.toContain('dashboard-panel');

    expectDashboard(await getOrganizerPage(eventId), {
      confirmed: 0,
      pending: 0,
      checkIns: 0,
      availableSeats: 2,
      revenue: 'R$ 0,00',
      refunded: 0
    });

    await publishEventViaHttp(orgACookie, eventId);

    const published = await getPartnerEvents();
    const publishedEvent = published.find((e) => e.id === eventId);
    expect(publishedEvent).toBeDefined();
    expect(publishedEvent).toMatchObject({
      id: eventId,
      name: eventName,
      priceCents: 10000,
      availableSeats: 2
    });
    expect(typeof publishedEvent?.startsAt).toBe('string');
    expect(publishedEvent?.startsAt).toMatch(/-03:00$/);

    const publishedVitrine = await server.app.inject({
      method: 'GET',
      url: '/'
    });
    expect(publishedVitrine.body).toContain(eventName);

    // F03: web purchase with card 0001 occupies a seat and confirms asynchronously.
    const webPurchase = await server.app.inject({
      method: 'POST',
      url: `/events/${eventId}/purchase`,
      headers: {
        cookie: buyerCookie,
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
      `SELECT t.id, t.code
       FROM tickets t
       JOIN users u ON u.id = t.user_id
       WHERE t.event_id = $1 AND u.email = 'e2e-buyer@example.com'`,
      [eventId]
    );
    const webTicket = webTicketRow.rows[0]!;
    expect(await waitForStatus(server.pool, webTicket.id, 'confirmed')).toBe(
      'confirmed'
    );

    expectDashboard(await getOrganizerPage(eventId), {
      confirmed: 1,
      pending: 0,
      checkIns: 0,
      availableSeats: 1,
      revenue: 'R$ 100,00',
      refunded: 0
    });

    const myTickets = await server.app.inject({
      method: 'GET',
      url: '/my-tickets',
      headers: { cookie: buyerCookie }
    });
    expect(myTickets.statusCode).toBe(200);
    expect(myTickets.body).toContain(eventName);
    expect(myTickets.body).toContain(webTicket.code);
    expect(myTickets.body).toContain('confirmado');

    // CF-05 + CF-11: partner purchase with slow declining 0004 fills the
    // second seat while pending; sold-out is rejected until decline frees it.
    const slowDecline = await apiBuy(
      eventId,
      'e2e-slow-decline@example.com',
      '4000000000000004'
    );
    expect(slowDecline.statusCode).toBe(202);
    const slowDeclineBody = slowDecline.json() as { ticketId: string };
    expect(slowDeclineBody.ticketId).toMatch(/^tkt_/);

    expectDashboard(await getOrganizerPage(eventId), {
      confirmed: 1,
      pending: 1,
      checkIns: 0,
      availableSeats: 0,
      revenue: 'R$ 100,00',
      refunded: 0
    });

    const soldOut = await apiBuy(
      eventId,
      'e2e-sold-out@example.com',
      '4000000000000001'
    );
    expect(soldOut.statusCode).toBe(409);
    expect(soldOut.json()).toEqual({ error: 'sold_out' });

    const soldOutVitrine = await server.app.inject({
      method: 'GET',
      url: `/events/${eventId}`,
      headers: { cookie: buyerCookie }
    });
    expect(soldOutVitrine.statusCode).toBe(200);
    expect(soldOutVitrine.body).toContain('Ingressos esgotados');

    expect(
      await waitForStatus(server.pool, slowDeclineBody.ticketId, 'declined')
    ).toBe('declined');

    expectDashboard(await getOrganizerPage(eventId), {
      confirmed: 1,
      pending: 0,
      checkIns: 0,
      availableSeats: 1,
      revenue: 'R$ 100,00',
      refunded: 0
    });

    // CF-12: second confirmed sale through the partner API at the current R$ 100.
    const secondBuy = await apiBuy(
      eventId,
      'e2e-second@example.com',
      '4000000000000001'
    );
    expect(secondBuy.statusCode).toBe(202);
    const secondBody = secondBuy.json() as { ticketId: string };
    expect(
      await waitForStatus(server.pool, secondBody.ticketId, 'confirmed')
    ).toBe('confirmed');

    expectDashboard(await getOrganizerPage(eventId), {
      confirmed: 2,
      pending: 0,
      checkIns: 0,
      availableSeats: 0,
      revenue: 'R$ 200,00',
      refunded: 0
    });

    // CF-10 + AC-F07-02: capacity 2→3 and price R$ 100→R$ 150 via F02.
    await editEventViaHttp(orgACookie, eventId, eventName, 3, '150,00');

    expectDashboard(await getOrganizerPage(eventId), {
      confirmed: 2,
      pending: 0,
      checkIns: 0,
      availableSeats: 1,
      revenue: 'R$ 200,00',
      refunded: 0
    });

    // Third confirmed sale snapshots the new R$ 150 price.
    const thirdBuy = await apiBuy(
      eventId,
      'e2e-third@example.com',
      '4000000000000001'
    );
    expect(thirdBuy.statusCode).toBe(202);
    const thirdBody = thirdBuy.json() as { ticketId: string };
    expect(
      await waitForStatus(server.pool, thirdBody.ticketId, 'confirmed')
    ).toBe('confirmed');

    const finalExpectation: DashboardExpectation = {
      confirmed: 3,
      pending: 0,
      checkIns: 0,
      availableSeats: 0,
      revenue: 'R$ 350,00',
      refunded: 0
    };
    expectDashboard(await getOrganizerPage(eventId), finalExpectation);
    expect(await getEventDashboard(server.pool, eventId)).toMatchObject({
      capacity: 3,
      status: 'published',
      confirmed: 3,
      pending: 0,
      checkIns: 0,
      refunded: 0,
      revenueCents: 35000,
      availableSeats: 0
    });

    const prices = await server.pool.query<{
      status: string;
      price_cents: number;
    }>(
      `SELECT status, price_cents FROM tickets WHERE event_id = $1 ORDER BY created_at ASC`,
      [eventId]
    );
    expect(
      prices.rows
        .filter((r) => r.status === 'confirmed')
        .map((r) => r.price_cents)
        .sort((a, b) => a - b)
    ).toEqual([10000, 10000, 15000]);
    expect(
      prices.rows
        .filter((r) => r.status === 'declined')
        .map((r) => r.price_cents)
    ).toEqual([10000]);

    // CF-13: valid F05 check-in increments Check-ins and keeps Confirmados.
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
    expectDashboard(await getOrganizerPage(eventId), {
      confirmed: 3,
      pending: 0,
      checkIns: 1,
      availableSeats: 0,
      revenue: 'R$ 350,00',
      refunded: 0
    });

    // AC-F07-04 / R13: no dashboard data leaks to B, participant or visitor.
    const forbiddenTerms = [
      eventName,
      'dashboard-panel',
      'Confirmados',
      'Pendentes',
      'Check-ins',
      'Vagas disponíveis',
      'Receita',
      'Estornados',
      webTicket.code
    ];
    const orgBPage = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`,
      headers: { cookie: orgBCookie }
    });
    expect(orgBPage.statusCode).toBe(404);
    for (const term of forbiddenTerms) {
      expect(orgBPage.body).not.toContain(term);
    }

    const participantPage = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`,
      headers: { cookie: seededPartCookie }
    });
    expect(participantPage.statusCode).toBe(403);
    for (const term of forbiddenTerms) {
      expect(participantPage.body).not.toContain(term);
    }

    const visitorPage = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`
    });
    expect(visitorPage.statusCode).toBe(302);
    expect(visitorPage.headers.location).toBe('/login');
    for (const term of forbiddenTerms) {
      expect(visitorPage.body).not.toContain(term);
    }
  });

  it('CF-09 & CF-14: cancellation with slow card zeroes dashboard, keeps late gateway from overwriting, and blocks API/check-in', async () => {
    const eventName = 'E2E Show Cancelamento';
    const eventId = await createDraftEventViaHttp(
      orgACookie,
      eventName,
      2,
      '80,00'
    );
    await publishEventViaHttp(orgACookie, eventId);

    const confirmedBuy = await apiBuy(
      eventId,
      'e2e-cancel-confirmed@example.com',
      '4000000000000001'
    );
    expect(confirmedBuy.statusCode).toBe(202);
    const confirmedBody = confirmedBuy.json() as { ticketId: string };
    expect(
      await waitForStatus(server.pool, confirmedBody.ticketId, 'confirmed')
    ).toBe('confirmed');

    const pendingBuy = await apiBuy(
      eventId,
      'e2e-cancel-pending@example.com',
      '4000000000000003'
    );
    expect(pendingBuy.statusCode).toBe(202);
    const pendingBody = pendingBuy.json() as { ticketId: string };

    const confirmedTicket = await server.pool.query<{ code: string }>(
      `SELECT code FROM tickets WHERE id = $1`,
      [confirmedBody.ticketId]
    );
    const confirmedCode = confirmedTicket.rows[0]!.code;

    expectDashboard(await getOrganizerPage(eventId), {
      confirmed: 1,
      pending: 1,
      checkIns: 0,
      availableSeats: 0,
      revenue: 'R$ 80,00',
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
    expectDashboard(await getOrganizerPage(eventId), cancelledExpectation);

    // Wait until the slow 0003 gateway job is processed; statuses must stay
    // refunded/cancelled because the worker uses a conditional UPDATE (R11).
    expect(await waitForJobProcessed(server.pool, pendingBody.ticketId)).toBe(
      true
    );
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
    expectDashboard(await getOrganizerPage(eventId), cancelledExpectation);

    const apiPurchase = await apiBuy(
      eventId,
      'e2e-after-cancel@example.com',
      '4000000000000001'
    );
    expect(apiPurchase.statusCode).toBe(404);
    expect(apiPurchase.json()).toEqual({ error: 'event_not_available' });

    const apiEvents = await getPartnerEvents();
    expect(apiEvents.some((e) => e.id === eventId)).toBe(false);

    const vitrine = await server.app.inject({ method: 'GET', url: '/' });
    expect(vitrine.body).not.toContain(eventName);

    const ticketLookup = await server.app.inject({
      method: 'GET',
      url: `/api/partner/tickets/${confirmedBody.ticketId}`,
      headers: { 'x-api-key': server.config.partnerApiKey }
    });
    expect(ticketLookup.statusCode).toBe(200);
    expect(ticketLookup.json()).toMatchObject({
      ticketId: confirmedBody.ticketId,
      status: 'refunded',
      checkedIn: false
    });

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

    const orgBPage = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`,
      headers: { cookie: orgBCookie }
    });
    expect(orgBPage.statusCode).toBe(404);
    expect(orgBPage.body).not.toContain(eventName);
    expect(orgBPage.body).not.toContain('dashboard-panel');
    expect(orgBPage.body).not.toContain('Estornados');
  });
});
