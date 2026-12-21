import type pg from 'pg';
import { lockEventForUpdate } from '../events/service.js';

export interface CancelEventInput {
  eventId: string;
  organizerId: string;
}

export type CancelEventResult =
  | { ok: true; refundedCount: number; cancelledCount: number }
  | { ok: false; code: 'not_found' }
  | { ok: false; code: 'event_not_cancellable'; error: string };

export async function cancelEvent(
  pool: pg.Pool,
  input: CancelEventInput
): Promise<CancelEventResult> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // R07/R11: the event row lock serializes cancellation with purchases,
    // edits, and other cancellations of the same event.
    const event = await lockEventForUpdate(client, input.eventId);
    if (!event || event.organizer_id !== input.organizerId) {
      await client.query('ROLLBACK');
      return { ok: false, code: 'not_found' };
    }

    if (event.status !== 'published') {
      await client.query('ROLLBACK');
      return {
        ok: false,
        code: 'event_not_cancellable',
        error:
          event.status === 'cancelled'
            ? 'Evento já está cancelado.'
            : 'Apenas eventos publicados podem ser cancelados.'
      };
    }

    await client.query(
      `UPDATE events
       SET status = 'cancelled', cancelled_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'published'`,
      [event.id]
    );

    const refunded = await client.query(
      `UPDATE tickets
       SET status = 'refunded'
       WHERE event_id = $1 AND status = 'confirmed'`,
      [event.id]
    );

    const cancelled = await client.query(
      `UPDATE tickets
       SET status = 'cancelled'
       WHERE event_id = $1 AND status = 'pending'`,
      [event.id]
    );

    await client.query('COMMIT');
    return {
      ok: true,
      refundedCount: refunded.rowCount ?? 0,
      cancelledCount: cancelled.rowCount ?? 0
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
