import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

describe('F04 partner API integration', () => {
  let server: Awaited<ReturnType<typeof createTestServer>>;
  let apiKey: string;
  let partCookie: string;
  let draftEventId: string;
  let publishedEventId: string;
  let partnerTicketId: string;
  let partnerTicketCode: string;

  async function createPublishedEvent(
    name: string,
    capacity = 5,
    price = '100,00'
  ): Promise<string> {
    const ev = await createEvent(
      server.pool,
      'usr_org_a',
      {
        name,
        startsAt: futureDate(30),
        location: 'Palco F04',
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

  beforeAll(async () => {
    server = await createTestServer();
    apiKey = server.config.partnerApiKey;
    partCookie = await loginAs(
      server.app,
      'participante@catraca.local',
      'CatracaPart!2026'
    );

    const draft = await createEvent(
      server.pool,
      'usr_org_a',
      {
        name: 'Rascunho F04',
        startsAt: futureDate(20),
        location: 'Sala Rascunho',
        capacity: '3',
        price: '80,00'
      },
      server.config.timezone
    );
    if (!draft.ok) throw new Error(draft.error);
    draftEventId = draft.event.id;

    publishedEventId = await createPublishedEvent('Show Parceiro F04', 5, '100,00');
  });

  afterAll(async () => {
    await server.close();
  });

  it('C-F04-01: all 3 routes require a valid X-Api-Key', async () => {
    const routes = [
      { method: 'GET' as const, url: '/api/partner/events' },
      {
        method: 'POST' as const,
        url: '/api/partner/events/evt_missing/purchases',
        payload: { buyerEmail: 'buyer@example.com', cardNumber: '4000000000000001' }
      },
      { method: 'GET' as const, url: '/api/partner/tickets/tkt_missing' }
    ];

    for (const route of routes) {
      for (const headers of [{}, { 'x-api-key': 'wrong-key' }]) {
        const res = await server.app.inject({
          method: route.method,
          url: route.url,
          headers,
          ...(route.payload ? { payload: route.payload } : {})
        });
        expect(res.statusCode).toBe(401);
        expect(res.json()).toEqual({ error: 'unauthorized' });
      }
    }
  });

  it('C-F04-02: lists only published events with exact fields', async () => {
    const beforePublish = await server.app.inject({
      method: 'GET',
      url: '/api/partner/events',
      headers: { 'x-api-key': apiKey }
    });
    expect(beforePublish.statusCode).toBe(200);
    const beforeList = beforePublish.json() as Array<Record<string, unknown>>;
    expect(beforeList.some((e) => e.id === draftEventId)).toBe(false);
    expect(beforeList.some((e) => e.id === publishedEventId)).toBe(true);

    const published = beforeList.find((e) => e.id === publishedEventId)!;
    expect(Object.keys(published).sort()).toEqual([
      'availableSeats',
      'id',
      'name',
      'priceCents',
      'startsAt'
    ]);
    expect(published).toMatchObject({
      id: publishedEventId,
      name: 'Show Parceiro F04',
      priceCents: 10000,
      availableSeats: 5
    });
    expect(String(published.startsAt)).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/
    );
  });

  it('C-F04-03: invalid payload returns 422 before 404/409 checks', async () => {
    const invalidPayloads: Array<{ body: unknown; raw?: string }> = [
      { body: { buyerEmail: 'not-an-email', cardNumber: '4000000000000001' } },
      { body: { buyerEmail: 'buyer@example.com', cardNumber: '123' } },
      { body: { buyerEmail: 'buyer@example.com' } },
      { body: {} },
      { body: 'malformed', raw: '{"buyerEmail":' }
    ];

    for (const item of invalidPayloads) {
      const res = await server.app.inject({
        method: 'POST',
        url: '/api/partner/events/evt_missing/purchases',
        headers: {
          'x-api-key': apiKey,
          'content-type': 'application/json'
        },
        payload: item.raw ?? JSON.stringify(item.body)
      });
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ error: 'invalid_request' });
    }
  });

  it('C-F04-04: valid purchase on missing, draft, or cancelled event returns 404 event_not_available', async () => {
    const cancelledEventId = await createPublishedEvent('Cancelado F04', 2, '50,00');
    await server.pool.query(
      `UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1`,
      [cancelledEventId]
    );

    for (const eventId of ['evt_missing', draftEventId, cancelledEventId]) {
      const res = await server.app.inject({
        method: 'POST',
        url: `/api/partner/events/${eventId}/purchases`,
        headers: { 'x-api-key': apiKey },
        payload: {
          buyerEmail: 'buyer@example.com',
          cardNumber: '4000000000000001'
        }
      });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'event_not_available' });
    }

    const count = await server.pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM tickets WHERE event_id = ANY($1::text[])`,
      [['evt_missing', draftEventId, cancelledEventId]]
    );
    expect(count.rows[0]?.count).toBe(0);
  });

  it('C-F04-05: valid purchase returns 202 and occupies a seat in API and vitrine', async () => {
    const res = await server.app.inject({
      method: 'POST',
      url: `/api/partner/events/${publishedEventId}/purchases`,
      headers: { 'x-api-key': apiKey },
      payload: {
        buyerEmail: 'partner-buyer@example.com',
        cardNumber: '4000000000000001'
      }
    });
    expect(res.statusCode).toBe(202);
    const body = res.json() as {
      ticketId: string;
      code: string;
      status: string;
    };
    expect(body.ticketId).toMatch(/^tkt_/);
    expect(body.code).toHaveLength(8);
    expect(body.status).toBe('pending');
    partnerTicketId = body.ticketId;
    partnerTicketCode = body.code;

    const list = await server.app.inject({
      method: 'GET',
      url: '/api/partner/events',
      headers: { 'x-api-key': apiKey }
    });
    const row = (list.json() as Array<{ id: string; availableSeats: number }>).find(
      (e) => e.id === publishedEventId
    );
    expect(row?.availableSeats).toBe(4);

    const detail = await server.app.inject({
      method: 'GET',
      url: `/events/${publishedEventId}`
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.body).toMatch(/Vagas disponíveis:<\/strong>\s*4/);

    const vitrine = await server.app.inject({ method: 'GET', url: '/' });
    expect(vitrine.body).toContain('Show Parceiro F04');
    expect(vitrine.body).toContain('4 vaga(s) disponível(is)');
  });

  it('C-F04-06: sold out returns 409 and frees the seat after gateway decline', async () => {
    const eventId = await createPublishedEvent('Esgotado F04', 1, '70,00');

    const first = await server.app.inject({
      method: 'POST',
      url: `/api/partner/events/${eventId}/purchases`,
      headers: { 'x-api-key': apiKey },
      payload: {
        buyerEmail: 'slow-decline@example.com',
        cardNumber: '4000000000000004'
      }
    });
    expect(first.statusCode).toBe(202);
    const slowTicketId = (first.json() as { ticketId: string }).ticketId;

    const second = await server.app.inject({
      method: 'POST',
      url: `/api/partner/events/${eventId}/purchases`,
      headers: { 'x-api-key': apiKey },
      payload: {
        buyerEmail: 'blocked@example.com',
        cardNumber: '4000000000000001'
      }
    });
    expect(second.statusCode).toBe(409);
    expect(second.json()).toEqual({ error: 'sold_out' });

    const vitrine = await server.app.inject({ method: 'GET', url: '/' });
    expect(vitrine.body).toContain('Esgotado F04');
    expect(vitrine.body).toContain('Ingressos esgotados');

    expect(await waitForStatus(server.pool, slowTicketId, 'declined')).toBe(
      'declined'
    );

    const list = await server.app.inject({
      method: 'GET',
      url: '/api/partner/events',
      headers: { 'x-api-key': apiKey }
    });
    const row = (list.json() as Array<{ id: string; availableSeats: number }>).find(
      (e) => e.id === eventId
    );
    expect(row?.availableSeats).toBe(1);
  });

  it('C-F04-08: ticket lookup works for web and partner tickets and 404s otherwise', async () => {
    // Buy via vitrine as participant
    const webBuy = await server.app.inject({
      method: 'POST',
      url: `/events/${publishedEventId}/purchase`,
      headers: {
        cookie: partCookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({
        cardNumber: '4000000000000001'
      }).toString()
    });
    expect(webBuy.statusCode).toBe(302);

    const webTicket = await server.pool.query<{ id: string; code: string }>(
      `SELECT id, code FROM tickets
       WHERE event_id = $1 AND user_id = 'usr_part_1'
       ORDER BY created_at DESC LIMIT 1`,
      [publishedEventId]
    );
    const webTicketId = webTicket.rows[0]!.id;
    const webTicketCode = webTicket.rows[0]!.code;

    const webLookup = await server.app.inject({
      method: 'GET',
      url: `/api/partner/tickets/${webTicketId}`,
      headers: { 'x-api-key': apiKey }
    });
    expect(webLookup.statusCode).toBe(200);
    expect(webLookup.json()).toMatchObject({
      ticketId: webTicketId,
      code: webTicketCode,
      eventId: publishedEventId,
      checkedIn: false
    });
    expect(['pending', 'confirmed']).toContain(
      (webLookup.json() as { status: string }).status
    );

    const partnerLookup = await server.app.inject({
      method: 'GET',
      url: `/api/partner/tickets/${partnerTicketId}`,
      headers: { 'x-api-key': apiKey }
    });
    expect(partnerLookup.statusCode).toBe(200);
    expect(partnerLookup.json()).toMatchObject({
      ticketId: partnerTicketId,
      code: partnerTicketCode,
      eventId: publishedEventId,
      checkedIn: false
    });

    const missing = await server.app.inject({
      method: 'GET',
      url: '/api/partner/tickets/tkt_does_not_exist',
      headers: { 'x-api-key': apiKey }
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'ticket_not_found' });
  });
});
