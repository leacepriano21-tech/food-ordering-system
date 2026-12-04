import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { parseCookies } from '../../src/lib/cookies.js';
import { formatOrderNumber, parseOrderNumber } from '../../src/lib/order-number.js';
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from '../../src/lib/passwords.js';
import { createSessionToken, verifySessionToken } from '../../src/lib/session-token.js';
import { generateTrackingCode, parseTrackingCode } from '../../src/lib/tracking-code.js';

const SECRET = 'unit-test-secret';
const USER = { id: 7, role: 'cashier' };

describe('passwords (scrypt)', () => {
  test('verifies the right password and rejects a wrong one', async () => {
    const hash = await hashPassword('cashier123');
    assert.match(hash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    assert.equal(await verifyPassword('cashier123', hash), true);
    assert.equal(await verifyPassword('cashier124', hash), false);
  });

  test('uses a fresh random salt for every hash', async () => {
    assert.notEqual(await hashPassword('same password'), await hashPassword('same password'));
  });

  test('rejects malformed hashes and never matches the dummy hash', async () => {
    assert.equal(await verifyPassword('anything', 'not-a-hash'), false);
    assert.equal(await verifyPassword('', DUMMY_PASSWORD_HASH), false);
  });

  test('a malformed stored hash matches no password (a too-short key must not compare equal)', async () => {
    const salt = 'ab'.repeat(16);
    const key = 'cd'.repeat(64);
    const malformed = [
      'scrypt$00$zz', // decodes to an empty key: empty buffers would compare as equal
      `scrypt$${salt}$`, // no key
      `scrypt$${salt}$cd`, // 1-byte key: only 1 byte of the derived key would be checked
      `scrypt$${salt}$${key.slice(0, -1)}`, // odd number of hex digits
      `scrypt$${salt}$${key.toUpperCase()}`, // not the lower-case hex hashPassword() writes
      `scrypt$ab$${key}`, // short salt
      `scrypt$${salt}$${key}$extra`,
    ];
    for (const storedHash of malformed) {
      for (const password of ['', 'anything', 'admin123']) {
        assert.equal(await verifyPassword(password, storedHash), false, `${storedHash} / ${password}`);
      }
    }
  });
});

describe('session tokens (HMAC-SHA256)', () => {
  test('round-trips a valid token', () => {
    const token = createSessionToken(USER, SECRET, { now: 1_000 });
    const payload = verifySessionToken(token, SECRET, { now: 1_001 });
    assert.equal(payload.sub, 7);
    assert.equal(payload.role, 'cashier');
  });

  test('rejects expired tokens', () => {
    const token = createSessionToken(USER, SECRET, { now: 1_000, ttlSeconds: 60 });
    assert.equal(verifySessionToken(token, SECRET, { now: 1_060 }), null);
  });

  test('rejects tokens signed with another secret', () => {
    const token = createSessionToken(USER, 'other-secret');
    assert.equal(verifySessionToken(token, SECRET), null);
  });

  test('rejects a token whose payload was edited (e.g. role changed to admin)', () => {
    const [body, signature] = createSessionToken(USER, SECRET).split('.');
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    const forgedBody = Buffer.from(JSON.stringify({ ...payload, role: 'admin', sub: 1 })).toString('base64url');
    assert.equal(verifySessionToken(`${forgedBody}.${signature}`, SECRET), null);
  });

  test('rejects garbage', () => {
    for (const token of [undefined, '', 'abc', 'a.b.c', '.', 'x.']) {
      assert.equal(verifySessionToken(token, SECRET), null);
    }
  });
});

describe('parseCookies', () => {
  test('parses a Cookie header', () => {
    const cookies = parseCookies('theme=dark; fos_session=abc.def; empty=; quoted="x%20y"');
    assert.equal(cookies.theme, 'dark');
    assert.equal(cookies.fos_session, 'abc.def');
    assert.equal(cookies.empty, '');
    assert.equal(cookies.quoted, 'x y');
  });

  test('handles missing headers and keeps the first duplicate', () => {
    assert.deepEqual({ ...parseCookies(undefined) }, {});
    assert.equal(parseCookies('a=1; a=2').a, '1');
  });
});

describe('order numbers', () => {
  test('formats ids as ORD-0001 and parses them back', () => {
    assert.equal(formatOrderNumber(1), 'ORD-0001');
    assert.equal(formatOrderNumber(12_345), 'ORD-12345');
    assert.equal(parseOrderNumber('ORD-0001'), 1);
    assert.equal(parseOrderNumber(' ord-0042 '), 42);
    assert.equal(parseOrderNumber('ORD-12345'), 12_345);
  });

  test('rejects malformed or non-canonical numbers', () => {
    for (const value of ['ORD-0000', 'ORD-001', 'ORD-00001', 'ORD-1', '0001', 'ORD-ABCD', '', null, 42]) {
      assert.equal(parseOrderNumber(value), null, `should reject ${value}`);
    }
  });
});

describe('tracking codes', () => {
  const FORMAT = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

  test('are random XXXX-XXXX-XXXX codes from the Crockford Base32 alphabet', () => {
    const codes = Array.from({ length: 500 }, () => generateTrackingCode());
    for (const code of codes) assert.match(code, FORMAT);
    assert.equal(new Set(codes).size, codes.length, 'no repeats');
  });

  test('parse what customers type: any case, with or without dashes, O as 0 and I or L as 1', () => {
    assert.equal(parseTrackingCode('7K3M-Q9TX-2HWD'), '7K3M-Q9TX-2HWD');
    assert.equal(parseTrackingCode(' 7k3m q9tx 2hwd '), '7K3M-Q9TX-2HWD');
    assert.equal(parseTrackingCode('7K3MQ9TX2HWD'), '7K3M-Q9TX-2HWD');
    assert.equal(parseTrackingCode('O1IL-0000-0000'), '0111-0000-0000');
  });

  test('reject anything else, including order numbers', () => {
    for (const value of ['ORD-0001', '7K3M-Q9TX-2HW', '7K3M-Q9TX-2HWDX', 'UUUU-UUUU-UUUU', '', null, 42]) {
      assert.equal(parseTrackingCode(value), null, `should reject ${value}`);
    }
  });
});
