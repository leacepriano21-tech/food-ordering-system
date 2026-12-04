import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { generateTrackingCode } from '../lib/tracking-code.js';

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

/** Columns added to `orders` after the first release. */
const ADDED_ORDER_COLUMNS = ['tracking_code', 'idempotency_key', 'completed_at', 'cancelled_at'];

/**
 * Upgrades a database created by an older version of the app. `CREATE TABLE IF NOT EXISTS` never changes a table
 * that already exists, so missing columns are added here, before schema.sql creates the indexes that use them.
 */
function upgradeOrdersTable(db) {
  const columns = db.prepare('PRAGMA table_info(orders)').all().map((column) => column.name);
  const missing = ADDED_ORDER_COLUMNS.filter((name) => !columns.includes(name));
  if (columns.length === 0 || missing.length === 0) return; // a new database, or already up to date

  withTransaction(db, () => {
    // The names come from the constant above, never from input.
    for (const name of missing) db.exec(`ALTER TABLE orders ADD COLUMN ${name} TEXT`);

    // Existing orders get a random tracking code. Old tracking links by order number stop working on purpose.
    const setTrackingCode = db.prepare('UPDATE orders SET tracking_code = ? WHERE id = ?');
    for (const { id } of db.prepare('SELECT id FROM orders WHERE tracking_code IS NULL').all()) {
      setTrackingCode.run(generateTrackingCode(), id);
    }

    // Completed and cancelled are final statuses, so an old order's last update is when it reached that status.
    db.exec(`UPDATE orders SET completed_at = updated_at WHERE status = 'completed' AND completed_at IS NULL`);
    db.exec(`UPDATE orders SET cancelled_at = updated_at WHERE status = 'cancelled' AND cancelled_at IS NULL`);
  });
}

/** Creates any missing tables and indexes, and upgrades older databases. Safe to run on every start. */
export function applySchema(db) {
  upgradeOrdersTable(db);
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
