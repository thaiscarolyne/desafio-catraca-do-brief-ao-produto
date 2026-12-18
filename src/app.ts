import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import Fastify, { type FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { AppConfig } from './config.js';
import {
  defaultSeatOccupancyReader,
  type AppContext
} from './context.js';
import { requireRole, getCurrentUser } from './modules/auth/middleware.js';
import { registerAuthRoutes } from './modules/auth/routes.js';
import { renderLayout } from './shared/html.js';

export interface BuildAppOptions {
  pool: pg.Pool;
  config: AppConfig;
  logger?: boolean;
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

  // Placeholder routes for F01 standalone verification; replaced by F02
  if (!app.hasRoute({ method: 'GET', url: '/' })) {
    app.get('/', async (request, reply) => {
      const user = await getCurrentUser(request, ctx);
      return reply.type('text/html; charset=utf-8').send(
        renderLayout({
          title: 'Vitrine',
          user,
          body: `
            <div class="card">
              <h1>Eventos na Catraca</h1>
              <p class="muted">Nenhum evento publicado no momento.</p>
            </div>
          `
        })
      );
    });
  }

  if (!app.hasRoute({ method: 'GET', url: '/organizer/events' })) {
    app.get(
      '/organizer/events',
      { preHandler: requireRole(ctx, 'organizer') },
      async (request, reply) => {
        const user = await getCurrentUser(request, ctx);
        return reply.type('text/html; charset=utf-8').send(
          renderLayout({
            title: 'Área do Organizador',
            user,
            body: `
              <div class="card">
                <h1>Área do Organizador</h1>
                <p>Módulo de eventos será habilitado na próxima wave.</p>
              </div>
            `
          })
        );
      }
    );
  }

  return { app, ctx };
}
