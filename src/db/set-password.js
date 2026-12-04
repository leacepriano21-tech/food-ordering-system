/**
 * `npm run set-password -- <username> [admin|cashier]`
 *
 * Creates a staff account, or changes the password (and, if given, the role) of an existing one.
 * New accounts are cashiers unless the role says admin. The password is typed at a hidden prompt, or piped on
 * standard input (first line), and never passed as an argument, so it stays out of shell history and process lists.
 */
import { createInterface } from 'node:readline';
import path from 'node:path';
import { isProductionEnv, loadEnvFile, resolveDbPath, ROOT_DIR } from '../config.js';
import { hashPassword } from '../lib/passwords.js';
import { STAFF_ROLES, validateStaffAccount } from '../lib/validation.js';
import { findUserWithHashByUsername, insertUser, updateUser } from '../services/user-service.js';
import { openDatabase } from './connection.js';
import { initializeDatabase, seedOptionsFor } from './seed.js';

const USAGE = `Usage: npm run set-password -- <username> [${STAFF_ROLES.join('|')}]`;

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** Reads one line from the terminal without echoing it. */
function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    let value = '';
    const finish = (callback) => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
      callback();
    };
    function onData(chunk) {
      for (const character of chunk) {
        if (character === '\r' || character === '\n') return finish(() => resolve(value));
        if (character === '\u0003') return finish(() => reject(new Error('Cancelled.'))); // Ctrl+C
        if (character === '\u007f' || character === '\b') value = value.slice(0, -1); // Backspace
        else value += character;
      }
    }
    stdout.write(question);
    stdin.setEncoding('utf8');
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

/** Reads the first line of piped input, e.g. `echo "$NEW_PASSWORD" | npm run set-password -- alice`. */
async function readFirstLine() {
  const lines = createInterface({ input: process.stdin });
  for await (const line of lines) {
    lines.close();
    return line;
  }
  return '';
}

async function readNewPassword() {
  if (!process.stdin.isTTY) return readFirstLine();
  const password = await promptHidden('New password: ');
  const repeated = await promptHidden('Repeat the password: ');
  if (repeated !== password) fail('The passwords do not match. Nothing was changed.');
  return password;
}

loadEnvFile();
const [username, role, ...extra] = process.argv.slice(2);
if (!username || extra.length > 0) fail(USAGE);

// Check the arguments before asking for the password.
const { errors: argumentErrors = {} } = validateStaffAccount({ username, role });
const problems = [argumentErrors.username, argumentErrors.role].filter(Boolean);
if (problems.length > 0) fail(`${problems.join(' ')}\n${USAGE}`);

let password;
try {
  password = await readNewPassword();
} catch (error) {
  fail(error.message);
}
const result = validateStaffAccount({ username, password, role });
if (!result.ok) fail(`${Object.values(result.errors).join(' ')} Nothing was changed.`);

const dbPath = resolveDbPath();
const db = openDatabase(dbPath);
// Creates and seeds the database first if this runs before the first `npm start` (same rules as the server).
await initializeDatabase(db, seedOptionsFor(isProductionEnv()));

const passwordHash = await hashPassword(result.value.password);
const existing = findUserWithHashByUsername(db, result.value.username);
if (existing) {
  const newRole = result.value.role ?? existing.role;
  updateUser(db, existing.id, { passwordHash, role: newRole });
  console.log(`Changed the password of "${existing.username}" (${newRole}) in ${path.relative(ROOT_DIR, dbPath)}.`);
} else {
  const newRole = result.value.role ?? 'cashier';
  insertUser(db, { username: result.value.username, passwordHash, role: newRole });
  console.log(`Created the ${newRole} account "${result.value.username}" in ${path.relative(ROOT_DIR, dbPath)}.`);
}
db.close();
