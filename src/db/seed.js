/**
 * Demo data: a fictional café menu, two demo staff accounts and a few sample orders.
 * Used by `npm run seed` (see reset.js) and automatically by `npm start` when the database is empty.
 * In production only the menu is inserted: no demo accounts with published passwords and no sample orders.
 */
import { hashPassword } from '../lib/passwords.js';
import { validateOrderInput } from '../lib/validation.js';
import { placeOrder, updateOrderStatus } from '../services/order-service.js';
import { insertUser } from '../services/user-service.js';
import { applySchema, withTransaction } from './connection.js';

const CATEGORIES = [
  { slug: 'rice-meals', name: 'Rice Meals' },
  { slug: 'noodles', name: 'Noodles' },
  { slug: 'snacks', name: 'Snacks' },
  { slug: 'drinks', name: 'Drinks' },
];

// Prices are in pesos here for readability and converted to centavos when inserted.
const MENU_ITEMS = [
  { category: 'rice-meals', name: 'Chicken Adobo Rice', price: 145, description: 'Chicken braised in soy sauce, vinegar and garlic, served with steamed rice.' },
  { category: 'rice-meals', name: 'Pork Sisig Rice Bowl', price: 165, description: 'Sizzling chopped pork with onions, chili and calamansi, topped with an egg.' },
  { category: 'rice-meals', name: 'Tapsilog', price: 155, description: 'Cured beef tapa, garlic fried rice and a sunny-side-up egg.' },
  { category: 'rice-meals', name: 'Daing na Bangus', price: 150, description: 'Vinegar-marinated milkfish fried until crisp, with garlic rice and egg.' },
  { category: 'noodles', name: 'Pancit Canton', price: 120, description: 'Stir-fried egg noodles with vegetables, pork and shrimp.' },
  { category: 'noodles', name: 'Pancit Bihon', price: 110, description: 'Rice noodles tossed with chicken, cabbage and carrots.' },
  { category: 'noodles', name: 'Lomi', price: 115, description: 'Thick egg noodles in a rich pork broth with kikiam and egg.' },
  { category: 'noodles', name: 'Pancit Palabok', price: 125, description: 'Rice noodles in shrimp sauce with chicharon, egg and spring onions.', available: false },
  { category: 'snacks', name: 'Lumpiang Shanghai (8 pcs)', price: 95, description: 'Crispy pork spring rolls with sweet chili dip.' },
  { category: 'snacks', name: 'Turon (2 pcs)', price: 50, description: 'Banana and jackfruit wrapped in spring roll wrapper and caramelized.' },
  { category: 'snacks', name: 'Ensaymada', price: 65, description: 'Soft, buttery brioche topped with sugar and grated cheese.' },
  { category: 'snacks', name: 'Puto Cheese (6 pcs)', price: 60, description: 'Steamed rice cakes topped with cheese.' },
  { category: 'drinks', name: 'Iced Kapeng Barako', price: 85, description: 'Bold Batangas coffee served over ice.' },
  { category: 'drinks', name: 'Calamansi Juice', price: 60, description: 'Freshly squeezed calamansi, lightly sweetened.' },
  { category: 'drinks', name: "Sago't Gulaman", price: 55, description: 'Brown sugar syrup with tapioca pearls and gulaman jelly.' },
  { category: 'drinks', name: 'Mango Shake', price: 95, description: 'Ripe Philippine mangoes blended with ice.' },
];

/** DEMO ONLY. These well-known passwords exist so reviewers can try the staff screens. Never deploy them. */
const DEMO_USERS = [
  { username: 'admin', password: 'admin123', role: 'admin' },
  { username: 'cashier', password: 'cashier123', role: 'cashier' },
];

// Sample orders so the staff board and sales summary are not empty on first run.
// `status` is reached through the normal workflow; `minutesAgo` backdates the order for a realistic board.
const SAMPLE_ORDERS = [
  {
    status: 'completed',
    minutesAgo: 95,
    customerName: 'Juan Dela Cruz',
    contactNumber: '0917 000 0001',
    orderType: 'pickup',
    items: [['Tapsilog', 2], ['Iced Kapeng Barako', 2]],
  },
  {
    status: 'completed',
    minutesAgo: 70,
    customerName: 'Maria Santos',
    contactNumber: '0917 000 0002',
    orderType: 'delivery',
    deliveryAddress: 'Blk 4 Lot 7, Purok 2, Sample Subdivision, Butuan City',
    items: [['Pancit Canton', 1], ['Lumpiang Shanghai (8 pcs)', 1], ['Calamansi Juice', 2]],
  },
  {
    status: 'ready',
    minutesAgo: 25,
    customerName: 'Carlo Reyes',
    contactNumber: '0917 000 0003',
    orderType: 'pickup',
    items: [['Pork Sisig Rice Bowl', 1], ['Mango Shake', 1]],
  },
  {
    status: 'preparing',
    minutesAgo: 12,
    customerName: 'Ana Villanueva',
    contactNumber: '0917 000 0004',
    orderType: 'delivery',
    deliveryAddress: '15 Example Street, Barangay Sample, Butuan City',
    notes: 'Please add extra calamansi.',
    items: [['Chicken Adobo Rice', 2], ["Sago't Gulaman", 2]],
  },
  {
    status: 'pending',
    minutesAgo: 4,
    customerName: 'Ben Garcia',
    contactNumber: '0917 000 0005',
    orderType: 'pickup',
    items: [['Turon (2 pcs)', 2], ['Iced Kapeng Barako', 1]],
  },
  {
    status: 'cancelled',
    minutesAgo: 50,
    customerName: 'Liza Mendoza',
    contactNumber: '0917 000 0006',
    orderType: 'pickup',
    items: [['Ensaymada', 3]],
  },
];

const STATUS_PATHS = {
  pending: [],
  preparing: ['preparing'],
  ready: ['preparing', 'ready'],
  completed: ['preparing', 'ready', 'completed'],
  cancelled: ['cancelled'],
};

function insertMenu(db) {
  const insertCategory = db.prepare('INSERT INTO categories (name, slug, sort_order) VALUES (?, ?, ?)');
  const categoryIds = new Map();
  CATEGORIES.forEach((category, index) => {
    const { lastInsertRowid } = insertCategory.run(category.name, category.slug, index + 1);
    categoryIds.set(category.slug, Number(lastInsertRowid));
  });

  const insertItem = db.prepare(
    'INSERT INTO menu_items (category_id, name, description, price_cents, is_available) VALUES (?, ?, ?, ?, ?)',
  );
  for (const item of MENU_ITEMS) {
    insertItem.run(
      categoryIds.get(item.category),
      item.name,
      item.description,
      Math.round(item.price * 100),
      item.available === false ? 0 : 1,
    );
  }
}

function insertSampleOrders(db) {
  const menuIdByName = new Map(db.prepare('SELECT id, name FROM menu_items').all().map((row) => [row.name, row.id]));
  const backdate = db.prepare(
    `UPDATE orders
        SET created_at = $createdAt, updated_at = $updatedAt,
            completed_at = CASE WHEN completed_at IS NOT NULL THEN $updatedAt END,
            cancelled_at = CASE WHEN cancelled_at IS NOT NULL THEN $updatedAt END
      WHERE id = $id`,
  );
  const now = Date.now();

  // Oldest first, so order numbers follow the order in which the orders were "placed".
  const samples = [...SAMPLE_ORDERS].sort((a, b) => b.minutesAgo - a.minutesAgo);
  for (const sample of samples) {
    // Sample orders go through the same validation, pricing and workflow code as real ones.
    const result = validateOrderInput({
      ...sample,
      items: sample.items.map(([name, quantity]) => ({ menuItemId: menuIdByName.get(name), quantity })),
    });
    if (!result.ok) throw new Error(`Invalid sample order: ${JSON.stringify(result.errors)}`);

    const { id: orderId } = placeOrder(db, result.value);
    for (const status of STATUS_PATHS[sample.status]) updateOrderStatus(db, orderId, status);

    const createdAt = new Date(now - sample.minutesAgo * 60_000);
    const minutesUntilLastUpdate = sample.status === 'pending' ? 0 : Math.min(10, sample.minutesAgo / 2);
    const updatedAt = new Date(createdAt.getTime() + minutesUntilLastUpdate * 60_000);
    backdate.run({ createdAt: createdAt.toISOString(), updatedAt: updatedAt.toISOString(), id: orderId });
  }
}

/** Seed options for the environment: production gets the menu only. Create staff with `npm run set-password`. */
export function seedOptionsFor(isProduction) {
  return isProduction ? { demoAccounts: false, sampleOrders: false } : {};
}

/**
 * Inserts the demo data into an empty database.
 * @param {{ demoAccounts?: boolean, sampleOrders?: boolean }} [options] set sampleOrders to false for a clean slate
 *   (used by tests); production turns both off (see seedOptionsFor)
 */
async function seedDatabase(db, { demoAccounts = true, sampleOrders = true } = {}) {
  // Hash first (async), then write everything in one synchronous transaction.
  const users = demoAccounts
    ? await Promise.all(DEMO_USERS.map(async (user) => ({ ...user, passwordHash: await hashPassword(user.password) })))
    : [];

  withTransaction(db, () => {
    insertMenu(db);
    for (const user of users) insertUser(db, user);
  });

  if (sampleOrders) insertSampleOrders(db);
}

/**
 * Creates missing tables and seeds the database if it has no data yet.
 * @returns {Promise<boolean>} true if the database was empty and seed data was inserted
 */
export async function initializeDatabase(db, options) {
  applySchema(db);
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM categories').get();
  if (count > 0) return false;
  await seedDatabase(db, options);
  return true;
}
