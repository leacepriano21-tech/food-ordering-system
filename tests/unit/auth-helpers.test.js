import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { parseCookies } from '../../src/lib/cookies.js';
import { formatOrderNumber, parseOrderNumber } from '../../src/lib/order-number.js';
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from '../../src/lib/passwords.js';
import { createSessionToken, verifySessionToken } from '../../src/lib/session-token.js';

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
