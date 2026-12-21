import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../context.js';
import { escapeHtml, renderLayout } from '../../shared/html.js';
import { getCurrentUser } from './middleware.js';
import {
  authenticateUser,
  createSession,
  deleteSession,
  registerParticipant
} from './service.js';

export async function registerAuthRoutes(
  app: FastifyInstance,
  ctx: AppContext
): Promise<void> {
  app.get('/register', async (request, reply) => {
    const user = await getCurrentUser(request, ctx);
    if (user) {
      return reply.redirect(user.role === 'organizer' ? '/organizer/events' : '/');
    }
    return reply
      .type('text/html; charset=utf-8')
      .send(renderRegisterPage(null, {}));
  });

  app.post('/register', async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    const result = await registerParticipant(ctx.pool, {
      name: body.name,
      email: body.email,
      password: body.password
    });

    if (!result.ok) {
      return reply
        .code(400)
        .type('text/html; charset=utf-8')
        .send(
          renderRegisterPage(
            null,
            {
              name: typeof body.name === 'string' ? body.name : '',
              email: typeof body.email === 'string' ? body.email : ''
            },
            result.error
          )
        );
    }

    const session = await createSession(
      ctx.pool,
      result.user.id,
      ctx.config.sessionTtlDays
    );
    reply.setCookie(ctx.config.sessionCookieName, session.token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      expires: session.expiresAt
    });
    return reply.redirect('/');
  });

  app.get('/login', async (request, reply) => {
    const user = await getCurrentUser(request, ctx);
    if (user) {
      return reply.redirect(user.role === 'organizer' ? '/organizer/events' : '/');
    }
    return reply
      .type('text/html; charset=utf-8')
      .send(renderLoginPage(null, ''));
  });

  app.post('/login', async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    const user = await authenticateUser(ctx.pool, body.email, body.password);

    if (!user) {
      return reply
        .code(401)
        .type('text/html; charset=utf-8')
        .send(
          renderLoginPage(
            null,
            typeof body.email === 'string' ? body.email : '',
            'E-mail ou senha inválidos.'
          )
        );
    }

    const session = await createSession(
      ctx.pool,
      user.id,
      ctx.config.sessionTtlDays
    );
    reply.setCookie(ctx.config.sessionCookieName, session.token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      expires: session.expiresAt
    });

    return reply.redirect(user.role === 'organizer' ? '/organizer/events' : '/');
  });

  app.post('/logout', async (request, reply) => {
    const token = request.cookies?.[ctx.config.sessionCookieName];
    await deleteSession(ctx.pool, token);
    reply.clearCookie(ctx.config.sessionCookieName, { path: '/' });
    return reply.redirect('/');
  });
}

function renderRegisterPage(
  user: null,
  values: { name?: string; email?: string },
  error?: string
): string {
  return renderLayout({
    title: 'Criar conta',
    user,
    flashError: error,
    body: `
      <div class="card">
        <h1>Criar conta de participante</h1>
        <form method="post" action="/register">
          <label for="name">Nome</label>
          <input id="name" name="name" type="text" required value="${escapeHtml(values.name ?? '')}" />

          <label for="email">E-mail</label>
          <input id="email" name="email" type="email" required value="${escapeHtml(values.email ?? '')}" />

          <label for="password">Senha</label>
          <input id="password" name="password" type="password" minlength="6" required />

          <div>
            <button type="submit">Criar conta</button>
          </div>
        </form>
        <p class="muted">Já tem conta? <a href="/login">Entrar</a></p>
      </div>
    `
  });
}

function renderLoginPage(user: null, email: string, error?: string): string {
  return renderLayout({
    title: 'Entrar',
    user,
    flashError: error,
    body: `
      <div class="card">
        <h1>Entrar</h1>
        <form method="post" action="/login">
          <label for="email">E-mail</label>
          <input id="email" name="email" type="email" required value="${escapeHtml(email)}" />

          <label for="password">Senha</label>
          <input id="password" name="password" type="password" required />

          <div>
            <button type="submit">Entrar</button>
          </div>
        </form>
        <p class="muted">Ainda não tem conta? <a href="/register">Criar conta de participante</a></p>
      </div>
    `
  });
}
