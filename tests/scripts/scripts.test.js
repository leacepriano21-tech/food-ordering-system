/**
 * Runs the real entry points (`npm start`, `npm run set-password`, `npm run seed`) as child processes,
 * each with its own temporary database, to check how they behave in production.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { ROOT_DIR } from '../../src/config.js';
import { openDatabase } from '../../src/db/connection.js';
import { verifyPassword } from '../../src/lib/passwords.js';

const STRONG_SECRET = 'test-only-production-secret-0123456789abcdef';
const TIMEOUT_MS = 15_000;

const directory = mkdtempSync(path.join(tmpdir(), 'food-ordering-scripts-test-'));
after(() => rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

/**
 * Starts `node <script>` with a clean environment. Settings are set explicitly (empty means "not set"), so a
 * developer's own .env file cannot change the result: .env never overrides a variable that already exists.
 */
function start(script, { env = {}, args = [], input = '' } = {}) {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT_DIR, script), ...args], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      NODE_ENV: '',
      SESSION_SECRET: '',
      HOST: '',
      PORT: '0',
      BUSINESS_TIME_ZONE: '',
      ...env,
    },
  });
  const output = { stdout: '', stderr: '' };
  child.stdout.on('data', (chunk) => (output.stdout += chunk));
  child.stderr.on('data', (chunk) => (output.stderr += chunk));
  child.stdin.on('error', () => {}); // the script may exit before reading its input
  child.stdin.end(input);

  const timer = setTimeout(() => child.kill(), TIMEOUT_MS); // never let a test hang on a server that keeps running
  const exited = new Promise((resolve) => {
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, ...output });
    });
  });
  return { child, output, exited };
}

const run = (script, options) => start(script, options).exited;

function readDatabase(file, work) {
  const db = openDatabase(file);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

describe('npm start', () => {
  test('refuses to start in production without SESSION_SECRET (NODE_ENV in any letter case)', async () => {
    const result = await run('src/server.js', {
      env: { NODE_ENV: 'Production', DB_PATH: path.join(directory, 'no-secret.db') },
    });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /SESSION_SECRET must be set/);
  });

  test('in production: listens on 127.0.0.1 only and creates no demo accounts or sample orders', async () => {
    const dbPath = path.join(directory, 'production.db');
    const server = start('src/server.js', {
      env: { NODE_ENV: 'production', SESSION_SECRET: STRONG_SECRET, DB_PATH: dbPath },
    });
    try {
      const origin = await new Promise((resolve, reject) => {
        server.child.stdout.on('data', () => {
          const match = /Customer site:\s+(\S+)/.exec(server.output.stdout);
          if (match) resolve(match[1]);
        });
        server.exited.then((result) => reject(new Error(`The server stopped: ${result.stderr}`)));
      });

      assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
      assert.equal((await fetch(`${origin}/api/health`)).status, 200);
      assert.match(server.output.stdout, /No staff accounts yet\. Create one with: npm run set-password/);
    } finally {
      server.child.kill();
      await server.exited;
    }

    readDatabase(dbPath, (db) => {
      assert.equal(db.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
      assert.equal(db.prepare('SELECT COUNT(*) AS count FROM orders').get().count, 0);
      assert.equal(db.prepare('SELECT COUNT(*) AS count FROM menu_items').get().count, 16);
    });
  });
});

describe('npm run set-password', () => {
  const dbPath = path.join(directory, 'staff.db');
  const env = { NODE_ENV: 'production', DB_PATH: dbPath };
  const findUser = (username) =>
    readDatabase(dbPath, (db) => db.prepare('SELECT * FROM users WHERE username = ?').get(username));

  test('creates the first admin account, reading the password from standard input', async () => {
    const result = await run('src/db/set-password.js', { env, args: ['Owner', 'admin'], input: 'first password 1\n' });

    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Created the admin account "owner"/);
    const user = findUser('owner');
    assert.equal(user.role, 'admin');
    assert.equal(await verifyPassword('first password 1', user.password_hash), true);
    assert.equal(result.stdout.includes('first password 1'), false, 'the password is never printed');
  });

  test('changes the password of an existing account and keeps its role', async () => {
    const result = await run('src/db/set-password.js', { env, args: ['owner'], input: 'second password 2\n' });

    assert.equal(result.code, 0, result.stderr);
    const user = findUser('owner');
    assert.equal(user.role, 'admin');
    assert.equal(await verifyPassword('second password 2', user.password_hash), true);
    assert.equal(await verifyPassword('first password 1', user.password_hash), false);
  });

  test('rejects a short password, a bad role or a missing username, and changes nothing', async () => {
    const before = findUser('owner');

    const short = await run('src/db/set-password.js', { env, args: ['owner'], input: 'short\n' });
    const badRole = await run('src/db/set-password.js', { env, args: ['owner', 'owner'], input: 'long enough 123\n' });
    const noName = await run('src/db/set-password.js', { env, input: 'long enough 123\n' });

    for (const result of [short, badRole, noName]) assert.equal(result.code, 1);
    assert.match(short.stderr, /Passwords must be 8 to 200 characters/);
    assert.match(badRole.stderr, /Role must be one of: admin, cashier/);
    assert.match(noName.stderr, /Usage: npm run set-password/);
    assert.deepEqual(findUser('owner'), before);
  });
});

describe('npm run seed', () => {
  test('refuses to delete the database when NODE_ENV=production', async () => {
    const dbPath = path.join(directory, 'keep-me.db');
    readDatabase(dbPath, (db) => db.exec('CREATE TABLE important (value TEXT)'));

    const result = await run('src/db/reset.js', { env: { NODE_ENV: 'production', DB_PATH: dbPath } });

    assert.equal(result.code, 1);
    assert.match(result.stderr, /does not run when NODE_ENV=production/);
    assert.ok(existsSync(dbPath));
    readDatabase(dbPath, (db) => assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name = 'important'").get()));
  });
});
