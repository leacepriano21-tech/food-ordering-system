import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isValidTimeZone, startOfLocalDay } from '../../src/lib/time-zone.js';
import { periodStartIso } from '../../src/services/sales-service.js';

const MANILA = 'Asia/Manila'; // UTC+8 all year

describe('startOfLocalDay', () => {
  test('finds midnight in Manila, whatever time zone the server itself uses', () => {
    // 23:30 on 10 March in Manila → that day began at 16:00 UTC on 9 March.
    assert.equal(startOfLocalDay(new Date('2026-03-10T15:30:00Z'), MANILA).toISOString(), '2026-03-09T16:00:00.000Z');
    // 00:30 on 11 March in Manila (still 10 March in UTC) → a new day began at 16:00 UTC on 10 March.
    assert.equal(startOfLocalDay(new Date('2026-03-10T16:30:00Z'), MANILA).toISOString(), '2026-03-10T16:00:00.000Z');
    // Exactly midnight belongs to the new day.
    assert.equal(startOfLocalDay(new Date('2026-03-10T16:00:00Z'), MANILA).toISOString(), '2026-03-10T16:00:00.000Z');
  });

  test('goes back whole days across month and year ends', () => {
    assert.equal(startOfLocalDay(new Date('2026-01-03T04:00:00Z'), MANILA, 6).toISOString(), '2025-12-27T16:00:00.000Z');
  });

  test('handles daylight saving time in zones that have it', () => {
    // New York switched to summer time at 02:00 on 8 March 2026, so that day began at 00:00 EST (05:00 UTC).
    const newYork = 'America/New_York';
    assert.equal(startOfLocalDay(new Date('2026-03-08T16:00:00Z'), newYork).toISOString(), '2026-03-08T05:00:00.000Z');
    assert.equal(startOfLocalDay(new Date('2026-03-09T16:00:00Z'), newYork).toISOString(), '2026-03-09T04:00:00.000Z');
    // And back to winter time on 1 November 2026: that day began at 00:00 EDT (04:00 UTC).
    assert.equal(startOfLocalDay(new Date('2026-11-01T18:00:00Z'), newYork).toISOString(), '2026-11-01T04:00:00.000Z');
  });

  test('isValidTimeZone accepts IANA names only', () => {
    assert.equal(isValidTimeZone('Asia/Manila'), true);
    assert.equal(isValidTimeZone('UTC'), true);
    for (const value of ['Asia/Atlantis', '', null, 8]) assert.equal(isValidTimeZone(value), false, String(value));
  });
});

describe('periodStartIso', () => {
  const now = new Date('2026-03-10T16:30:00Z'); // 00:30 on 11 March in Manila

  test('today and the last 7 days start at midnight in the business time zone', () => {
    assert.equal(periodStartIso('today', now, MANILA), '2026-03-10T16:00:00.000Z');
    assert.equal(periodStartIso('week', now, MANILA), '2026-03-04T16:00:00.000Z');
    assert.equal(periodStartIso('today', now, 'UTC'), '2026-03-10T00:00:00.000Z');
  });

  test('all time has no start', () => {
    assert.equal(periodStartIso('all', now, MANILA), '0000-01-01T00:00:00.000Z');
  });
});
