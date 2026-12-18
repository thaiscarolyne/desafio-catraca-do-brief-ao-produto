import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext, AuthUser, UserRole } from '../../context.js';
import { renderLayout } from '../../shared/html.js';
import { getUserBySessionToken } from './service.js';

export async function getCurrentUser(
  request: FastifyRequest,
  ctx: AppContext
): Promise<AuthUser | null> {
  const cached = (request as FastifyRequest & { authUser?: AuthUser | null }).authUser;
  if (cached !== undefined) return cached;

  const token = request.cookies?.[ctx.config.sessionCookieName];
  const user = await getUserBySessionToken(ctx.pool, token);
  (request as FastifyRequest & { authUser?: AuthUser | null }).authUser = user;
  return user;
}

export function requireRole(ctx: AppContext, role: UserRole) {
  return async function roleGuard(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const user = await getCurrentUser(request, ctx);
    if (!user) {
      return reply.redirect('/login');
    }
    if (user.role !== role) {
      const html = renderLayout({
        title: 'Acesso negado',
        user,
        body: `
          <div class="card">
            <h1>Acesso negado</h1>
            <p>Você não tem permissão para acessar esta área.</p>
            <a class="btn btn-secondary" href="/">Voltar para a vitrine</a>
          </div>
        `
      });
      return reply.code(403).type('text/html; charset=utf-8').send(html);
    }
  };
}
