import type pg from 'pg';

export type CheckInRejectionMessage =
  | 'Ingresso inválido para este evento'
  | 'Evento cancelado'
  | 'Ingresso não confirmado'
  | 'Ingresso já utilizado';

export interface PerformCheckInInput {
  eventId: string;
  organizerId: string;
  rawCode: string;
}

export type PerformCheckInResult =
  | { ok: true; message: 'Entrada liberada'; ticketId: string }
  | { ok: false; code: 'not_found' }
  | { ok: false; code: 'rejected'; message: CheckInRejectionMessage };

export async function performCheckIn(
  pool: pg.Pool,
  input: PerformCheckInInput
): Promise<PerformCheckInResult> {
  const code = input.rawCode.trim().toUpperCase();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // R13: ownership check first; never leak data for events of another organizer.
    const eventRes = await client.query<{
      id: string;
      status: 'draft' | 'published' | 'cancelled';
      organizer_id: string;
    }>(
      `SELECT id, status, organizer_id FROM events WHERE id = $1`,
      [input.eventId]
    );
    const event = eventRes.rows[0];
    if (!event || event.organizer_id !== input.organizerId) {
      await client.query('ROLLBACK');
      return { ok: false, code: 'not_found' };
    }

    // R10 item 1: unknown code or code belonging to another event.
    if (!code) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        code: 'rejected',
        message: 'Ingresso inválido para este evento'
      };
    }

    const ticketRes = await client.query<{
      id: string;
      status: string;
      checked_in: boolean;
    }>(
      `SELECT id, status, checked_in
       FROM tickets
       WHERE event_id = $1 AND code = $2
       FOR UPDATE`,
      [event.id, code]
    );
    const ticket = ticketRes.rows[0];
    if (!ticket) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        code: 'rejected',
        message: 'Ingresso inválido para este evento'
      };
    }

    // R10 item 2: cancelled event takes precedence over ticket status checks.
    if (event.status === 'cancelled') {
      await client.query('ROLLBACK');
      return {
        ok: false,
        code: 'rejected',
        message: 'Evento cancelado'
      };
    }

    // R10 item 3: ticket must be confirmed.
    if (ticket.status !== 'confirmed') {
      await client.query('ROLLBACK');
      return {
        ok: false,
        code: 'rejected',
        message: 'Ingresso não confirmado'
      };
    }

    // R10 item 4: already used.
    if (ticket.checked_in) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        code: 'rejected',
        message: 'Ingresso já utilizado'
      };
    }

    // R10 item 5: atomic transition checked_in false -> true.
    const updated = await client.query<{ id: string }>(
      `UPDATE tickets
       SET checked_in = true, checked_in_at = now()
       WHERE id = $1 AND checked_in = false
       RETURNING id`,
      [ticket.id]
    );
    await client.query('COMMIT');

    if (updated.rowCount === 0) {
      return {
        ok: false,
        code: 'rejected',
        message: 'Ingresso já utilizado'
      };
    }
    return { ok: true, message: 'Entrada liberada', ticketId: ticket.id };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
