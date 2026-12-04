/**
 * Tracking codes let customers check their order without an account, e.g. 7K3M-Q9TX-2HWD.
 *
 * Order numbers (ORD-0001) count up, so anyone could try them one by one. A tracking code is random instead:
 * 12 characters from a 32-character alphabet = 60 bits, far too many combinations to guess someone else's order.
 * The alphabet is Crockford's Base32 (digits and letters without I, L, O and U), which is easy to read out and type.
 */
import { randomBytes } from 'node:crypto';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 12;
const GROUP_PATTERN = /.{4}/g;

export function generateTrackingCode() {
  // 256 is a multiple of 32, so `byte % 32` picks every character with the same probability.
  const characters = [...randomBytes(CODE_LENGTH)].map((byte) => ALPHABET[byte % ALPHABET.length]);
  return characters.join('').match(GROUP_PATTERN).join('-');
}

/**
 * Normalizes what a customer typed (any case, with or without dashes or spaces) to the stored XXXX-XXXX-XXXX form.
 * Like Crockford's decoder, it reads O as 0 and I or L as 1. Returns null if the value cannot be a tracking code.
 */
export function parseTrackingCode(value) {
  if (typeof value !== 'string') return null;
  const compact = value.replace(/[\s-]/g, '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1');
  if (compact.length !== CODE_LENGTH || [...compact].some((character) => !ALPHABET.includes(character))) return null;
  return compact.match(GROUP_PATTERN).join('-');
}
