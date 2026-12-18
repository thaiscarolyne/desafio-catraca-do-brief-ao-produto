import type pg from 'pg';
import type { AppConfig } from '../../config.js';
import type { SeatOccupancyReader } from '../../context.js';
import { generateId, generateTicketCode } from '../../shared/ids.js';
import { isValidCardNumber, isValidEmail } from '../../shared/validation.js';
import { lockEventForUpdate } from '../events/service.js';
import { resolveGatewayDecision } from './gateway.js';

export type TicketStatus =
  | 'pending'
  | 'confirmed'
  | 'declined'
  | 'cancelled'
  | 'refunded';

export type TicketChannel = 'web' | 'partner';

export interface TicketRecord {
  id: string;
  eventId: string;
  userId: string | null;
  buyerEmail: string;
  code: string;
  priceCents: number;
  status: TicketStatus;
  checkedIn: boolean;
  checkedInAt: Date | null;
  channel: TicketChannel;
  createdAt: Date;
}

export interface UserTicketView {
  id: string;
  eventId: string;
  eventName: string;
  eventStartsAt: Date;
  eventLocation: string;
  code: string;
  status: TicketStatus;
  checkedIn: boolean;
  priceCents: number;
  createdAt: Date;
}

export const pgSeatOccupancyReader: SeatOccupancyReader = {
  async countOccupiedSeats(client: pg.PoolClient, eventId: string): Promise<number> {
    const res = await client.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM tickets
       WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
      [eventId]
    );
    return res.rows[0]?.count ?? 0;
  },

  async countOccupiedSeatsByEventIds(
    pool: pg.Pool,
    eventIds: string[]
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (eventIds.length === 0) return map;
    const res = await pool.query<{ event_id: string; count: number }>(
      `SELECT event_id, COUNT(*)::int AS count
       FROM tickets
       WHERE event_id = ANY($1::text[]) AND status IN ('pending', 'confirmed')
       GROUP BY event_id`,
      [eventIds]
    );
    for (const row of res.rows) {
      map.set(row.event_id, row.count);
    }
    return map;
  }
};

export interface PurchaseTicketInput {
  eventId: string;
  buyerEmail: string;
  cardNumber: string;
  channel: TicketChannel;
  userId: string | null;
}

export type PurchaseTicketResult =
  | {
      ok: true;
      ticket: {
        ticketId: string;
        code: string;
        status: 'pending';
        eventId: string;
        priceCents: number;
      };
    }
  | {
      ok: false;
      code: 'invalid_request' | 'event_not_available' | 'sold_out';
      error: string;
    };

export async function purchaseTicket(
  pool: pg.Pool,
  config: AppConfig,
  input: PurchaseTicketInput
): Promise<PurchaseTicketResult> {
  if (!isValidEmail(input.buyerEmail)) {
    return {
      ok: false,
      code: 'invalid_request',
      error: 'Informe um e-mail válido.'
    };
  }
  if (!isValidCardNumber(input.cardNumber)) {
    return {
      ok: false,
      code: 'invalid_request',
      error: 'O número do cartão deve conter exatamente 16 dígitos.'
    };
  }

  const decision = resolveGatewayDecision(input.cardNumber, config.gateway);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // R07: pessimistic row lock on the event serializes concurrent purchases,
    // capacity/price edits, and cancellations for the same event.
    const event = await lockEventForUpdate(client, input.eventId);
    if (!event || event.status !== 'published') {
      await client.query('ROLLBACK');
      return {
        ok: false,
        code: 'event_not_available',
        error: 'Evento indisponível para compra.'
      };
    }

    const occupied = await pgSeatOccupancyReader.countOccupiedSeats(
      client,
      event.id
    );
    if (occupied >= event.capacity) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        code: 'sold_out',
        error: 'Ingressos esgotados'
      };
    }

    const ticketId = generateId('tkt');
    let code = '';
    let inserted = false;

    for (let attempt = 0; attempt < 5; attempt++) {
      code = generateTicketCode(8);
      await client.query('SAVEPOINT sp_insert_ticket');
      try {
        await client.query(
          `INSERT INTO tickets (id, event_id, user_id, buyer_email, code, price_cents, status, checked_in, channel, card_last4)
           VALUES ($1, $2, $3, $4, $5, $6, 'pending', false, $7, $8)`,
          [
            ticketId,
            event.id,
            input.userId,
            input.buyerEmail.trim().toLowerCase(),
            code,
            event.price_cents, // R03/R12 snapshot
            input.channel,
            decision.last4
          ]
        );
        await client.query('RELEASE SAVEPOINT sp_insert_ticket');
        inserted = true;
        break;
      } catch (err: unknown) {
        await client.query('ROLLBACK TO SAVEPOINT sp_insert_ticket');
        const pgErr = err as { code?: string };
        if (pgErr?.code !== '23505') {
          throw err;
        }
      }
    }

    if (!inserted) {
      await client.query('ROLLBACK');
      throw new Error('Não foi possível gerar código único para o ingresso.');
    }

    const runAt = new Date(Date.now() + decision.delayMs);
    await client.query(
      `INSERT INTO payment_jobs (ticket_id, outcome, run_at)
       VALUES ($1, $2, $3)`,
      [ticketId, decision.outcome, runAt]
    );

    await client.query('COMMIT');
    return {
      ok: true,
      ticket: {
        ticketId,
        code,
        status: 'pending',
        eventId: event.id,
        priceCents: event.price_cents
      }
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function getTicketById(
  pool: pg.Pool,
  ticketId: string
): Promise<TicketRecord | null> {
  const res = await pool.query<{
    id: string;
    event_id: string;
    user_id: string | null;
    buyer_email: string;
    code: string;
    price_cents: number;
    status: TicketStatus;
    checked_in: boolean;
    checked_in_at: Date | null;
    channel: TicketChannel;
    created_at: Date;
  }>(
    `SELECT id, event_id, user_id, buyer_email, code, price_cents, status, checked_in, checked_in_at, channel, created_at
     FROM tickets
     WHERE id = $1`,
    [ticketId]
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    id: row.id,
    eventId: row.event_id,
    userId: row.user_id,
    buyerEmail: row.buyer_email,
    code: row.code,
    priceCents: row.price_cents,
    status: row.status,
    checkedIn: row.checked_in,
    checkedInAt: row.checked_in_at ? new Date(row.checked_in_at) : null,
    channel: row.channel,
    createdAt: new Date(row.created_at)
  };
}

export async function listTicketsByUser(
  pool: pg.Pool,
  userId: string
): Promise<UserTicketView[]> {
  const res = await pool.query<{
    id: string;
    event_id: string;
    event_name: string;
    event_starts_at: Date;
    event_location: string;
    code: string;
    status: TicketStatus;
    checked_in: boolean;
    price_cents: number;
    created_at: Date;
  }>(
    `SELECT
       t.id,
       t.event_id,
       e.name AS event_name,
       e.starts_at AS event_starts_at,
       e.location AS event_location,
       t.code,
       t.status,
       t.checked_in,
       t.price_cents,
       t.created_at
     FROM tickets t
     INNER JOIN events e ON e.id = t.event_id
     WHERE t.user_id = $1
     ORDER BY t.created_at DESC`,
    [userId]
  );
  return res.rows.map((r) => ({
    id: r.id,
    eventId: r.event_id,
    eventName: r.event_name,
    eventStartsAt: new Date(r.event_starts_at),
    eventLocation: r.event_location,
    code: r.code,
    status: r.status,
    checkedIn: r.checked_in,
    priceCents: r.price_cents,
    createdAt: new Date(r.created_at)
  }));
}
