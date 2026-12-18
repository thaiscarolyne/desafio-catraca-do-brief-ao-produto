import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestServer, loginAs } from '../helpers/test-app.js';

function futureIsoLocal(daysAhead = 30): string {
  const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T20:00`;
}

function pastIsoLocal(): string {
  const d = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T20:00`;
}

describe('F02 events & organizer management integration', () => {
  let server: Awaited<ReturnType<typeof createTestServer>>;
  let orgACookie: string;
  let orgBCookie: string;
  let partCookie: string;
  let eventId: string;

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

  it('C-F02-01: event starts as draft and is hidden from vitrine', async () => {
    const res = await server.app.inject({
      method: 'POST',
      url: '/organizer/events',
      headers: {
        cookie: orgACookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({
        name: 'Jazz no Porão',
        startsAt: futureIsoLocal(30),
        location: 'Porão do Centro',
        capacity: '2',
        price: '100,00'
      }).toString()
    });
    expect(res.statusCode).toBe(302);
    const location = String(res.headers.location);
    expect(location).toMatch(/^\/organizer\/events\/evt_/);
    eventId = location.split('/').pop()!;

    const orgList = await server.app.inject({
      method: 'GET',
      url: '/organizer/events',
      headers: { cookie: orgACookie }
    });
    expect(orgList.body).toContain('Jazz no Porão');
    expect(orgList.body).toContain('rascunho');

    const vitrine = await server.app.inject({ method: 'GET', url: '/' });
    expect(vitrine.statusCode).toBe(200);
    expect(vitrine.body).not.toContain('Jazz no Porão');
  });

  it('C-F02-02 & C-F02-03: rejects past start date and invalid fields', async () => {
    const past = await server.app.inject({
      method: 'POST',
      url: '/organizer/events',
      headers: {
        cookie: orgACookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({
        name: 'Show no Passado',
        startsAt: pastIsoLocal(),
        location: 'Rua A',
        capacity: '10',
        price: '50,00'
      }).toString()
    });
    expect(past.statusCode).toBe(400);
    expect(past.body).toContain('futuro');

    const badCap = await server.app.inject({
      method: 'POST',
      url: '/organizer/events',
      headers: {
        cookie: orgACookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({
        name: 'Sem Lotação',
        startsAt: futureIsoLocal(10),
        location: 'Rua B',
        capacity: '0',
        price: '50,00'
      }).toString()
    });
    expect(badCap.statusCode).toBe(400);

    const badPrice = await server.app.inject({
      method: 'POST',
      url: '/organizer/events',
      headers: {
        cookie: orgACookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({
        name: 'Grátis',
        startsAt: futureIsoLocal(10),
        location: 'Rua C',
        capacity: '5',
        price: '0'
      }).toString()
    });
    expect(badPrice.statusCode).toBe(400);
  });

  it('C-F02-04: publishing exposes event on vitrine', async () => {
    const pub = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/publish`,
      headers: { cookie: orgACookie }
    });
    expect(pub.statusCode).toBe(302);

    const vitrine = await server.app.inject({ method: 'GET', url: '/' });
    expect(vitrine.body).toContain('Jazz no Porão');
    expect(vitrine.body).toContain('R$ 100,00');
    expect(vitrine.body).toContain('2 vaga(s) disponível(is)');
  });

  it('C-F02-05 & C-F02-06: allows raising capacity/changing price, rejects lowering below occupied', async () => {
    const originalReader = server.ctx.seatOccupancyReader;
    server.ctx.seatOccupancyReader = {
      async countOccupiedSeats() {
        return 2;
      },
      async countOccupiedSeatsByEventIds(_pool, ids) {
        return new Map(ids.map((id) => [id, 2]));
      }
    };

    try {
      const lower = await server.app.inject({
        method: 'POST',
        url: `/organizer/events/${eventId}/edit`,
        headers: {
          cookie: orgACookie,
          'content-type': 'application/x-www-form-urlencoded'
        },
        payload: new URLSearchParams({
          name: 'Jazz no Porão',
          startsAt: futureIsoLocal(30),
          location: 'Porão do Centro',
          capacity: '1',
          price: '150,00'
        }).toString()
      });
      expect(lower.statusCode).toBe(400);
      expect(lower.body).toContain('vagas ocupadas');

      const raise = await server.app.inject({
        method: 'POST',
        url: `/organizer/events/${eventId}/edit`,
        headers: {
          cookie: orgACookie,
          'content-type': 'application/x-www-form-urlencoded'
        },
        payload: new URLSearchParams({
          name: 'Jazz no Porão',
          startsAt: futureIsoLocal(30),
          location: 'Porão do Centro',
          capacity: '3',
          price: '150,00'
        }).toString()
      });
      expect(raise.statusCode).toBe(200);
      expect(raise.body).toContain('R$ 150,00');
    } finally {
      server.ctx.seatOccupancyReader = originalReader;
    }
  });

  it('C-F02-07: enforces strict isolation for organizer B, participant, and visitor', async () => {
    const orgBList = await server.app.inject({
      method: 'GET',
      url: '/organizer/events',
      headers: { cookie: orgBCookie }
    });
    expect(orgBList.statusCode).toBe(200);
    expect(orgBList.body).not.toContain('Jazz no Porão');

    const orgBDirect = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`,
      headers: { cookie: orgBCookie }
    });
    expect(orgBDirect.statusCode).toBe(404);
    expect(orgBDirect.body).not.toContain('Jazz no Porão');
    expect(orgBDirect.body).not.toContain('Porão do Centro');

    const orgBEdit = await server.app.inject({
      method: 'POST',
      url: `/organizer/events/${eventId}/edit`,
      headers: {
        cookie: orgBCookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      payload: new URLSearchParams({
        name: 'Invadido',
        startsAt: futureIsoLocal(30),
        location: 'X',
        capacity: '10',
        price: '10,00'
      }).toString()
    });
    expect(orgBEdit.statusCode).toBe(404);

    const participant = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`,
      headers: { cookie: partCookie }
    });
    expect(participant.statusCode).toBe(403);
    expect(participant.body).not.toContain('Jazz no Porão');

    const visitor = await server.app.inject({
      method: 'GET',
      url: `/organizer/events/${eventId}`
    });
    expect(visitor.statusCode).toBe(302);
    expect(visitor.headers.location).toBe('/login');
  });
});
