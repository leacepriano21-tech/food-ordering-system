import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const SCHEMA_PATH = fileURLToPath(new URL('./schema.sql', import.meta.url));

/** Opens (or creates) a SQLite database file with foreign key enforcement turned on. */
export function openDatabase(filePath) {
  if (filePath !== ':memory:') {
    mkdirSync(path.dirname(filePath), { recursive: true });
  }
  const db = new DatabaseSync(filePath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

/** Creates any missing tables and indexes. Safe to run on every start. */
export function applySchema(db) {
  db.exec(readFileSync(SCHEMA_PATH, 'utf8'));
}

/**
 * Runs `work` inside a single write transaction.
 * Commits if it returns normally, rolls back if it throws (and re-throws the error).
 * `work` must be synchronous: node:sqlite's DatabaseSync API is synchronous by design.
 */
export function withTransaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
