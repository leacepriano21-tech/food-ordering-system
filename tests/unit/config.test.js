import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import * as config from '../../src/config.js';
import { createSessionToken, verifySessionToken } from '../../src/lib/session-token.js';

const { loadConfig } = config;
const STRONG_SECRET = 'a'.repeat(32);

describe('loadConfig: session secret', () => {
  test('without SESSION_SECRET in development, generates a random secret for each process', () => {
    const first = loadConfig({});
    const second = loadConfig({ NODE_ENV: 'development' });

    assert.equal(first.usingGeneratedSecret, true);
    assert.match(first.sessionSecret, /^[0-9a-f]{64}$/);
    assert.notEqual(first.sessionSecret, second.sessionSecret);
  });

  test('no development secret is published in the code any more', () => {
    assert.equal('DEV_SESSION_SECRET' in config, false);
  });

  test('a session signed with the old published development secret is rejected', () => {
    const oldPublishedSecret = 'dev-only-insecure-session-secret-change-me';
    const forged = createSessionToken({ id: 1, role: 'admin' }, oldPublishedSecret);
    assert.equal(verifySessionToken(forged, loadConfig({}).sessionSecret), null);
  });

  test('uses SESSION_SECRET when it is set', () => {
    const settings = loadConfig({ SESSION_SECRET: 'my-own-secret' });
    assert.equal(settings.sessionSecret, 'my-own-secret');
    assert.equal(settings.usingGeneratedSecret, false);
  });

  test('refuses to start in production without a strong secret, whatever the letter case of NODE_ENV', () => {
    for (const NODE_ENV of ['production', 'Production', ' PRODUCTION ']) {
      assert.throws(() => loadConfig({ NODE_ENV }), /SESSION_SECRET must be set/, NODE_ENV);
      assert.throws(() => loadConfig({ NODE_ENV, SESSION_SECRET: 'too-short' }), /at least 32 characters/, NODE_ENV);
      assert.equal(loadConfig({ NODE_ENV, SESSION_SECRET: STRONG_SECRET }).isProduction, true, NODE_ENV);
    }
  });
});

describe('loadConfig: network and time zone', () => {
  test('listens on 127.0.0.1 unless HOST is set', () => {
    assert.equal(loadConfig({}).host, '127.0.0.1');
    assert.equal(loadConfig({ HOST: '0.0.0.0' }).host, '0.0.0.0');
  });

  test('"today" follows Asia/Manila unless BUSINESS_TIME_ZONE is set, and rejects unknown zones', () => {
    assert.equal(loadConfig({}).timeZone, 'Asia/Manila');
    assert.equal(loadConfig({ BUSINESS_TIME_ZONE: 'Asia/Singapore' }).timeZone, 'Asia/Singapore');
    assert.throws(() => loadConfig({ BUSINESS_TIME_ZONE: 'Mars/Olympus_Mons' }), /BUSINESS_TIME_ZONE/);
  });

  test('validates PORT', () => {
    assert.equal(loadConfig({}).port, 3000);
    assert.equal(loadConfig({ PORT: '0' }).port, 0);
    assert.throws(() => loadConfig({ PORT: 'eighty' }), /PORT/);
  });
});
