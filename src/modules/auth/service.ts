import type pg from 'pg';
import type { AuthUser } from '../../context.js';
import { generateId, generateSessionToken } from '../../shared/ids.js';
import { isValidEmail } from '../../shared/validation.js';
import { hashPassword, verifyPassword } from './password.js';

export type RegisterResult =
  | { ok: true; user: AuthUser }
  | { ok: false; error: string };

export async function registerParticipant(
  pool: pg.Pool,
  input: { name?: unknown; email?: unknown; password?: unknown }
): Promise<RegisterResult> {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const email =
    typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' ? input.password : '';

  if (!name) {
    return { ok: false, error: 'Informe seu nome.' };
  }
  if (!isValidEmail(email)) {
    return { ok: false, error: 'Informe um e-mail válido.' };
  }
  if (password.length < 6) {
    return { ok: false, error: 'A senha deve ter pelo menos 6 caracteres.' };
  }

  const id = generateId('usr');
  const passwordHash = hashPassword(password);

  try {
    const res = await pool.query<{
      id: string;
      name: string;
      email: string;
      role: 'participant' | 'organizer';
    }>(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, 'participant')
       RETURNING id, name, email, role`,
      [id, name, email, passwordHash]
    );
    return { ok: true, user: res.rows[0]! };
  } catch (err: unknown) {
    const pgErr = err as { code?: string };
    if (pgErr?.code === '23505') {
      return { ok: false, error: 'Já existe uma conta com este e-mail.' };
    }
    throw err;
  }
}

export async function authenticateUser(
  pool: pg.Pool,
  emailInput: unknown,
  passwordInput: unknown
): Promise<AuthUser | null> {
  const email =
    typeof emailInput === 'string' ? emailInput.trim().toLowerCase() : '';
  const password = typeof passwordInput === 'string' ? passwordInput : '';
  if (!email || !password) return null;

  const res = await pool.query<{
    id: string;
    name: string;
    email: string;
    password_hash: string;
    role: 'participant' | 'organizer';
  }>(
    `SELECT id, name, email, password_hash, role
     FROM users
     WHERE email = $1`,
    [email]
  );

  const row = res.rows[0];
  if (!row) return null;
  if (!verifyPassword(password, row.password_hash)) return null;

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role
  };
}

export async function createSession(
  pool: pg.Pool,
  userId: string,
  ttlDays: number
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
  await pool.query(
    `INSERT INTO sessions (token, user_id, expires_at)
     VALUES ($1, $2, $3)`,
    [token, userId, expiresAt]
  );
  return { token, expiresAt };
}

export async function getUserBySessionToken(
  pool: pg.Pool,
  token: string | undefined
): Promise<AuthUser | null> {
  if (!token) return null;
  const res = await pool.query<{
    id: string;
    name: string;
    email: string;
    role: 'participant' | 'organizer';
  }>(
    `SELECT u.id, u.name, u.email, u.role
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token = $1 AND s.expires_at > now()`,
    [token]
  );
  return res.rows[0] ?? null;
}

export async function deleteSession(
  pool: pg.Pool,
  token: string | undefined
): Promise<void> {
  if (!token) return;
  await pool.query('DELETE FROM sessions WHERE token = $1', [token]);
}
