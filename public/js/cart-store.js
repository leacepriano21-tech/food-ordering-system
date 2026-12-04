/**
 * Shopping cart state, saved in localStorage so it survives page reloads.
 * Only menu item ids and quantities are stored. Names and prices always come from the live menu,
 * and the server recomputes every price at checkout anyway.
 */

const STORAGE_KEY = 'kusina-cafe:cart:v1';
export const MAX_QUANTITY = 50;

function isValidLine(line) {
  return (
    line !== null &&
    typeof line === 'object' &&
    Number.isInteger(line.menuItemId) &&
    line.menuItemId > 0 &&
    Number.isInteger(line.quantity) &&
    line.quantity > 0
  );
}

function readStoredLines() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isValidLine)
      .map((line) => ({ menuItemId: line.menuItemId, quantity: Math.min(line.quantity, MAX_QUANTITY) }));
  } catch {
    return []; // storage disabled or corrupted: start with an empty cart
  }
}

export function createCartStore() {
  let lines = readStoredLines();
  const listeners = new Set();

  function notify() {
    for (const listener of listeners) listener();
  }

  function commit(nextLines) {
    lines = nextLines;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
    } catch {
      // Private browsing or full storage: the cart still works for this page view.
    }
    notify();
  }

  function setQuantity(menuItemId, quantity) {
    if (quantity <= 0) {
      remove(menuItemId);
      return;
    }
    const capped = Math.min(quantity, MAX_QUANTITY);
    commit(lines.map((line) => (line.menuItemId === menuItemId ? { ...line, quantity: capped } : line)));
  }

  /** Adds to the cart. Returns false, and changes nothing, when the item is already at the maximum quantity. */
  function add(menuItemId, quantity = 1) {
    const existing = lines.find((line) => line.menuItemId === menuItemId);
    if (existing) {
      if (existing.quantity >= MAX_QUANTITY) return false;
      setQuantity(menuItemId, existing.quantity + quantity);
    } else {
      commit([...lines, { menuItemId, quantity: Math.min(quantity, MAX_QUANTITY) }]);
    }
    return true;
  }

  function remove(menuItemId) {
    commit(lines.filter((line) => line.menuItemId !== menuItemId));
  }

  // Keep several open tabs in sync.
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      lines = readStoredLines();
      notify();
    }
  });

  return {
    getLines: () => lines.map((line) => ({ ...line })),
    getCount: () => lines.reduce((sum, line) => sum + line.quantity, 0),
    add,
    setQuantity,
    remove,
    clear: () => commit([]),
    /** Drops lines whose menu item no longer exists. */
    keepOnly(knownIds) {
      const kept = lines.filter((line) => knownIds.has(line.menuItemId));
      if (kept.length !== lines.length) commit(kept);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
