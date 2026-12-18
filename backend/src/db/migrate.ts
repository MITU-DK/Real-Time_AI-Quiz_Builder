import { logger } from '../services/logger';
import fs from 'node:fs/promises';
import path from 'node:path';
import pool from './pool';

async function migrate() {
  const directory = path.join(__dirname, 'migrations');
  const files = (await fs.readdir(directory)).filter(name => name.endsWith('.sql') && name !== 'init.sql').sort();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(713392041)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ DEFAULT now())');
    for (const file of ['init.sql', ...files]) {
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE name=$1', [file]);
      if (applied.rowCount) continue;
      await client.query(await fs.readFile(path.join(directory, file), 'utf8'));
      await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

migrate().catch(error => {
  logger.error('migration_failed', { err: error });
  process.exitCode = 1;
}).finally(() => pool.end());
