/**
 * Minimal signed session tokens (similar in spirit to a JWT with HS256, without the extra features).
 *
 *   token = base64url(JSON payload) + "." + base64url(HMAC-SHA256(payload part, secret))
 *
 * The token lives in an httpOnly cookie, so page scripts cannot read it. The signature stops
 * anyone from editing the payload (e.g. changing their role) without knowing the server secret.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_TTL_SECONDS = 8 * 60 * 60; // one work shift

function sign(data, secret) {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

export function nowInSeconds() {
  return Math.floor(Date.now() / 1000);
}

/** Creates a token for a staff user that expires after `ttlSeconds`. */
export function createSessionToken(user, secret, { ttlSeconds = SESSION_TTL_SECONDS, now = nowInSeconds() } = {}) {
  const payload = { sub: user.id, role: user.role, iat: now, exp: now + ttlSeconds };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body, secret)}`;
}

/** Returns the payload of a valid, unexpired token, or null for anything else. */
export function verifySessionToken(token, secret, { now = nowInSeconds() } = {}) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, signature] = parts;

  const expected = Buffer.from(sign(body, secret), 'base64url');
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || !Number.isSafeInteger(payload.sub) || typeof payload.exp !== 'number' || payload.exp <= now) {
    return null;
  }
  return payload;
}
