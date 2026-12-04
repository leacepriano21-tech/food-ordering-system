import http from 'node:http';
import path from 'node:path';
import { createApp } from './app.js';
import { loadConfig, loadEnvFile, ROOT_DIR } from './config.js';
import { openDatabase } from './db/connection.js';
import { initializeDatabase, seedOptionsFor } from './db/seed.js';
import { countUsers } from './services/user-service.js';

loadEnvFile();

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error(`Configuration error: ${error.message}`);
  process.exit(1);
}

const db = openDatabase(config.dbPath);
const seeded = await initializeDatabase(db, seedOptionsFor(config.isProduction));
if (seeded) {
  const contents = config.isProduction ? 'the menu' : 'demo data';
  console.log(`Created a new database with ${contents} at ${path.relative(ROOT_DIR, config.dbPath)}`);
}
if (countUsers(db) === 0) {
  console.log('No staff accounts yet. Create one with: npm run set-password -- <username> admin');
}
if (config.usingGeneratedSecret) {
  console.warn(
    'Warning: SESSION_SECRET is not set, so a random secret was generated for this run. ' +
      'Staff sessions end when the server restarts. Set SESSION_SECRET in .env to keep them.',
  );
}

const app = createApp({
  db,
  sessionSecret: config.sessionSecret,
  secureCookies: config.isProduction,
  logRequests: true,
  timeZone: config.timeZone,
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

/** A host name to put in the printed links: "localhost" for all interfaces, brackets around IPv6 addresses. */
function linkHost(address) {
  if (address === '0.0.0.0' || address === '::') return 'localhost';
  return address.includes(':') ? `[${address}]` : address;
}

// Listens on 127.0.0.1 (this computer only) unless HOST says otherwise, e.g. HOST=0.0.0.0 behind a reverse proxy.
server.listen(config.port, config.host, () => {
  const { address, port } = server.address();
  const origin = `http://${linkHost(address)}:${port}`;
  console.log('Food Ordering System is running:');
  console.log(`  Customer site:   ${origin}`);
  console.log(`  Staff dashboard: ${origin}/admin`);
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
