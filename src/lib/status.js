/**
 * Order status workflow (a small state machine):
 *
 *   pending ──► preparing ──► ready ──► completed
 *      │            │
 *      └────────────┴──► cancelled
 */

export const ORDER_STATUSES = Object.freeze(['pending', 'preparing', 'ready', 'completed', 'cancelled']);
export const ACTIVE_STATUSES = Object.freeze(['pending', 'preparing', 'ready']);

const TRANSITIONS = Object.freeze({
  pending: Object.freeze(['preparing', 'cancelled']),
  preparing: Object.freeze(['ready', 'cancelled']),
  ready: Object.freeze(['completed']),
  completed: Object.freeze([]),
  cancelled: Object.freeze([]),
});

export function isValidStatus(status) {
  return ORDER_STATUSES.includes(status);
}

/** Statuses an order may move to next. Unknown statuses have no valid moves. */
export function allowedNextStatuses(currentStatus) {
  return Object.hasOwn(TRANSITIONS, currentStatus) ? [...TRANSITIONS[currentStatus]] : [];
}

export function canTransition(fromStatus, toStatus) {
  return allowedNextStatuses(fromStatus).includes(toStatus);
}

export function isTerminalStatus(status) {
  return isValidStatus(status) && allowedNextStatuses(status).length === 0;
}
