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
import { cancelEvent } from './service.js';

function renderCancellationPanel(event: ManagementEventSnapshot): string {
  if (event.status === 'cancelled') {
    return `
      <div class="card" id="cancellation-panel">
        <div class="alert alert-error" role="alert" style="margin-bottom:0;">
          <strong>Evento cancelado</strong>
        </div>
      </div>
    `;
  }

  if (event.status !== 'published') {
    return '';
  }

  return `
    <div class="card" id="cancellation-panel">
      <h2 style="margin-top:0;">Cancelar evento</h2>
      <p class="muted">
        O cancelamento é irreversível: o evento sai da vitrine, ingressos
        confirmados são estornados, ingressos pendentes são cancelados e o
        evento não pode mais ser editado nem republicado.
      </p>
      <form method="post" action="/organizer/events/${escapeHtml(event.id)}/cancel">
        <button type="submit" class="btn-danger">Cancelar evento</button>
      </form>
    </div>
  `;
}

export async function registerCancellationRoutes(
  app: FastifyInstance,
  ctx: AppContext
): Promise<void> {
  // R11 cancellation panel on the organizer management page.
  ctx.managementExtensions.push({
    id: 'cancellation',
    order: 30,
    async render(event) {
      return renderCancellationPanel(event);
    }
  });

  const organizerGuard = requireRole(ctx, 'organizer');

  app.post(
    '/organizer/events/:id/cancel',
    { preHandler: organizerGuard },
    async (request, reply) => {
      const user = (await getCurrentUser(request, ctx)) as AuthUser;
      const { id } = request.params as { id: string };

      const result = await cancelEvent(ctx.pool, {
        eventId: id,
        organizerId: user.id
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

      if (!result.ok) {
        const extensionsHtml = await renderManagementExtensions(
          ctx,
          event,
          request
        );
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
        `/organizer/events/${id}?success=${encodeURIComponent('Evento cancelado com sucesso.')}`
      );
    }
  );
}
