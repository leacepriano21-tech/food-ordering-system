import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isValidTimeZone } from './lib/time-zone.js';

export const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));

/** "Today" on the orders board and in the sales summary follows the café's time zone, not the server's. */
export const DEFAULT_TIME_ZONE = 'Asia/Manila';

const DEFAULT_PORT = 3000;
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_DB_PATH = 'data/app.db';
const MIN_PRODUCTION_SECRET_LENGTH = 32;

/** Loads variables from `.env` in the project root (if present) without overriding real environment variables. */
export function loadEnvFile() {
  const envFile = path.join(ROOT_DIR, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}

export function resolveDbPath(env = process.env) {
  return path.resolve(ROOT_DIR, env.DB_PATH || DEFAULT_DB_PATH);
}

/** NODE_ENV=production in any letter case (e.g. "Production") counts. Everything else is development. */
export function isProductionEnv(env = process.env) {
  return String(env.NODE_ENV ?? '').trim().toLowerCase() === 'production';
}

function parsePort(value) {
  if (value === undefined || value === '') return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be a whole number between 0 and 65535 (got "${value}").`);
  }
  return port;
}

function parseTimeZone(value) {
  if (value === undefined || value === '') return DEFAULT_TIME_ZONE;
  if (!isValidTimeZone(value)) {
    throw new Error(`BUSINESS_TIME_ZONE must be an IANA time zone name such as Asia/Manila (got "${value}").`);
  }
  return value;
}

/** Reads and validates all runtime settings. Throws with a clear message when a setting is unusable. */
export function loadConfig(env = process.env) {
  const isProduction = isProductionEnv(env);
  let sessionSecret = env.SESSION_SECRET || '';
  let usingGeneratedSecret = false;

  if (!sessionSecret) {
    if (isProduction) {
      throw new Error('SESSION_SECRET must be set when NODE_ENV=production. See .env.example.');
    }
    // Development without a secret: generate a random one for this process only. No value published in the
    // repository can sign a valid session; the cost is that staff are logged out whenever the server restarts.
    sessionSecret = randomBytes(32).toString('hex');
    usingGeneratedSecret = true;
  } else if (isProduction && sessionSecret.length < MIN_PRODUCTION_SECRET_LENGTH) {
    throw new Error(`SESSION_SECRET must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters in production.`);
  }

  return {
    port: parsePort(env.PORT),
    host: env.HOST || DEFAULT_HOST,
    dbPath: resolveDbPath(env),
    sessionSecret,
    usingGeneratedSecret,
    isProduction,
    timeZone: parseTimeZone(env.BUSINESS_TIME_ZONE),
  };
}
