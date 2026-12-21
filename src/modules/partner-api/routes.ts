import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../context.js';
import { formatIsoWithOffset } from '../../shared/format.js';
import { isValidCardNumber, isValidEmail } from '../../shared/validation.js';
import { listPublishedEvents } from '../events/service.js';
import { getTicketById, purchaseTicket } from '../ticketing/service.js';

function timingSafeEqualString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function isValidPurchaseBody(body: unknown): body is {
  buyerEmail: string;
  cardNumber: string;
} {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return false;
  }
  const record = body as Record<string, unknown>;
  return (
    isValidEmail(record.buyerEmail) && isValidCardNumber(record.cardNumber)
  );
}

export async function registerPartnerApiRoutes(
  app: FastifyInstance,
  ctx: AppContext
): Promise<void> {
  await app.register(async function partnerApiPlugin(instance) {
    // Auth runs on onRequest so it precedes body parsing: invalid/missing key
    // always yields 401 even when the payload is malformed.
    instance.addHook('onRequest', async (request, reply) => {
      const rawHeader = request.headers['x-api-key'];
      const provided = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
      if (
        typeof provided !== 'string' ||
        !timingSafeEqualString(provided, ctx.config.partnerApiKey)
      ) {
        return reply.code(401).send({ error: 'unauthorized' });
      }
    });

    // Malformed/unsupported bodies on partner routes become 422 invalid_request
    // instead of Fastify's generic 400/415 responses.
    instance.setErrorHandler((error, _request, reply) => {
      const statusCode =
        typeof (error as { statusCode?: number }).statusCode === 'number'
          ? (error as { statusCode: number }).statusCode
          : 500;
      if (statusCode === 400 || statusCode === 415) {
        return reply.code(422).send({ error: 'invalid_request' });
      }
      return reply
        .code(statusCode >= 400 && statusCode < 600 ? statusCode : 500)
        .send({ error: 'invalid_request' });
    });

    instance.get('/api/partner/events', async (_request, reply) => {
      const events = await listPublishedEvents(
        ctx.pool,
        ctx.seatOccupancyReader
      );
      return reply.code(200).send(
        events.map((event) => ({
          id: event.id,
          name: event.name,
          startsAt: formatIsoWithOffset(event.startsAt, ctx.config.timezone),
          priceCents: event.priceCents,
          availableSeats: event.availableSeats
        }))
      );
    });

    instance.post(
      '/api/partner/events/:eventId/purchases',
      async (request, reply) => {
        const { eventId } = request.params as { eventId: string };

        // Order: 422 invalid_request before 404/409.
        if (!isValidPurchaseBody(request.body)) {
          return reply.code(422).send({ error: 'invalid_request' });
        }

        const result = await purchaseTicket(ctx.pool, ctx.config, {
          eventId,
          buyerEmail: request.body.buyerEmail,
          cardNumber: request.body.cardNumber,
          channel: 'partner',
          userId: null
        });

        if (!result.ok) {
          if (result.code === 'invalid_request') {
            return reply.code(422).send({ error: 'invalid_request' });
          }
          if (result.code === 'event_not_available') {
            return reply.code(404).send({ error: 'event_not_available' });
          }
          return reply.code(409).send({ error: 'sold_out' });
        }

        return reply.code(202).send({
          ticketId: result.ticket.ticketId,
          code: result.ticket.code,
          status: result.ticket.status
        });
      }
    );

    instance.get(
      '/api/partner/tickets/:ticketId',
      async (request, reply) => {
        const { ticketId } = request.params as { ticketId: string };
        const ticket = await getTicketById(ctx.pool, ticketId);
        if (!ticket) {
          return reply.code(404).send({ error: 'ticket_not_found' });
        }
        return reply.code(200).send({
          ticketId: ticket.id,
          code: ticket.code,
          eventId: ticket.eventId,
          status: ticket.status,
          checkedIn: ticket.checkedIn
        });
      }
    );
  });
}
