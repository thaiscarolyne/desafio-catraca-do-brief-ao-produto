import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEvent, publishEvent } from '../../src/modules/events/service.js';
import { purchaseTicket } from '../../src/modules/ticketing/service.js';
import { createTestServer } from '../helpers/test-app.js';

function futureDate(days = 30): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T20:00`;
}

describe('F03 concurrency (R07) oversell prevention', () => {
  let server: Awaited<ReturnType<typeof createTestServer>>;

  beforeAll(async () => {
    server = await createTestServer();
  });

  afterAll(async () => {
    await server.close();
  });

  it('C-F03-09: 3 rounds of 30 simultaneous purchases on capacity 5 allow exactly 5 each', async () => {
    for (let round = 1; round <= 3; round++) {
      const ev = await createEvent(
        server.pool,
        'usr_org_a',
        {
          name: `Carga F03 #${round}`,
          startsAt: futureDate(30 + round),
          location: 'Arena Teste',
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
          purchaseTicket(server.pool, server.config, {
            eventId: ev.event.id,
            buyerEmail: `carga-${round}-${i}@example.com`,
            cardNumber: '4000000000000001',
            channel: 'partner',
            userId: null
          })
        )
      );

      const accepted = results.filter((r) => r.ok);
      const soldOut = results.filter((r) => !r.ok && r.code === 'sold_out');

      expect(accepted).toHaveLength(5);
      expect(soldOut).toHaveLength(25);

      const countRes = await server.pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
        [ev.event.id]
      );
      expect(countRes.rows[0]?.count).toBe(5);
    }
  });
});
