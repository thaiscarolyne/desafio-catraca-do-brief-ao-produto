import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEvent, publishEvent } from '../../src/modules/events/service.js';
import { createTestServer } from '../helpers/test-app.js';

function futureDate(days = 30): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T20:00`;
}

describe('F04 partner API concurrency (R07) oversell prevention', () => {
  let server: Awaited<ReturnType<typeof createTestServer>>;

  beforeAll(async () => {
    server = await createTestServer();
  });

  afterAll(async () => {
    await server.close();
  });

  it('C-F04-07: two independent rounds of 30 simultaneous HTTP purchases on capacity 5 allow exactly 5 each', async () => {
    const apiKey = server.config.partnerApiKey;

    for (let round = 1; round <= 2; round++) {
      const ev = await createEvent(
        server.pool,
        'usr_org_a',
        {
          name: `Carga Parceiro F04 #${round}`,
          startsAt: futureDate(30 + round),
          location: 'Arena Parceiro',
          capacity: '5',
          price: '10,00'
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

      const results = await Promise.all(
        Array.from({ length: 30 }, (_, i) =>
          server.app.inject({
            method: 'POST',
            url: `/api/partner/events/${ev.event.id}/purchases`,
            headers: { 'x-api-key': apiKey },
            payload: {
              buyerEmail: `carga-parceiro-${round}-${i}@example.com`,
              cardNumber: '4000000000000001'
            }
          })
        )
      );

      const accepted = results.filter((r) => r.statusCode === 202);
      const soldOut = results.filter((r) => r.statusCode === 409);

      expect(accepted).toHaveLength(5);
      expect(soldOut).toHaveLength(25);
      for (const res of accepted) {
        const body = res.json() as { ticketId: string; code: string; status: string };
        expect(body.ticketId).toMatch(/^tkt_/);
        expect(body.code).toHaveLength(8);
        expect(body.status).toBe('pending');
      }
      for (const res of soldOut) {
        expect(res.json()).toEqual({ error: 'sold_out' });
      }

      const countRes = await server.pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
        [ev.event.id]
      );
      expect(countRes.rows[0]?.count).toBe(5);
    }
  });
});
