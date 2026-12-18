import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppContext, AuthUser, ManagementEventSnapshot } from '../../context.js';
import { getCurrentUser, requireRole } from '../auth/middleware.js';
import {
  createEvent,
  getEventForOrganizer,
  getPublishedEventById,
  listEventsByOrganizer,
  listPublishedEvents,
  publishEvent,
  updateEvent
} from './service.js';
import {
  renderEventDetailPage,
  renderEventNotFoundPage,
  renderOrganizerEventDetailPage,
  renderOrganizerEventsPage,
  renderVitrinePage
} from './views.js';

export async function renderManagementExtensions(
  ctx: AppContext,
  event: ManagementEventSnapshot,
  request: FastifyRequest
): Promise<string[]> {
  const ordered = [...ctx.managementExtensions].sort((a, b) => a.order - b.order);
  const parts: string[] = [];
  for (const ext of ordered) {
    parts.push(await ext.render(event, request, ctx.pool));
  }
  return parts;
}

export async function registerEventRoutes(
  app: FastifyInstance,
  ctx: AppContext
): Promise<void> {
  app.get('/', async (request, reply) => {
    const user = await getCurrentUser(request, ctx);
    const events = await listPublishedEvents(ctx.pool, ctx.seatOccupancyReader);
    return reply
      .type('text/html; charset=utf-8')
      .send(renderVitrinePage(user, events, ctx.config.timezone));
  });

  app.get('/events/:id', async (request, reply) => {
    const user = await getCurrentUser(request, ctx);
    const { id } = request.params as { id: string };
    const event = await getPublishedEventById(
      ctx.pool,
      id,
      ctx.seatOccupancyReader
    );
    if (!event) {
      return reply
        .code(404)
        .type('text/html; charset=utf-8')
        .send(renderEventNotFoundPage(user));
    }
    const query = (request.query ?? {}) as { error?: string; success?: string };
    const purchaseHtml = ctx.eventPurchaseSlot
      ? ctx.eventPurchaseSlot.render(event, user, request)
      : event.availableSeats <= 0
        ? `<div class="card"><p><strong>Ingressos esgotados</strong></p></div>`
        : '';

    return reply
      .type('text/html; charset=utf-8')
      .send(
        renderEventDetailPage(
          user,
          event,
          ctx.config.timezone,
          purchaseHtml,
          query.error,
          query.success
        )
      );
  });

  const organizerGuard = requireRole(ctx, 'organizer');

  app.get('/organizer/events', { preHandler: organizerGuard }, async (request, reply) => {
    const user = (await getCurrentUser(request, ctx)) as AuthUser;
    const events = await listEventsByOrganizer(
      ctx.pool,
      user.id,
      ctx.seatOccupancyReader
    );
    return reply
      .type('text/html; charset=utf-8')
      .send(renderOrganizerEventsPage(user, events, ctx.config.timezone));
  });

  app.post('/organizer/events', { preHandler: organizerGuard }, async (request, reply) => {
    const user = (await getCurrentUser(request, ctx)) as AuthUser;
    const body = (request.body ?? {}) as Record<string, unknown>;
    const result = await createEvent(
      ctx.pool,
      user.id,
      {
        name: body.name,
        startsAt: body.startsAt,
        location: body.location,
        capacity: body.capacity,
        price: body.price
      },
      ctx.config.timezone
    );

    if (!result.ok) {
      const events = await listEventsByOrganizer(
        ctx.pool,
        user.id,
        ctx.seatOccupancyReader
      );
      return reply
        .code(400)
        .type('text/html; charset=utf-8')
        .send(
          renderOrganizerEventsPage(
            user,
            events,
            ctx.config.timezone,
            {
              name: typeof body.name === 'string' ? body.name : '',
              startsAt: typeof body.startsAt === 'string' ? body.startsAt : '',
              location: typeof body.location === 'string' ? body.location : '',
              capacity: typeof body.capacity === 'string' ? body.capacity : '',
              price: typeof body.price === 'string' ? body.price : ''
            },
            result.error
          )
        );
    }

    return reply.redirect(`/organizer/events/${result.event.id}`);
  });

  app.get('/organizer/events/:id', { preHandler: organizerGuard }, async (request, reply) => {
    const user = (await getCurrentUser(request, ctx)) as AuthUser;
    const { id } = request.params as { id: string };
    const event = await getEventForOrganizer(
      ctx.pool,
      id,
      user.id,
      ctx.seatOccupancyReader
    );
    if (!event) {
      return reply
        .code(404)
        .type('text/html; charset=utf-8')
        .send(renderEventNotFoundPage(user));
    }

    const query = (request.query ?? {}) as { error?: string; success?: string };
    const extensionsHtml = await renderManagementExtensions(ctx, event, request);
    return reply
      .type('text/html; charset=utf-8')
      .send(
        renderOrganizerEventDetailPage(
          user,
          event,
          ctx.config.timezone,
          extensionsHtml,
          query.error,
          query.success
        )
      );
  });

  app.post('/organizer/events/:id/edit', { preHandler: organizerGuard }, async (request, reply) => {
    const user = (await getCurrentUser(request, ctx)) as AuthUser;
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as Record<string, unknown>;
    const result = await updateEvent(
      ctx.pool,
      id,
      user.id,
      {
        name: body.name,
        startsAt: body.startsAt,
        location: body.location,
        capacity: body.capacity,
        price: body.price
      },
      ctx.config.timezone,
      ctx.seatOccupancyReader
    );

    if (!result.ok) {
      if (result.code === 'not_found') {
        return reply
          .code(404)
          .type('text/html; charset=utf-8')
          .send(renderEventNotFoundPage(user));
      }
      const event = await getEventForOrganizer(
        ctx.pool,
        id,
        user.id,
        ctx.seatOccupancyReader
      );
      if (!event) {
        return reply
          .code(404)
          .type('text/html; charset=utf-8')
          .send(renderEventNotFoundPage(user));
      }
      const extensionsHtml = await renderManagementExtensions(ctx, event, request);
      const statusCode = result.code === 'cancelled' ? 409 : 400;
      return reply
        .code(statusCode)
        .type('text/html; charset=utf-8')
        .send(
          renderOrganizerEventDetailPage(
            user,
            event,
            ctx.config.timezone,
            extensionsHtml,
            result.error
          )
        );
    }

    const extensionsHtml = await renderManagementExtensions(ctx, result.event, request);
    return reply
      .type('text/html; charset=utf-8')
      .send(
        renderOrganizerEventDetailPage(
          user,
          result.event,
          ctx.config.timezone,
          extensionsHtml,
          undefined,
          'Evento atualizado com sucesso.'
        )
      );
  });

  app.post('/organizer/events/:id/publish', { preHandler: organizerGuard }, async (request, reply) => {
    const user = (await getCurrentUser(request, ctx)) as AuthUser;
    const { id } = request.params as { id: string };
    const result = await publishEvent(
      ctx.pool,
      id,
      user.id,
      ctx.seatOccupancyReader
    );

    if (!result.ok) {
      if (result.code === 'not_found') {
        return reply
          .code(404)
          .type('text/html; charset=utf-8')
          .send(renderEventNotFoundPage(user));
      }
      const event = await getEventForOrganizer(
        ctx.pool,
        id,
        user.id,
        ctx.seatOccupancyReader
      );
      if (!event) {
        return reply
          .code(404)
          .type('text/html; charset=utf-8')
          .send(renderEventNotFoundPage(user));
      }
      const extensionsHtml = await renderManagementExtensions(ctx, event, request);
      return reply
        .code(409)
        .type('text/html; charset=utf-8')
        .send(
          renderOrganizerEventDetailPage(
            user,
            event,
            ctx.config.timezone,
            extensionsHtml,
            result.error
          )
        );
    }

    return reply.redirect(
      `/organizer/events/${id}?success=${encodeURIComponent('Evento publicado com sucesso.')}`
    );
  });
}
