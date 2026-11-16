import pg from 'pg';
import type { Config } from '../config.js';

const { Pool } = pg;

/**
 * Pool único de PostgreSQL. `numeric` se deja como string para no perder
 * precisión en dinero; las cantidades se convierten con ::float8 en las
 * consultas que alimentan la API.
 */
export function createPool(config: Config): pg.Pool {
  const pool = new Pool({
    connectionString: config.DATABASE_URL,
    ssl: config.DATABASE_SSL ? { rejectUnauthorized: false } : undefined,
    max: 12,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: 'alohawin-api',
  });

  pool.on('error', (error) => {
    console.error('[db] error en cliente inactivo', error);
  });

  return pool;
}

export type Db = pg.Pool | pg.PoolClient;
