/**
 * Starts the real Express app on a random free port with its own temporary SQLite database,
 * so API tests exercise the full stack (routing, middleware, SQL) without touching data/app.db.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../../src/app.js';
import { openDatabase } from '../../src/db/connection.js';
import { initializeDatabase } from '../../src/db/seed.js';

export const TEST_SESSION_SECRET = 'test-only-session-secret-0123456789abcdef';

/**
 * @param {object} [options]
 * @param {() => Date} [options.clock] fixed "now" for the board and sales summary, so "today" does not depend on
 *   when the tests run
 */
export async function startTestServer({ clock } = {}) {
  const directory = mkdtempSync(path.join(tmpdir(), 'food-ordering-test-'));
  const db = openDatabase(path.join(directory, 'test.db'));
  await initializeDatabase(db, { sampleOrders: false });

  const server = http.createServer(createApp({ db, sessionSecret: TEST_SESSION_SECRET, clock }));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  /** Sends a request and returns { status, headers, body (parsed JSON or null), text }. */
  async function request(method, urlPath, { body, cookie } = {}) {
    const headers = { Accept: 'application/json' };
    if (cookie) headers.Cookie = cookie;
    const init = { method, headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = typeof body === 'string' ? body : JSON.stringify(body);
    }

    const response = await fetch(baseUrl + urlPath, init);
    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // Not JSON (e.g. an HTML page); callers can inspect `text`.
    }
    return { status: response.status, headers: response.headers, body: json, text };
  }

  /** Logs in and returns the `name=value` cookie string to send with later requests. */
  async function login(username, password) {
    const response = await request('POST', '/api/auth/login', { body: { username, password } });
    if (response.status !== 200) throw new Error(`Login as ${username} failed with HTTP ${response.status}`);
    const sessionCookie = response.headers.getSetCookie().find((cookie) => cookie.startsWith('fos_session='));
    return sessionCookie.split(';')[0];
  }

  async function close() {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }

  return { baseUrl, db, request, login, close };
}

/** Id of a seeded menu item, looked up by its exact name. */
export function menuItemId(db, name) {
  const row = db.prepare('SELECT id FROM menu_items WHERE name = ?').get(name);
  if (!row) throw new Error(`No menu item named "${name}"`);
  return row.id;
}

export function countOrders(db) {
  return db.prepare('SELECT COUNT(*) AS count FROM orders').get().count;
}
