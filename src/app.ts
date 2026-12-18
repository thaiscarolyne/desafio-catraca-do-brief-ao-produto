import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import Fastify, { type FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { AppConfig } from './config.js';
import {
  defaultSeatOccupancyReader,
  type AppContext
} from './context.js';
import { registerAuthRoutes } from './modules/auth/routes.js';
import { registerCancellationRoutes } from './modules/cancellation/routes.js';
import { registerCheckinRoutes } from './modules/checkin/routes.js';
import { registerDashboardExtension } from './modules/dashboard/extension.js';
import { registerEventRoutes } from './modules/events/routes.js';
import { registerPartnerApiRoutes } from './modules/partner-api/routes.js';
import { registerTicketingRoutes } from './modules/ticketing/routes.js';
import { startPaymentWorker } from './modules/ticketing/worker.js';

export interface BuildAppOptions {
  pool: pg.Pool;
  config: AppConfig;
  logger?: boolean;
  startWorker?: boolean;
}

export async function buildApp(options: BuildAppOptions): Promise<{
  app: FastifyInstance;
  ctx: AppContext;
}> {
  const app = Fastify({ logger: options.logger ?? false });

  await app.register(cookie, {
    secret: options.config.sessionSecret
  });
  await app.register(formbody);

  const ctx: AppContext = {
    pool: options.pool,
    config: options.config,
    seatOccupancyReader: defaultSeatOccupancyReader,
    managementExtensions: [],
    eventPurchaseSlot: null
  };

  app.get('/health', async (_request, reply) => {
    try {
      await ctx.pool.query('SELECT 1');
      return reply.code(200).send({ status: 'ok' });
    } catch {
      return reply.code(503).send({ status: 'error' });
    }
  });

  await registerAuthRoutes(app, ctx);
  await registerEventRoutes(app, ctx);
  await registerTicketingRoutes(app, ctx);
  await registerPartnerApiRoutes(app, ctx);
  await registerCheckinRoutes(app, ctx);
  await registerCancellationRoutes(app, ctx);
  registerDashboardExtension(ctx);

  if (options.startWorker !== false) {
    const worker = startPaymentWorker(
      ctx.pool,
      ctx.config.gateway.workerPollMs
    );
    app.addHook('onClose', async () => {
      await worker.stop();
    });
  }

  return { app, ctx };
}
