/**
 * Request validation. Each validator returns either
 *   { ok: true,  value }   — cleaned, normalized data that is safe to use, or
 *   { ok: false, errors }  — an object of { fieldName: 'human-readable message' }.
 * Validators never throw for bad input.
 */
import { mergeLines, ORDER_TYPES } from './pricing.js';
import { isValidStatus, ORDER_STATUSES } from './status.js';

const LIMITS = Object.freeze({
  customerNameMin: 2,
  customerNameMax: 80,
  addressMin: 10,
  addressMax: 200,
  notesMax: 200,
  maxCartLines: 30,
  maxQuantity: 50,
  menuNameMin: 2,
  menuNameMax: 80,
  menuDescriptionMax: 200,
  minPriceCents: 100, // ₱1.00
  maxPriceCents: 1_000_000, // ₱10,000.00
  usernameMax: 50,
  passwordMin: 8, // for new passwords set with `npm run set-password`
  passwordMax: 200,
});

export const STAFF_ROLES = Object.freeze(['admin', 'cashier']);

/** Random key the browser sends with a checkout, so a retried request does not create a second order. */
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const USERNAME_PATTERN = /^[a-z0-9._-]+$/;

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

/** Trims text and collapses runs of whitespace to a single space. Non-strings become ''. */
function cleanText(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

function toResult(errors, value) {
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, value };
}

/**
 * Normalizes a Philippine mobile number to the local 11-digit form (09XXXXXXXXX).
 * Accepts spaces, dashes, dots and brackets, and the +63 / 63 country-code forms. Returns null if invalid.
 */
export function normalizePhMobile(value) {
  if (typeof value !== 'string') return null;
  const compact = value.replace(/[\s().-]/g, '');
  const match = /^(?:\+?63|0)(9\d{9})$/.exec(compact);
  return match ? `0${match[1]}` : null;
}

function validateCartItems(items, errors) {
  if (!Array.isArray(items) || items.length === 0) {
    errors.items = 'Your cart is empty.';
    return [];
  }
  if (items.length > LIMITS.maxCartLines) {
    errors.items = `An order can include at most ${LIMITS.maxCartLines} different items.`;
    return [];
  }

  const quantityMessage = `Each item needs a valid menu item and a quantity from 1 to ${LIMITS.maxQuantity}.`;
  const lines = [];
  for (const entry of items) {
    const valid =
      isPlainObject(entry) &&
      isPositiveInteger(entry.menuItemId) &&
      Number.isInteger(entry.quantity) &&
      entry.quantity >= 1 &&
      entry.quantity <= LIMITS.maxQuantity;
    if (!valid) {
      errors.items = quantityMessage;
      return [];
    }
    // Only the id and quantity are kept. Any price, name or total sent by the browser is ignored on purpose.
    lines.push({ menuItemId: entry.menuItemId, quantity: entry.quantity });
  }

  const merged = mergeLines(lines);
  if (merged.some((line) => line.quantity > LIMITS.maxQuantity)) {
    errors.items = quantityMessage;
    return [];
  }
  return merged;
}

/** Validates the checkout form sent to POST /api/orders. */
export function validateOrderInput(body) {
  if (!isPlainObject(body)) {
    return { ok: false, errors: { body: 'Send the order as a JSON object.' } };
  }
  const errors = {};

  const customerName = cleanText(body.customerName);
  if (customerName.length < LIMITS.customerNameMin) {
    errors.customerName = 'Please enter your name.';
  } else if (customerName.length > LIMITS.customerNameMax) {
    errors.customerName = `Name must be ${LIMITS.customerNameMax} characters or fewer.`;
  }

  const contactNumber = normalizePhMobile(body.contactNumber);
  if (!contactNumber) {
    errors.contactNumber = 'Enter a valid PH mobile number, e.g. 0917 123 4567.';
  }

  const { orderType } = body;
  if (!ORDER_TYPES.includes(orderType)) {
    errors.orderType = 'Choose pick-up or delivery.';
  }

  // The address is only required (and only stored) for delivery orders.
  let deliveryAddress = null;
  if (orderType === 'delivery') {
    const address = cleanText(body.deliveryAddress);
    if (address.length < LIMITS.addressMin) {
      errors.deliveryAddress = 'Please enter your complete delivery address.';
    } else if (address.length > LIMITS.addressMax) {
      errors.deliveryAddress = `Address must be ${LIMITS.addressMax} characters or fewer.`;
    } else {
      deliveryAddress = address;
    }
  }

  let notes = '';
  if (body.notes !== undefined && body.notes !== null) {
    if (typeof body.notes !== 'string') {
      errors.notes = 'Notes must be text.';
    } else {
      notes = body.notes.trim();
      if (notes.length > LIMITS.notesMax) {
        errors.notes = `Notes must be ${LIMITS.notesMax} characters or fewer.`;
      }
    }
  }

  const items = validateCartItems(body.items, errors);

  // Optional: the total the customer was shown. If prices changed since, the server rejects the order (409)
  // instead of charging a different amount.
  let expectedTotalCents = null;
  if (body.expectedTotalCents !== undefined && body.expectedTotalCents !== null) {
    if (!Number.isSafeInteger(body.expectedTotalCents) || body.expectedTotalCents < 0) {
      errors.expectedTotalCents = 'The expected total must be a whole number of centavos.';
    } else {
      expectedTotalCents = body.expectedTotalCents;
    }
  }

  // Optional: the same key on a retry returns the order that was already placed.
  let idempotencyKey = null;
  if (body.idempotencyKey !== undefined && body.idempotencyKey !== null) {
    if (typeof body.idempotencyKey !== 'string' || !IDEMPOTENCY_KEY_PATTERN.test(body.idempotencyKey)) {
      errors.idempotencyKey = 'The checkout key must be 16 to 64 letters, digits, dashes or underscores.';
    } else {
      idempotencyKey = body.idempotencyKey;
    }
  }

  return toResult(errors, {
    customerName,
    contactNumber,
    orderType,
    deliveryAddress,
    notes,
    items,
    expectedTotalCents,
    idempotencyKey,
  });
}

/**
 * Validates a menu item for create (all fields) or update (`partial: true`, only the fields sent).
 * Prices are whole centavos, e.g. 14500 for ₱145.00.
 */
export function validateMenuItemInput(body, { partial = false } = {}) {
  if (!isPlainObject(body)) {
    return { ok: false, errors: { body: 'Send the menu item as a JSON object.' } };
  }
  const errors = {};
  const value = {};
  const shouldCheck = (key) => !partial || body[key] !== undefined;

  if (shouldCheck('name')) {
    const name = cleanText(body.name);
    if (name.length < LIMITS.menuNameMin || name.length > LIMITS.menuNameMax) {
      errors.name = `Name must be ${LIMITS.menuNameMin}–${LIMITS.menuNameMax} characters.`;
    } else {
      value.name = name;
    }
  }

  if (shouldCheck('description')) {
    if (body.description != null && typeof body.description !== 'string') {
      errors.description = 'Description must be text.';
    } else {
      const description = cleanText(body.description);
      if (description.length > LIMITS.menuDescriptionMax) {
        errors.description = `Description must be ${LIMITS.menuDescriptionMax} characters or fewer.`;
      } else {
        value.description = description;
      }
    }
  }

  if (shouldCheck('priceCents')) {
    const { priceCents } = body;
    if (!Number.isSafeInteger(priceCents) || priceCents < LIMITS.minPriceCents || priceCents > LIMITS.maxPriceCents) {
      errors.priceCents = 'Price must be between ₱1.00 and ₱10,000.00.';
    } else {
      value.priceCents = priceCents;
    }
  }

  if (shouldCheck('categoryId')) {
    if (!isPositiveInteger(body.categoryId)) {
      errors.categoryId = 'Choose a category.';
    } else {
      value.categoryId = body.categoryId;
    }
  }

  if (body.isAvailable !== undefined) {
    if (typeof body.isAvailable !== 'boolean') {
      errors.isAvailable = 'Availability must be true or false.';
    } else {
      value.isAvailable = body.isAvailable;
    }
  } else if (!partial) {
    value.isAvailable = true;
  }

  if (partial && Object.keys(errors).length === 0 && Object.keys(value).length === 0) {
    errors.body = 'Nothing to update.';
  }

  return toResult(errors, value);
}

/** Validates PATCH /api/admin/orders/:orderNumber/status bodies. */
export function validateStatusUpdate(body) {
  if (!isPlainObject(body) || !isValidStatus(body.status)) {
    return { ok: false, errors: { status: `Status must be one of: ${ORDER_STATUSES.join(', ')}.` } };
  }
  return { ok: true, value: { status: body.status } };
}

/** Validates the staff login form. Usernames are case-insensitive. */
export function validateCredentials(body) {
  const errors = {};
  const username = isPlainObject(body) ? cleanText(body.username).toLowerCase() : '';
  const password = isPlainObject(body) && typeof body.password === 'string' ? body.password : '';

  if (!username || username.length > LIMITS.usernameMax) errors.username = 'Enter your username.';
  if (!password || password.length > LIMITS.passwordMax) errors.password = 'Enter your password.';

  return toResult(errors, { username, password });
}

/**
 * Validates a staff account for `npm run set-password`. The role may be left out when changing an existing
 * account's password. Usernames are stored in lower case because login lower-cases them.
 */
export function validateStaffAccount({ username, password, role }) {
  const errors = {};
  const cleanUsername = typeof username === 'string' ? username.trim().toLowerCase() : '';

  if (!cleanUsername || cleanUsername.length > LIMITS.usernameMax || !USERNAME_PATTERN.test(cleanUsername)) {
    errors.username = `Usernames are 1 to ${LIMITS.usernameMax} letters, digits, dots, dashes or underscores.`;
  }
  if (typeof password !== 'string' || password.length < LIMITS.passwordMin || password.length > LIMITS.passwordMax) {
    errors.password = `Passwords must be ${LIMITS.passwordMin} to ${LIMITS.passwordMax} characters.`;
  }
  if (role !== undefined && !STAFF_ROLES.includes(role)) {
    errors.role = `Role must be one of: ${STAFF_ROLES.join(', ')}.`;
  }

  return toResult(errors, { username: cleanUsername, password, role });
}
