import { withTransaction } from '../db/connection.js';
import { HttpError } from '../lib/http-error.js';

function toCategory(row) {
  return { id: row.id, name: row.name, slug: row.slug, sortOrder: row.sort_order };
}

function toMenuItem(row) {
  return {
    id: row.id,
    categoryId: row.category_id,
    name: row.name,
    description: row.description,
    priceCents: row.price_cents,
    isAvailable: row.is_available === 1,
    updatedAt: row.updated_at,
  };
}

export function listCategories(db) {
  return db
    .prepare('SELECT id, name, slug, sort_order FROM categories ORDER BY sort_order, name')
    .all()
    .map(toCategory);
}

export function listMenuItems(db) {
  return db
    .prepare(
      `SELECT mi.*
         FROM menu_items AS mi
         JOIN categories AS c ON c.id = mi.category_id
        ORDER BY c.sort_order, mi.id`,
    )
    .all()
    .map(toMenuItem);
}

/** The full menu, including sold-out items (the storefront shows them as "Sold out"). */
export function getMenu(db) {
  return { categories: listCategories(db), items: listMenuItems(db) };
}

export function getMenuItem(db, id) {
  const row = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(id);
  return row ? toMenuItem(row) : null;
}

/** Loads the given menu items (unknown ids are simply left out). */
export function findMenuItemsByIds(db, ids) {
  const statement = db.prepare('SELECT * FROM menu_items WHERE id = ?');
  return ids.map((id) => statement.get(id)).filter(Boolean).map(toMenuItem);
}

function assertCategoryExists(db, categoryId) {
  const category = db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId);
  if (!category) {
    throw new HttpError(422, 'Please check the highlighted fields.', {
      fields: { categoryId: 'Choose a valid category.' },
    });
  }
}

function assertNameIsFree(db, { categoryId, name, exceptId = 0 }) {
  const clash = db
    .prepare('SELECT id FROM menu_items WHERE category_id = ? AND name = ? COLLATE NOCASE AND id <> ?')
    .get(categoryId, name, exceptId);
  if (clash) {
    throw new HttpError(409, 'An item with this name already exists in this category.', {
      fields: { name: 'An item with this name already exists in this category.' },
    });
  }
}

/** Adds a menu item. `input` must come from validateMenuItemInput(). */
export function createMenuItem(db, input) {
  return withTransaction(db, () => {
    assertCategoryExists(db, input.categoryId);
    assertNameIsFree(db, input);
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO menu_items (category_id, name, description, price_cents, is_available)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(input.categoryId, input.name, input.description, input.priceCents, input.isAvailable ? 1 : 0);
    return getMenuItem(db, Number(lastInsertRowid));
  });
}

/** Applies a partial update. `changes` must come from validateMenuItemInput(body, { partial: true }). */
export function updateMenuItem(db, id, changes) {
  return withTransaction(db, () => {
    const current = getMenuItem(db, id);
    if (!current) throw new HttpError(404, 'Menu item not found.');

    const next = { ...current, ...changes };
    if (changes.categoryId !== undefined) assertCategoryExists(db, next.categoryId);
    if (changes.name !== undefined || changes.categoryId !== undefined) {
      assertNameIsFree(db, { categoryId: next.categoryId, name: next.name, exceptId: id });
    }

    db.prepare(
      `UPDATE menu_items
          SET category_id = ?, name = ?, description = ?, price_cents = ?, is_available = ?,
              updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?`,
    ).run(next.categoryId, next.name, next.description, next.priceCents, next.isAvailable ? 1 : 0, id);

    return getMenuItem(db, id);
  });
}
