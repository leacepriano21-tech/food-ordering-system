import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));

/** Used only when SESSION_SECRET is not set and we are NOT in production. Never use it for real deployments. */
export const DEV_SESSION_SECRET = 'dev-only-insecure-session-secret-change-me';

const DEFAULT_PORT = 3000;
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

function parsePort(value) {
  if (value === undefined || value === '') return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be a whole number between 0 and 65535 (got "${value}").`);
  }
  return port;
}

/** Reads and validates all runtime settings. Throws with a clear message when a setting is unusable. */
export function loadConfig(env = process.env) {
  const isProduction = env.NODE_ENV === 'production';
  let sessionSecret = env.SESSION_SECRET || '';
  let usingDevSecret = false;

  if (!sessionSecret) {
    if (isProduction) {
      throw new Error('SESSION_SECRET must be set when NODE_ENV=production. See .env.example.');
    }
    sessionSecret = DEV_SESSION_SECRET;
    usingDevSecret = true;
  } else if (isProduction && sessionSecret.length < MIN_PRODUCTION_SECRET_LENGTH) {
    throw new Error(`SESSION_SECRET must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters in production.`);
  }

  return {
    port: parsePort(env.PORT),
    dbPath: resolveDbPath(env),
    sessionSecret,
    usingDevSecret,
    isProduction,
  };
}
