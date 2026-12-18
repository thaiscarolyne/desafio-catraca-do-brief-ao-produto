import type pg from 'pg';
import type { GatewayOutcome } from './gateway.js';

export async function processDuePaymentJobs(
  pool: pg.Pool,
  batchSize = 50
): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const due = await client.query<{
      id: string;
      ticket_id: string;
      outcome: GatewayOutcome;
    }>(
      `SELECT id, ticket_id, outcome
       FROM payment_jobs
       WHERE processed_at IS NULL AND run_at <= now()
       ORDER BY run_at ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [batchSize]
    );

    for (const job of due.rows) {
      // R11 safety: only transition tickets that are still pending AND whose event is still published.
      await client.query(
        `UPDATE tickets t
         SET status = $1, gateway_responded_at = now()
         FROM events e
         WHERE t.id = $2
           AND t.event_id = e.id
           AND t.status = 'pending'
           AND e.status = 'published'`,
        [job.outcome, job.ticket_id]
      );

      // Always mark the job processed so cancelled/refunded tickets are never retried or overwritten.
      await client.query(
        `UPDATE payment_jobs SET processed_at = now() WHERE id = $1`,
        [job.id]
      );
    }

    await client.query('COMMIT');
    return due.rows.length;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export interface PaymentWorkerHandle {
  stop(): Promise<void>;
}

export function startPaymentWorker(
  pool: pg.Pool,
  pollMs: number
): PaymentWorkerHandle {
  let stopped = false;
  let running = false;
  let timer: NodeJS.Timeout | null = null;
  let inFlight: Promise<void> | null = null;

  const tick = async () => {
    if (stopped || running) return;
    running = true;
    try {
      await processDuePaymentJobs(pool);
    } catch (err) {
      if (!stopped) {
        console.error('Erro no worker de pagamento:', err);
      }
    } finally {
      running = false;
      inFlight = null;
    }
  };

  timer = setInterval(() => {
    if (!running && !stopped) {
      inFlight = tick();
    }
  }, Math.max(50, pollMs));

  return {
    async stop() {
      stopped = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      if (inFlight) {
        await inFlight;
      }
    }
  };
}
