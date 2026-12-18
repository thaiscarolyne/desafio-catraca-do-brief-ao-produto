import type { FastifyInstance } from 'fastify';
import type { AppContext, AuthUser, ManagementEventSnapshot } from '../../context.js';
import { formatCurrencyBRL, formatDateTimeDisplay } from '../../shared/format.js';
import { escapeHtml, renderLayout } from '../../shared/html.js';
import { TICKET_STATUS_LABEL } from '../../shared/validation.js';
import { getCurrentUser, requireRole } from '../auth/middleware.js';
import { getPublishedEventById } from '../events/service.js';
import { renderEventDetailPage, renderEventNotFoundPage } from '../events/views.js';
import {
  listTicketsByUser,
  pgSeatOccupancyReader,
  purchaseTicket
} from './service.js';

function renderPurchaseWidget(
  event: ManagementEventSnapshot,
  user: AuthUser | null
): string {
  if (event.availableSeats <= 0) {
    return `
      <div class="card">
        <h2 style="margin-top:0;">Compra</h2>
        <div class="alert alert-error"><strong>Ingressos esgotados</strong></div>
      </div>
    `;
  }

  if (!user) {
    return `
      <div class="card">
        <h2 style="margin-top:0;">Comprar ingresso</h2>
        <p>Entre com sua conta de participante ou crie uma conta para comprar.</p>
        <a class="btn" href="/login">Entrar para comprar</a>
        <a class="btn btn-secondary" href="/register" style="margin-left:0.5rem;">Criar conta</a>
      </div>
    `;
  }

  if (user.role !== 'participant') {
    return `
      <div class="card">
        <h2 style="margin-top:0;">Comprar ingresso</h2>
        <p class="muted">A compra pela vitrine é exclusiva para contas de participante.</p>
      </div>
    `;
  }

  return `
    <div class="card">
      <h2 style="margin-top:0;">Comprar 1 ingresso</h2>
      <form method="post" action="/events/${escapeHtml(event.id)}/purchase">
        <label for="cardNumber">Número do cartão (16 dígitos)</label>
        <input
          id="cardNumber"
          name="cardNumber"
          type="text"
          inputmode="numeric"
          pattern="\\d{16}"
          minlength="16"
          maxlength="16"
          placeholder="4000000000000001"
          required
        />
        <div>
          <button type="submit">Finalizar compra</button>
        </div>
      </form>
      <p class="muted" style="font-size:0.85rem;margin-bottom:0;">
        Gateway simulado: final <code>0001</code> aprova (2–5s), <code>0002</code> recusa (2–5s), <code>0003</code> aprova (30–40s), <code>0004</code> recusa (30–40s).
      </p>
    </div>
  `;
}

export async function registerTicketingRoutes(
  app: FastifyInstance,
  ctx: AppContext
): Promise<void> {
  // Wire real occupancy reader into AppContext (used by F02 vitrine & capacity edit validation)
  ctx.seatOccupancyReader = pgSeatOccupancyReader;

  // Wire purchase slot into /events/:id detail page
  ctx.eventPurchaseSlot = {
    render(event, user) {
      return renderPurchaseWidget(event, user);
    }
  };

  const participantGuard = requireRole(ctx, 'participant');

  app.post(
    '/events/:id/purchase',
    { preHandler: participantGuard },
    async (request, reply) => {
      const user = (await getCurrentUser(request, ctx)) as AuthUser;
      const { id } = request.params as { id: string };
      const body = (request.body ?? {}) as Record<string, unknown>;
      const cardNumber =
        typeof body.cardNumber === 'string' ? body.cardNumber.trim() : '';

      const result = await purchaseTicket(ctx.pool, ctx.config, {
        eventId: id,
        buyerEmail: user.email,
        cardNumber,
        channel: 'web',
        userId: user.id
      });

      if (!result.ok) {
        if (result.code === 'event_not_available') {
          return reply
            .code(404)
            .type('text/html; charset=utf-8')
            .send(renderEventNotFoundPage(user));
        }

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

        const statusCode = result.code === 'sold_out' ? 409 : 422;
        return reply
          .code(statusCode)
          .type('text/html; charset=utf-8')
          .send(
            renderEventDetailPage(
              user,
              event,
              ctx.config.timezone,
              renderPurchaseWidget(event, user),
              result.error
            )
          );
      }

      return reply.redirect(
        `/my-tickets?success=${encodeURIComponent(`Compra registrada! Código do ingresso: ${result.ticket.code} (status: pendente).`)}`
      );
    }
  );

  app.get(
    '/my-tickets',
    { preHandler: participantGuard },
    async (request, reply) => {
      const user = (await getCurrentUser(request, ctx)) as AuthUser;
      const tickets = await listTicketsByUser(ctx.pool, user.id);
      const query = (request.query ?? {}) as { success?: string; error?: string };

      const rows =
        tickets.length === 0
          ? `<p class="muted">Você ainda não comprou nenhum ingresso.</p>`
          : `
            <table>
              <thead>
                <tr>
                  <th>Evento</th>
                  <th>Data</th>
                  <th>Valor pago</th>
                  <th>Status</th>
                  <th>Código</th>
                </tr>
              </thead>
              <tbody>
                ${tickets
                  .map(
                    (t) => `
                  <tr>
                    <td>${escapeHtml(t.eventName)}</td>
                    <td>${escapeHtml(formatDateTimeDisplay(t.eventStartsAt, ctx.config.timezone))}</td>
                    <td>${escapeHtml(formatCurrencyBRL(t.priceCents))}</td>
                    <td><span class="badge badge-${escapeHtml(t.status)}">${escapeHtml(TICKET_STATUS_LABEL[t.status] ?? t.status)}</span></td>
                    <td><code>${escapeHtml(t.code)}</code></td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          `;

      return reply.type('text/html; charset=utf-8').send(
        renderLayout({
          title: 'Meus ingressos',
          user,
          flashSuccess: query.success,
          flashError: query.error,
          body: `
            <h1>Meus ingressos</h1>
            <div class="card">
              ${rows}
            </div>
            <p class="muted">Recarregue a página para atualizar o status após a resposta do gateway de pagamento.</p>
          `
        })
      );
    }
  );
}
