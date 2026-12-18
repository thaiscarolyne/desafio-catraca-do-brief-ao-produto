import type pg from 'pg';
import type { ManagementEventSnapshot, SeatOccupancyReader } from '../../context.js';
import { parseDateTimeInZone, parsePriceBRLToCents } from '../../shared/format.js';
import { generateId } from '../../shared/ids.js';
import { isPositiveInteger } from '../../shared/validation.js';

export type EventStatus = 'draft' | 'published' | 'cancelled';

export interface EventRow {
  id: string;
  organizer_id: string;
  name: string;
  starts_at: Date;
  location: string;
  capacity: number;
  price_cents: number;
  status: EventStatus;
  cancelled_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface EventInput {
  name?: unknown;
  startsAt?: unknown;
  location?: unknown;
  capacity?: unknown;
  price?: unknown;
}

export type ValidationResult =
  | {
      ok: true;
      data: {
        name: string;
        startsAt: Date;
        location: string;
        capacity: number;
        priceCents: number;
      };
    }
  | { ok: false; error: string };

export function validateEventInput(
  input: EventInput,
  timeZone: string,
  now = new Date()
): ValidationResult {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const location = typeof input.location === 'string' ? input.location.trim() : '';
  const startsAt = parseDateTimeInZone(input.startsAt, timeZone);
  const capacity = isPositiveInteger(input.capacity);
  const priceCents = parsePriceBRLToCents(input.price);

  if (!name) {
    return { ok: false, error: 'Informe o nome do evento.' };
  }
  if (!startsAt) {
    return { ok: false, error: 'Informe uma data e hora de início válida.' };
  }
  if (startsAt.getTime() <= now.getTime()) {
    return { ok: false, error: 'A data de início deve estar no futuro.' };
  }
  if (!location) {
    return { ok: false, error: 'Informe o local do evento.' };
  }
  if (capacity === null) {
    return { ok: false, error: 'A lotação deve ser um número inteiro maior ou igual a 1.' };
  }
  if (priceCents === null) {
    return { ok: false, error: 'O preço deve ser um valor maior que zero.' };
  }

  return {
    ok: true,
    data: { name, startsAt, location, capacity, priceCents }
  };
}

function toSnapshot(row: EventRow, occupied: number): ManagementEventSnapshot {
  const availableSeats =
    row.status === 'cancelled' ? 0 : Math.max(0, row.capacity - occupied);
  return {
    id: row.id,
    organizerId: row.organizer_id,
    name: row.name,
    startsAt: new Date(row.starts_at),
    location: row.location,
    capacity: row.capacity,
    priceCents: row.price_cents,
    status: row.status,
    availableSeats
  };
}

export async function lockEventForUpdate(
  client: pg.PoolClient,
  eventId: string
): Promise<EventRow | null> {
  const res = await client.query<EventRow>(
    `SELECT id, organizer_id, name, starts_at, location, capacity, price_cents, status, cancelled_at, created_at, updated_at
     FROM events
     WHERE id = $1
     FOR UPDATE`,
    [eventId]
  );
  return res.rows[0] ?? null;
}

export async function listPublishedEvents(
  pool: pg.Pool,
  occupancyReader: SeatOccupancyReader
): Promise<ManagementEventSnapshot[]> {
  const res = await pool.query<EventRow>(
    `SELECT id, organizer_id, name, starts_at, location, capacity, price_cents, status, cancelled_at, created_at, updated_at
     FROM events
     WHERE status = 'published'
     ORDER BY starts_at ASC, name ASC`
  );
  if (res.rows.length === 0) return [];
  const occupiedMap = await occupancyReader.countOccupiedSeatsByEventIds(
    pool,
    res.rows.map((r) => r.id)
  );
  return res.rows.map((row) => toSnapshot(row, occupiedMap.get(row.id) ?? 0));
}

export async function getPublishedEventById(
  pool: pg.Pool,
  eventId: string,
  occupancyReader: SeatOccupancyReader
): Promise<ManagementEventSnapshot | null> {
  const res = await pool.query<EventRow>(
    `SELECT id, organizer_id, name, starts_at, location, capacity, price_cents, status, cancelled_at, created_at, updated_at
     FROM events
     WHERE id = $1 AND status = 'published'`,
    [eventId]
  );
  const row = res.rows[0];
  if (!row) return null;
  const occupiedMap = await occupancyReader.countOccupiedSeatsByEventIds(pool, [row.id]);
  return toSnapshot(row, occupiedMap.get(row.id) ?? 0);
}

export async function listEventsByOrganizer(
  pool: pg.Pool,
  organizerId: string,
  occupancyReader: SeatOccupancyReader
): Promise<ManagementEventSnapshot[]> {
  const res = await pool.query<EventRow>(
    `SELECT id, organizer_id, name, starts_at, location, capacity, price_cents, status, cancelled_at, created_at, updated_at
     FROM events
     WHERE organizer_id = $1
     ORDER BY created_at DESC`,
    [organizerId]
  );
  if (res.rows.length === 0) return [];
  const occupiedMap = await occupancyReader.countOccupiedSeatsByEventIds(
    pool,
    res.rows.map((r) => r.id)
  );
  return res.rows.map((row) => toSnapshot(row, occupiedMap.get(row.id) ?? 0));
}

export async function getEventForOrganizer(
  pool: pg.Pool,
  eventId: string,
  organizerId: string,
  occupancyReader: SeatOccupancyReader
): Promise<ManagementEventSnapshot | null> {
  const res = await pool.query<EventRow>(
    `SELECT id, organizer_id, name, starts_at, location, capacity, price_cents, status, cancelled_at, created_at, updated_at
     FROM events
     WHERE id = $1 AND organizer_id = $2`,
    [eventId, organizerId]
  );
  const row = res.rows[0];
  if (!row) return null;
  const occupiedMap = await occupancyReader.countOccupiedSeatsByEventIds(pool, [row.id]);
  return toSnapshot(row, occupiedMap.get(row.id) ?? 0);
}

export async function createEvent(
  pool: pg.Pool,
  organizerId: string,
  input: EventInput,
  timeZone: string
): Promise<
  | { ok: true; event: ManagementEventSnapshot }
  | { ok: false; error: string }
> {
  const validated = validateEventInput(input, timeZone);
  if (!validated.ok) return validated;

  const id = generateId('evt');
  const { name, startsAt, location, capacity, priceCents } = validated.data;

  const res = await pool.query<EventRow>(
    `INSERT INTO events (id, organizer_id, name, starts_at, location, capacity, price_cents, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')
     RETURNING id, organizer_id, name, starts_at, location, capacity, price_cents, status, cancelled_at, created_at, updated_at`,
    [id, organizerId, name, startsAt, location, capacity, priceCents]
  );
  return { ok: true, event: toSnapshot(res.rows[0]!, 0) };
}

export async function updateEvent(
  pool: pg.Pool,
  eventId: string,
  organizerId: string,
  input: EventInput,
  timeZone: string,
  occupancyReader: SeatOccupancyReader
): Promise<
  | { ok: true; event: ManagementEventSnapshot }
  | { ok: false; code: 'not_found' | 'cancelled' | 'invalid'; error: string }
> {
  const validated = validateEventInput(input, timeZone);
  if (!validated.ok) {
    return { ok: false, code: 'invalid', error: validated.error };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await lockEventForUpdate(client, eventId);
    if (!existing || existing.organizer_id !== organizerId) {
      await client.query('ROLLBACK');
      return { ok: false, code: 'not_found', error: 'Evento não encontrado.' };
    }
    if (existing.status === 'cancelled') {
      await client.query('ROLLBACK');
      return {
        ok: false,
        code: 'cancelled',
        error: 'Evento cancelado não pode ser editado.'
      };
    }

    const occupied = await occupancyReader.countOccupiedSeats(client, eventId);
    if (validated.data.capacity < occupied) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        code: 'invalid',
        error: `A lotação não pode ser menor que as vagas ocupadas (${occupied}).`
      };
    }

    const res = await client.query<EventRow>(
      `UPDATE events
       SET name = $1, starts_at = $2, location = $3, capacity = $4, price_cents = $5, updated_at = now()
       WHERE id = $6
       RETURNING id, organizer_id, name, starts_at, location, capacity, price_cents, status, cancelled_at, created_at, updated_at`,
      [
        validated.data.name,
        validated.data.startsAt,
        validated.data.location,
        validated.data.capacity,
        validated.data.priceCents,
        eventId
      ]
    );
    await client.query('COMMIT');
    return { ok: true, event: toSnapshot(res.rows[0]!, occupied) };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function publishEvent(
  pool: pg.Pool,
  eventId: string,
  organizerId: string,
  occupancyReader: SeatOccupancyReader
): Promise<
  | { ok: true; event: ManagementEventSnapshot }
  | { ok: false; code: 'not_found' | 'cancelled'; error: string }
> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await lockEventForUpdate(client, eventId);
    if (!existing || existing.organizer_id !== organizerId) {
      await client.query('ROLLBACK');
      return { ok: false, code: 'not_found', error: 'Evento não encontrado.' };
    }
    if (existing.status === 'cancelled') {
      await client.query('ROLLBACK');
      return {
        ok: false,
        code: 'cancelled',
        error: 'Evento cancelado não pode ser republicado.'
      };
    }

    const res = await client.query<EventRow>(
      `UPDATE events
       SET status = 'published', updated_at = now()
       WHERE id = $1
       RETURNING id, organizer_id, name, starts_at, location, capacity, price_cents, status, cancelled_at, created_at, updated_at`,
      [eventId]
    );
    const occupied = await occupancyReader.countOccupiedSeats(client, eventId);
    await client.query('COMMIT');
    return { ok: true, event: toSnapshot(res.rows[0]!, occupied) };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
