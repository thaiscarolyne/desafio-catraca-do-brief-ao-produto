import type pg from 'pg';

export interface EventDashboard {
  capacity: number;
  status: 'draft' | 'published' | 'cancelled';
  confirmed: number;
  pending: number;
  checkIns: number;
  refunded: number;
  revenueCents: number;
  availableSeats: number;
}

interface DashboardRow {
  capacity: number;
  status: 'draft' | 'published' | 'cancelled';
  confirmed: number;
  pending: number;
  check_ins: number;
  refunded: number;
  revenue_cents: number;
}

export async function getEventDashboard(
  pool: pg.Pool,
  eventId: string
): Promise<EventDashboard | null> {
  // Single aggregate query over events + tickets guarantees all six R12
  // indicators are read from one consistent snapshot.
  const res = await pool.query<DashboardRow>(
    `SELECT
       e.capacity,
       e.status,
       COUNT(t.id) FILTER (WHERE t.status = 'confirmed')::int AS confirmed,
       COUNT(t.id) FILTER (WHERE t.status = 'pending')::int AS pending,
       COUNT(t.id) FILTER (WHERE t.status = 'confirmed' AND t.checked_in = true)::int AS check_ins,
       COUNT(t.id) FILTER (WHERE t.status = 'refunded')::int AS refunded,
       COALESCE(SUM(t.price_cents) FILTER (WHERE t.status = 'confirmed'), 0)::int AS revenue_cents
     FROM events e
     LEFT JOIN tickets t ON t.event_id = e.id
     WHERE e.id = $1
     GROUP BY e.id`,
    [eventId]
  );

  const row = res.rows[0];
  if (!row) return null;

  const occupiedSeats = row.pending + row.confirmed;
  return {
    capacity: row.capacity,
    status: row.status,
    confirmed: row.confirmed,
    pending: row.pending,
    checkIns: row.check_ins,
    refunded: row.refunded,
    revenueCents: row.revenue_cents,
    availableSeats:
      row.status === 'cancelled'
        ? 0
        : Math.max(0, row.capacity - occupiedSeats)
  };
}
