import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { loadConfig } from '../config.js';
import { createPool } from './pool.js';

export const SEED_USERS = [
  {
    id: 'usr_org_a',
    name: 'Organizador A',
    email: 'org-a@catraca.local',
    password: process.env.SEED_ORG_A_PASSWORD ?? 'CatracaOrgA!2026',
    role: 'organizer' as const
  },
  {
    id: 'usr_org_b',
    name: 'Organizador B',
    email: 'org-b@catraca.local',
    password: process.env.SEED_ORG_B_PASSWORD ?? 'CatracaOrgB!2026',
    role: 'organizer' as const
  },
  {
    id: 'usr_part_1',
    name: 'Participante Seed',
    email: 'participante@catraca.local',
    password: process.env.SEED_PARTICIPANT_PASSWORD ?? 'CatracaPart!2026',
    role: 'participant' as const
  }
];

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export async function runSeed(pool: pg.Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const user of SEED_USERS) {
      await client.query(
        `INSERT INTO users (id, name, email, password_hash, role)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (email) DO NOTHING`,
        [user.id, user.name, user.email.toLowerCase(), hashPassword(user.password), user.role]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  runSeed(pool)
    .then(() => {
      console.log('Seed concluída com sucesso (idempotente).');
    })
    .catch((err) => {
      console.error('Erro ao executar seed:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await pool.end();
    });
}
