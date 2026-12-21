import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import type { AppConfig } from './config.js';

export type UserRole = 'participant' | 'organizer';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface SeatOccupancyReader {
  countOccupiedSeats(client: pg.PoolClient, eventId: string): Promise<number>;
  countOccupiedSeatsByEventIds(
    pool: pg.Pool,
    eventIds: string[]
  ): Promise<Map<string, number>>;
}

export interface ManagementEventSnapshot {
  id: string;
  organizerId: string;
  name: string;
  startsAt: Date;
  location: string;
  capacity: number;
  priceCents: number;
  status: 'draft' | 'published' | 'cancelled';
  availableSeats: number;
}

export interface ManagementPanelExtension {
  id: string;
  order: number;
  render(
    event: ManagementEventSnapshot,
    request: FastifyRequest,
    pool: pg.Pool
  ): Promise<string>;
}

export interface EventPurchaseSlot {
  render(
    event: ManagementEventSnapshot,
    user: AuthUser | null,
    request: FastifyRequest
  ): string;
}

export interface AppContext {
  pool: pg.Pool;
  config: AppConfig;
  seatOccupancyReader: SeatOccupancyReader;
  managementExtensions: ManagementPanelExtension[];
  eventPurchaseSlot: EventPurchaseSlot | null;
}

export const defaultSeatOccupancyReader: SeatOccupancyReader = {
  async countOccupiedSeats() {
    return 0;
  },
  async countOccupiedSeatsByEventIds() {
    return new Map<string, number>();
  }
};
