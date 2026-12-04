/**
 * Password hashing with Node's built-in scrypt (a memory-hard key derivation function).
 * Stored format: scrypt$<salt hex>$<derived key hex>  — every hash has its own random 16-byte salt.
 */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const SALT_BYTES = 16;
const KEY_LENGTH = 64;
const SCHEME = 'scrypt';
const SALT_HEX = new RegExp(`^[0-9a-f]{${SALT_BYTES * 2}}$`);
const KEY_HEX = new RegExp(`^[0-9a-f]{${KEY_LENGTH * 2}}$`);

/**
 * A well-formed hash that matches no password. Login verifies against it when the username does not exist,
 * so both cases take about the same time and do not reveal which usernames are real.
 */
export const DUMMY_PASSWORD_HASH = `${SCHEME}$${'0'.repeat(SALT_BYTES * 2)}$${'0'.repeat(KEY_LENGTH * 2)}`;

export async function hashPassword(password) {
  const salt = randomBytes(SALT_BYTES);
  const key = await scryptAsync(password, salt, KEY_LENGTH);
  return `${SCHEME}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password, storedHash) {
  const parts = String(storedHash).split('$');
  const [scheme, saltHex, keyHex] = parts;
  // Accept only the exact format hashPassword() writes. A malformed hash such as "scrypt$00$zz" would otherwise
  // decode to an empty key, and two empty buffers compare as equal, so any password would match.
  if (parts.length !== 3 || scheme !== SCHEME || !SALT_HEX.test(saltHex) || !KEY_HEX.test(keyHex)) return false;

  const expected = Buffer.from(keyHex, 'hex');
  const actual = await scryptAsync(password, Buffer.from(saltHex, 'hex'), KEY_LENGTH);
  return timingSafeEqual(actual, expected);
}
