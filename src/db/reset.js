/**
 * `npm run seed` — deletes the SQLite database file and recreates it from schema.sql and the demo seed data.
 * It refuses to run when NODE_ENV=production, so it can never wipe real orders or add the demo accounts there.
 */
import { rmSync } from 'node:fs';
import path from 'node:path';
import { isProductionEnv, loadEnvFile, resolveDbPath, ROOT_DIR } from '../config.js';
import { openDatabase } from './connection.js';
import { initializeDatabase } from './seed.js';

loadEnvFile();
if (isProductionEnv()) {
  console.error('"npm run seed" deletes the database, so it does not run when NODE_ENV=production.');
  process.exit(1);
}
const dbPath = resolveDbPath();

for (const suffix of ['', '-journal', '-wal', '-shm']) {
  try {
    rmSync(dbPath + suffix, { force: true });
  } catch (error) {
    if (error.code === 'EBUSY' || error.code === 'EPERM') {
      console.error('The database file is in use. Stop the running server (Ctrl+C), then run "npm run seed" again.');
      process.exit(1);
    }
    throw error;
  }
}

const db = openDatabase(dbPath);
await initializeDatabase(db);
const counts = db
  .prepare(
    `SELECT (SELECT COUNT(*) FROM categories) AS categories,
            (SELECT COUNT(*) FROM menu_items) AS menuItems,
            (SELECT COUNT(*) FROM users)      AS users,
            (SELECT COUNT(*) FROM orders)     AS orders`,
  )
  .get();
db.close();

console.log(`Database reset: ${path.relative(ROOT_DIR, dbPath)}`);
console.log(
  `  ${counts.categories} categories, ${counts.menuItems} menu items, ${counts.users} demo staff accounts, ${counts.orders} sample orders`,
);
