import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { allowedNextStatuses, canTransition, isTerminalStatus, isValidStatus, ORDER_STATUSES } from '../../src/lib/status.js';

describe('order status transitions', () => {
  test('allows the normal workflow: pending → preparing → ready → completed', () => {
    assert.ok(canTransition('pending', 'preparing'));
    assert.ok(canTransition('preparing', 'ready'));
    assert.ok(canTransition('ready', 'completed'));
  });

  test('allows cancelling only while pending or preparing', () => {
    assert.ok(canTransition('pending', 'cancelled'));
    assert.ok(canTransition('preparing', 'cancelled'));
    assert.equal(canTransition('ready', 'cancelled'), false);
    assert.equal(canTransition('completed', 'cancelled'), false);
  });

  test('rejects skipping steps, going backwards and staying put', () => {
    const invalid = [
      ['pending', 'ready'],
      ['pending', 'completed'],
      ['preparing', 'completed'],
      ['ready', 'preparing'],
      ['preparing', 'pending'],
      ['pending', 'pending'],
      ['completed', 'completed'],
    ];
    for (const [from, to] of invalid) {
      assert.equal(canTransition(from, to), false, `${from} → ${to} should be rejected`);
    }
  });

  test('completed and cancelled are final', () => {
    assert.deepEqual(allowedNextStatuses('completed'), []);
    assert.deepEqual(allowedNextStatuses('cancelled'), []);
    assert.ok(isTerminalStatus('completed'));
    assert.ok(isTerminalStatus('cancelled'));
    assert.equal(isTerminalStatus('ready'), false);
  });

  test('lists the next statuses for each state', () => {
    assert.deepEqual(allowedNextStatuses('pending'), ['preparing', 'cancelled']);
    assert.deepEqual(allowedNextStatuses('preparing'), ['ready', 'cancelled']);
    assert.deepEqual(allowedNextStatuses('ready'), ['completed']);
  });

  test('handles unknown statuses safely, including inherited object keys', () => {
    for (const value of ['shipped', '', undefined, null, 'constructor', '__proto__', 'toString']) {
      assert.deepEqual(allowedNextStatuses(value), []);
      assert.equal(canTransition(value, 'pending'), false);
      assert.equal(isValidStatus(value), false);
    }
  });

  test('returns a copy, so callers cannot change the workflow', () => {
    const next = allowedNextStatuses('pending');
    next.push('completed');
    assert.equal(canTransition('pending', 'completed'), false);
  });

  test('knows all five statuses', () => {
    assert.deepEqual(ORDER_STATUSES, ['pending', 'preparing', 'ready', 'completed', 'cancelled']);
  });
});
