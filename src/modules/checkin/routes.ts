import type { FastifyInstance } from 'fastify';
import type {
  AppContext,
  AuthUser,
  ManagementEventSnapshot
} from '../../context.js';
import { escapeHtml } from '../../shared/html.js';
import { getCurrentUser, requireRole } from '../auth/middleware.js';
import { renderManagementExtensions } from '../events/routes.js';
import { getEventForOrganizer } from '../events/service.js';
import {
  renderEventNotFoundPage,
  renderOrganizerEventDetailPage
} from '../events/views.js';
import { performCheckIn } from './service.js';

function renderCheckInPanel(event: ManagementEventSnapshot): string {
  if (event.status === 'cancelled') {
    return `
      <div class="card" id="checkin-panel">
        <h2 style="margin-top:0;">Check-in</h2>
        <div class="alert alert-warn" role="alert"><strong>Evento cancelado</strong></div>
      </div>
    `;
  }

  return `
    <div class="card" id="checkin-panel">
      <h2 style="margin-top:0;">Check-in</h2>
      <p class="muted">Informe o código único do ingresso para liberar a entrada.</p>
      <form method="post" action="/organizer/events/${escapeHtml(event.id)}/check-in">
        <label for="checkin-code">Código do ingresso</label>
        <input
          id="checkin-code"
          name="code"
          type="text"
          placeholder="ABCD2345"
          autocomplete="off"
          required
        />
        <div>
          <button type="submit">Fazer check-in</button>
        </div>
      </form>
    </div>
  `;
}

export async function registerCheckinRoutes(
  app: FastifyInstance,
  ctx: AppContext
): Promise<void> {
  // R10 check-in panel on the organizer management page.
  ctx.managementExtensions.push({
    id: 'checkin',
    order: 20,
    async render(event) {
      return renderCheckInPanel(event);
    }
  });

  const organizerGuard = requireRole(ctx, 'organizer');

  app.post(
    '/organizer/events/:id/check-in',
    { preHandler: organizerGuard },
    async (request, reply) => {
      const user = (await getCurrentUser(request, ctx)) as AuthUser;
      const { id } = request.params as { id: string };
      const body = (request.body ?? {}) as Record<string, unknown>;
      const rawCode = typeof body.code === 'string' ? body.code : '';

      const result = await performCheckIn(ctx.pool, {
        eventId: id,
        organizerId: user.id,
        rawCode
      });

      if (!result.ok && result.code === 'not_found') {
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

      const extensionsHtml = await renderManagementExtensions(
        ctx,
        event,
        request
      );

      if (result.ok) {
        return reply
          .type('text/html; charset=utf-8')
          .send(
            renderOrganizerEventDetailPage(
              user,
              event,
              ctx.config.timezone,
              extensionsHtml,
              undefined,
              result.message
            )
          );
      }

      return reply
        .type('text/html; charset=utf-8')
        .send(
          renderOrganizerEventDetailPage(
            user,
            event,
            ctx.config.timezone,
            extensionsHtml,
            result.message
          )
        );
    }
  );
}
