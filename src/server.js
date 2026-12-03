import http from 'node:http';
import path from 'node:path';
import { createApp } from './app.js';
import { loadConfig, loadEnvFile, ROOT_DIR } from './config.js';
import { openDatabase } from './db/connection.js';
import { initializeDatabase } from './db/seed.js';

loadEnvFile();

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error(`Configuration error: ${error.message}`);
  process.exit(1);
}

const db = openDatabase(config.dbPath);
const seeded = await initializeDatabase(db);
if (seeded) {
  console.log(`Created a new database with demo data at ${path.relative(ROOT_DIR, config.dbPath)}`);
}
if (config.usingDevSecret) {
  console.warn('Warning: SESSION_SECRET is not set, so a development-only secret is being used. Set it in .env before deploying.');
}

const app = createApp({
  db,
  sessionSecret: config.sessionSecret,
  secureCookies: config.isProduction,
  logRequests: true,
});
const server = http.createServer(app);

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. Stop the other process or set a different PORT in .env.`);
  } else {
    console.error(error);
  }
  db.close();
  process.exit(1);
});

server.listen(config.port, () => {
  const { port } = server.address();
  console.log('Food Ordering System is running:');
  console.log(`  Customer site:   http://localhost:${port}`);
  console.log(`  Staff dashboard: http://localhost:${port}/admin`);
  console.log('Press Ctrl+C to stop.');
});

function shutdown() {
  console.log('\nShutting down...');
  server.close(() => {
    db.close();
    process.exit(0);
  });
  server.closeAllConnections();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
