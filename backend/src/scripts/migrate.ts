import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { loadConfig } from '../config.js';

const { Client } = pg;

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '../../..');
const schemaPath = path.join(repoRoot, 'schema', 'schema.sql');
const migrationsDir = path.join(repoRoot, 'schema', 'migrations');

/** Crea la base si no existe (útil en local y en pruebas). */
async function ensureDatabase(databaseUrl: string): Promise<void> {
  const url = new URL(databaseUrl);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!database) return;

  const adminUrl = new URL(databaseUrl);
  adminUrl.pathname = '/postgres';

  const client = new Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (!exists.rowCount) {
      const safe = database.replace(/"/g, '""');
      await client.query(`CREATE DATABASE "${safe}"`);
      console.log(`[migrate] base creada: ${database}`);
    }
  } finally {
    await client.end();
  }
}

async function tableExists(client: pg.Client, table: string): Promise<boolean> {
  const result = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = $1
     ) AS exists`,
    [table],
  );
  return Boolean(result.rows[0]?.exists);
}

export async function runMigrations(databaseUrl: string): Promise<void> {
  try {
    const probe = new Client({ connectionString: databaseUrl });
    await probe.connect();
    await probe.end();
  } catch (error) {
    if ((error as { code?: string }).code === '3D000') {
      await ensureDatabase(databaseUrl);
    } else {
      throw error;
    }
  }

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename    text PRIMARY KEY,
        applied_at  timestamptz NOT NULL DEFAULT now()
      )
    `);

    if (!(await tableExists(client, 'roles'))) {
      if (!existsSync(schemaPath)) {
        throw new Error(`No se encontró ${schemaPath}`);
      }
      console.log('[migrate] aplicando schema/schema.sql (línea base)…');
      await client.query(await readFile(schemaPath, 'utf8'));
      await client.query(
        'INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING',
        ['000_base_schema.sql'],
      );
      console.log('[migrate] línea base aplicada.');
    } else {
      console.log('[migrate] línea base ya presente.');
    }

    const files = existsSync(migrationsDir)
      ? (await readdir(migrationsDir)).filter((file) => file.endsWith('.sql')).sort()
      : [];

    for (const file of files) {
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE filename = $1', [
        file,
      ]);
      if (applied.rowCount) {
        console.log(`[migrate] ${file} ya aplicada.`);
        continue;
      }

      console.log(`[migrate] aplicando ${file}…`);
      const sql = await readFile(path.join(migrationsDir, file), 'utf8');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
      console.log(`[migrate] ${file} aplicada.`);
    }

    console.log('[migrate] listo.');
  } finally {
    await client.end();
  }
}

async function main(): Promise<void> {
  const config = loadConfig();
  await runMigrations(process.env.DATABASE_URL ?? config.DATABASE_URL);
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return path.resolve(entry) === fileURLToPath(import.meta.url);
}

if (isDirectRun()) {
  main().catch((error) => {
    console.error('[migrate] error:', error);
    process.exitCode = 1;
  });
}
