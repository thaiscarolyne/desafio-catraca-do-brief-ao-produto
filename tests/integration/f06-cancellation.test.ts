import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cancelEvent } from '../../src/modules/cancellation/service.js';
import {
  createEvent,
  getPublishedEventById,
  listEventsByOrganizer,
  publishEvent
} from '../../src/modules/events/service.js';
import { getTicketById, purchaseTicket } from '../../src/modules/ticketing/service.js';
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
    const ticket = await getTicketById(pool, ticketId);
    if (ticket && ticket.status === expected) return ticket.status;
    await new Promise((r) => setTimeout(r, 60));
  }
  const ticket = await getTicketById(pool, ticketId);
  return ticket?.status ?? 'missing';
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

describe('F06 event cancellation integration (R11, R13)', () => {
  let server: Awaited<ReturnType<typeof createTestServer>>;
  let orgACookie: string;
  let orgBCookie: string;
  let partCookie: string;

  async function createPublishedEvent(
    name: string,
    capacity = 10,
    price = '100,00'
  ): Promise<string> {
    const ev = await createEvent(
      server.pool,
      'usr_org_a',
      {
        name,
        startsAt: futureDate(30),
        location: 'Teatro Central',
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
    buyerEmail = 'cancel@example.com'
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

  async function postCancel(
    eventId: string,
    cookie: string
  ): Promise<{ statusCode: number; location?: string; body: string }> {
    const res = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/cancel`,
      headers: { cookie }
    });
    return {
      statusCode: res.statusCode,
      location: res.headers.location as string | undefined,
      body: res.body
    };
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

  it('C-F06-01 & C-F06-04: cancel transitions event, refunds confirmed, cancels pending, and zeroes available seats', async () => {
    const eventId = await createPublishedEvent('F06 Show Principal', 5, '120,00');

    const confirmed = await buyTicket(eventId, '4000000000000001', 'confirmed@example.com');
    expect(await waitForStatus(server.pool, confirmed.ticketId, 'confirmed')).toBe(
      'confirmed'
    );
    const slowConfirm = await buyTicket(eventId, '4000000000000003', 'slow-confirm@example.com');
    const slowDecline = await buyTicket(eventId, '4000000000000004', 'slow-decline@example.com');
    expect(slowConfirm.ticketId).toMatch(/^tkt_/);
    expect(slowDecline.ticketId).toMatch(/^tkt_/);

    const startedAt = Date.now();
    const res = await postCancel(eventId, orgACookie);
    const elapsedMs = Date.now() - startedAt;
    expect(res.statusCode).toBe(302);
    expect(elapsedMs).toBeLessThan(10000);

    const eventRow = await server.pool.query<{
      status: string;
      cancelled_at: Date | null;
    }>(`SELECT status, cancelled_at FROM events WHERE id = $1`, [eventId]);
    expect(eventRow.rows[0]?.status).toBe('cancelled');
    expect(eventRow.rows[0]?.cancelled_at).not.toBeNull();

    expect((await getTicketById(server.pool, confirmed.ticketId))?.status).toBe(
      'refunded'
    );
    expect((await getTicketById(server.pool, slowConfirm.ticketId))?.status).toBe(
      'cancelled'
    );
    expect((await getTicketById(server.pool, slowDecline.ticketId))?.status).toBe(
      'cancelled'
    );

    const orgEvents = await listEventsByOrganizer(
      server.pool,
      'usr_org_a',
      server.ctx.seatOccupancyReader
    );
    const snapshot = orgEvents.find((e) => e.id === eventId);
    expect(snapshot?.availableSeats).toBe(0);
    expect(
      await getPublishedEventById(
        server.pool,
        eventId,
        server.ctx.seatOccupancyReader
      )
    ).toBeNull();

    // C-F06-02: wait for the slow gateway jobs to be processed; statuses must not change.
    expect(await waitForJobProcessed(server.pool, slowConfirm.ticketId)).toBe(true);
    expect(await waitForJobProcessed(server.pool, slowDecline.ticketId)).toBe(true);

    expect((await getTicketById(server.pool, confirmed.ticketId))?.status).toBe(
      'refunded'
    );
    expect((await getTicketById(server.pool, slowConfirm.ticketId))?.status).toBe(
      'cancelled'
    );
    expect((await getTicketById(server.pool, slowDecline.ticketId))?.status).toBe(
      'cancelled'
    );
  });

  it('C-F06-03: cancelled event leaves vitrine, 404s publicly, and blocks edit/publish/purchase', async () => {
    const eventId = await createPublishedEvent('F06 Vitrine Sumiu', 4, '80,00');
    const cancelRes = await postCancel(eventId, orgACookie);
    expect(cancelRes.statusCode).toBe(302);

    const vitrine = await server.app.inject({ method: 'GET', url: '/' });
    expect(vitrine.statusCode).toBe(200);
    expect(vitrine.body).not.toContain('F06 Vitrine Sumiu');

    const publicDetail = await server.app.inject({
      method: 'GET',
      url: `/events/${eventId}`
    });
    expect(publicDetail.statusCode).toBe(404);

    const management = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`,
      headers: { cookie: orgACookie }
    });
    expect(management.statusCode).toBe(200);
    expect(management.body).toContain('Evento cancelado');
    expect(management.body).not.toContain(`action="/organizer/events/${eventId}/edit"`);
    expect(management.body).not.toContain(`action="/organizer/events/${eventId}/publish"`);
    expect(management.body).not.toContain(`action="/organizer/events/${eventId}/cancel"`);

    const edit = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/edit`,
      headers: {
        cookie: orgACookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({
        name: 'Tentativa Edicao',
        startsAt: futureDate(30),
        location: 'Outro Local',
        capacity: '4',
        price: '80,00'
      }).toString()
    });
    expect(edit.statusCode).toBe(409);

    const publish = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/publish`,
      headers: { cookie: orgACookie }
    });
    expect(publish.statusCode).toBe(409);

    const buy = await server.app.inject({
      method: 'POST',
      url: `/events/${eventId}/purchase`,
      headers: {
        cookie: partCookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({ cardNumber: '4000000000000001' }).toString()
    });
    expect(buy.statusCode).toBe(404);

    const row = await server.pool.query<{ status: string; name: string }>(
      `SELECT status, name FROM events WHERE id = $1`,
      [eventId]
    );
    expect(row.rows[0]?.status).toBe('cancelled');
    expect(row.rows[0]?.name).toBe('F06 Vitrine Sumiu');
  });

  it('C-F06-05: organizer B cannot cancel organizer A event and sees no data', async () => {
    const eventId = await createPublishedEvent('F06 Isolado A', 3, '90,00');

    const orgB = await postCancel(eventId, orgBCookie);
    expect(orgB.statusCode).toBe(404);
    expect(orgB.body).not.toContain('F06 Isolado A');

    const participant = await postCancel(eventId, partCookie);
    expect(participant.statusCode).toBe(403);

    const visitor = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/cancel`
    });
    expect(visitor.statusCode).toBe(302);
    expect(visitor.headers.location).toBe('/login');

    const row = await server.pool.query<{ status: string }>(
      `SELECT status FROM events WHERE id = $1`,
      [eventId]
    );
    expect(row.rows[0]?.status).toBe('published');
  });

  it('C-F06-06: draft and already cancelled events cannot be cancelled', async () => {
    const draft = await createEvent(
      server.pool,
      'usr_org_a',
      {
        name: 'F06 Rascunho',
        startsAt: futureDate(30),
        location: 'Sala F06',
        capacity: '2',
        price: '50,00'
      },
      server.config.timezone
    );
    if (!draft.ok) throw new Error(draft.error);
    const draftId = draft.event.id;

    const draftCancel = await postCancel(draftId, orgACookie);
    expect(draftCancel.statusCode).toBe(409);
    const draftRow = await server.pool.query<{
      status: string;
      cancelled_at: Date | null;
    }>(`SELECT status, cancelled_at FROM events WHERE id = $1`, [draftId]);
    expect(draftRow.rows[0]?.status).toBe('draft');
    expect(draftRow.rows[0]?.cancelled_at).toBeNull();

    const directDraft = await cancelEvent(server.pool, {
      eventId: draftId,
      organizerId: 'usr_org_a'
    });
    expect(directDraft).toMatchObject({ ok: false, code: 'event_not_cancellable' });

    const eventId = await createPublishedEvent('F06 Ja Cancelado', 2, '60,00');
    const ticket = await buyTicket(eventId, '4000000000000001', 'twice@example.com');
    expect(await waitForStatus(server.pool, ticket.ticketId, 'confirmed')).toBe(
      'confirmed'
    );
    expect((await postCancel(eventId, orgACookie)).statusCode).toBe(302);

    const secondCancel = await postCancel(eventId, orgACookie);
    expect(secondCancel.statusCode).toBe(409);

    const row = await server.pool.query<{ status: string; cancelled_at: Date | null }>(
      `SELECT status, cancelled_at FROM events WHERE id = $1`,
      [eventId]
    );
    expect(row.rows[0]?.status).toBe('cancelled');
    expect(row.rows[0]?.cancelled_at).not.toBeNull();
    expect((await getTicketById(server.pool, ticket.ticketId))?.status).toBe('refunded');
    expect(
      await cancelEvent(server.pool, { eventId, organizerId: 'usr_org_a' })
    ).toMatchObject({ ok: false, code: 'event_not_cancellable' });
  });
});
