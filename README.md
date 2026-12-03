# Food Ordering System

[![CI](https://github.com/leacepriano21-tech/food-ordering-system/actions/workflows/ci.yml/badge.svg)](https://github.com/leacepriano21-tech/food-ordering-system/actions/workflows/ci.yml)

A web-based food ordering system for a small café: customers browse the menu, order for pick-up or delivery and track their order, while staff run an orders board, manage the menu and check daily sales.

## About

This project models the ordering flow of a small Filipino café, from the customer's cart to the kitchen's orders board. The backend is a Node.js + Express JSON API on top of a real SQLite schema (using Node's built-in `node:sqlite`), and the frontend is plain HTML, CSS and vanilla JavaScript modules, with no frameworks. The focus is on getting the fundamentals right: server-side validation, prices that cannot be tampered with, transactions, role-based access, safe DOM rendering and automated tests. "Kusina Café" and its menu are fictional demo data.

This repository is a clean 2026 rebuild of an earlier project of mine.

## Features

### Customer side

- **Menu** grouped by category (Rice Meals, Noodles, Snacks, Drinks) with a category filter, live search and a clear **Sold out** state.
- **Cart drawer** with add/remove and quantity +/−, a live subtotal, and persistence in `localStorage` (synced across open tabs).
- **Checkout** with name, PH mobile number, **Pick-up or Delivery**, delivery address (required only for delivery), notes, and a flat **₱50 delivery fee**. Inputs are validated in the browser for quick feedback and **again on the server**.
- **Order confirmation** with an order number such as `ORD-0007`.
- **Track order** page that shows the order's progress (Order received → Being prepared → Ready → Completed) and refreshes itself.

### Staff side (`/admin`)

- **Login** with a signed, httpOnly session cookie. Passwords are hashed with salted `scrypt`.
- **Two roles**, enforced by the API: `admin` (orders, menu and sales) and `cashier` (orders only).
- **Orders board** with columns per status, auto-refresh every 10 seconds, and buttons for the valid next steps only: Pending → Preparing → Ready → Completed, or Pending/Preparing → Cancelled. Invalid transitions return `409 Conflict`.
- **Menu management** (admin): add and edit items, set prices, toggle availability.
- **Sales summary** (admin): order count, revenue from completed orders, average order value and best-selling items for today, the last 7 days or all time, all computed in SQL.

## Tech stack

| Layer    | Technology |
| -------- | ---------- |
| Runtime  | Node.js **22.13 or newer** (for the built-in `node:sqlite` module) |
| Backend  | Express 5 (the only runtime dependency) |
| Database | SQLite via `node:sqlite` (`DatabaseSync`), foreign keys on, parameterized queries only |
| Frontend | HTML, CSS and vanilla JavaScript (ES modules, `fetch`), no frameworks |
| Security | `crypto.scrypt` password hashing, HMAC-SHA256 signed cookies, Content-Security-Policy |
| Tests    | Node's built-in test runner (`node:test`), with no extra test dependencies |

## Getting started

**Prerequisite:** [Node.js](https://nodejs.org/) 22.13 or newer (`node --version`).

```bash
git clone https://github.com/leacepriano21-tech/food-ordering-system.git
cd food-ordering-system
npm install
npm start
```

Then open:

- Customer site: <http://localhost:3000>
- Staff dashboard: <http://localhost:3000/admin>

On the first start the app creates `data/app.db` and fills it with the demo menu, the demo staff accounts and a few sample orders, so the dashboard has something to show. Run `npm run seed` at any time to reset it.

**Optional settings:** copy `.env.example` to `.env` (`cp .env.example .env`, or `copy .env.example .env` on Windows) to change the port, the database path or the session secret. Without a `.env` the app uses port 3000 and a clearly labelled development-only session secret (it prints a warning). In production (`NODE_ENV=production`) a real `SESSION_SECRET` of at least 32 characters is required.

## Demo accounts

| Username  | Password     | Role    | Can use |
| --------- | ------------ | ------- | ------- |
| `admin`   | `admin123`   | Admin   | Orders board, menu management, sales summary |
| `cashier` | `cashier123` | Cashier | Orders board only |

> **Demo only.** These accounts and passwords are public and exist so reviewers can try the staff screens on their own machine. They must be removed or changed before any real use.

## Scripts

| Command         | What it does |
| --------------- | ------------ |
| `npm start`     | Starts the server (creates and seeds the database on first run). |
| `npm run dev`   | Same as `start`, restarting automatically when files change (`node --watch`). |
| `npm run seed`  | Deletes `data/app.db` and recreates it from `schema.sql` and the seed data. |
| `npm test`      | Runs all unit and API tests with `node:test`. |

## Project structure

```text
food-ordering-system/
├── src/
│   ├── server.js              # Entry point: config, database, HTTP server, graceful shutdown
│   ├── app.js                 # createApp(): builds the Express app (used by server.js and tests)
│   ├── config.js              # Reads .env / environment variables
│   ├── db/
│   │   ├── schema.sql         # Tables, constraints and indexes
│   │   ├── connection.js      # Opens SQLite, applies the schema, transaction helper
│   │   ├── seed.js            # Demo menu, demo accounts and sample orders
│   │   └── reset.js           # `npm run seed`
│   ├── lib/                   # Pure logic, no database or HTTP (unit tested)
│   │   ├── pricing.js         # Line totals, subtotal, delivery fee, total
│   │   ├── status.js          # Order status state machine
│   │   ├── validation.js      # Input validation and normalization
│   │   ├── order-number.js    # ORD-0001 <-> id
│   │   ├── passwords.js       # scrypt hashing
│   │   ├── session-token.js   # HMAC-signed session tokens
│   │   ├── cookies.js         # Cookie header parser
│   │   └── http-error.js      # Error type that maps to an HTTP status
│   ├── services/              # SQL queries and business operations
│   │   ├── menu-service.js
│   │   ├── order-service.js   # placeOrder() transaction, board, status updates
│   │   ├── sales-service.js   # Sales summary (COUNT / SUM / GROUP BY)
│   │   └── user-service.js
│   ├── routes/                # Thin Express routers: validate → call service → respond
│   │   ├── menu.js            # GET  /api/menu
│   │   ├── orders.js          # POST /api/orders, GET /api/orders/:orderNumber
│   │   ├── auth.js            # POST /api/auth/login, /logout, GET /api/auth/me
│   │   ├── staff-orders.js    # /api/admin/orders (admin + cashier)
│   │   ├── admin-menu.js      # /api/admin/menu-items (admin)
│   │   └── admin-sales.js     # /api/admin/sales (admin)
│   └── middleware/
│       ├── auth.js            # requireAuth / requireRole
│       ├── errors.js          # JSON 404s and the central error handler
│       ├── security-headers.js
│       └── request-logger.js
├── public/                    # Static frontend served by Express
│   ├── index.html             # Menu, cart drawer, checkout, confirmation
│   ├── track.html             # Order tracking
│   ├── admin/index.html       # Staff dashboard
│   ├── css/                   # base.css, store.css, admin.css
│   └── js/
│       ├── menu-page.js, cart-store.js, cart-drawer.js, track-page.js
│       ├── admin/             # admin-page.js, orders-board.js, menu-manager.js, sales-summary.js
│       └── lib/               # api.js (fetch wrapper), dom.js (safe element builder), format.js, ...
├── tests/
│   ├── unit/                  # pricing, status, validation, auth helpers
│   ├── api/                   # customer and staff API tests against a temporary database
│   └── helpers/test-server.js # Starts the app on a random port with its own SQLite file
├── data/                      # SQLite database file (created at runtime, git-ignored)
├── .env.example
├── LICENSE
└── package.json
```

## Database schema

Defined in [`src/db/schema.sql`](src/db/schema.sql). Money is stored as **whole centavos** (`INTEGER`) to avoid floating-point rounding, and timestamps are UTC ISO 8601 strings.

| Table         | Key columns |
| ------------- | ----------- |
| `categories`  | `id`, `name` (unique), `slug` (unique), `sort_order` |
| `menu_items`  | `id`, `category_id` → categories, `name`, `description`, `price_cents`, `is_available`; unique `(category_id, name)` |
| `orders`      | `id`, `customer_name`, `contact_number`, `order_type` (`pickup`/`delivery`), `delivery_address`, `notes`, `status`, `subtotal_cents`, `delivery_fee_cents`, `total_cents`, `created_at`, `updated_at` |
| `order_items` | `id`, `order_id` → orders, `menu_item_id` → menu_items, `item_name`, `unit_price_cents`, `quantity`, `line_total_cents` |
| `users`       | `id`, `username` (unique), `password_hash`, `role` (`admin`/`cashier`) |

```mermaid
erDiagram
    categories ||--o{ menu_items : contains
    orders ||--|{ order_items : has
    menu_items ||--o{ order_items : "ordered as"
```

`CHECK` constraints back up the application logic: valid statuses and order types, non-negative prices, `total_cents = subtotal_cents + delivery_fee_cents`, `line_total_cents = unit_price_cents * quantity`, and a delivery address for every delivery order. The public order number (`ORD-0001`) is derived from `orders.id`, so it is never stored twice.

## How order totals are computed (server-side)

The browser shows a running total for convenience, but **the server never trusts prices from the client**:

1. The client sends only `menuItemId` and `quantity` for each cart line. Any `price`, `total` or `name` fields in the request are dropped during validation.
2. `validateOrderInput()` checks the form (name, PH mobile number, order type, address for delivery, notes) and the cart (1 to 30 lines, quantities 1 to 50, duplicate lines merged).
3. Inside a single `BEGIN IMMEDIATE … COMMIT` transaction, `placeOrder()` loads each menu item from the database and calls the pure `priceOrder()` function:
   - unknown item → `422`, sold-out item → `409`, and nothing is saved;
   - `line total = unit price × quantity`, `subtotal = sum of line totals`;
   - `delivery fee = ₱50.00` for delivery, `₱0.00` for pick-up; `total = subtotal + delivery fee`.
4. The order and its items are inserted in the same transaction. Each item's name and unit price are copied into `order_items`, so later menu edits never change past orders.

The API test *"recomputes prices on the server and ignores tampered client prices"* sends a ₱0.01 total with ₱0.01 item prices and checks that the stored order still totals ₱395.00.

## Order status workflow

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> preparing
    preparing --> ready
    ready --> completed
    pending --> cancelled
    preparing --> cancelled
    completed --> [*]
    cancelled --> [*]
```

The allowed transitions live in one place ([`src/lib/status.js`](src/lib/status.js)). The API returns `allowedNextStatuses` with each order, so the orders board only shows valid buttons, and any other change is rejected with `409 Conflict`.

## API overview

All endpoints return JSON. Errors look like `{ "error": "message", "details": { ... } }`, with `400` (malformed JSON), `401` (not logged in), `403` (wrong role), `404`, `409` (conflict, e.g. sold out or invalid transition) or `422` (validation failed).

| Method & path | Access | Purpose |
| ------------- | ------ | ------- |
| `GET /api/menu` | Public | Categories and items (including sold-out ones) |
| `POST /api/orders` | Public | Place an order; returns `201` with the order number and server-computed totals |
| `GET /api/orders/:orderNumber` | Public | Track an order (status, items, totals, without personal details) |
| `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me` | Staff | Session management |
| `GET /api/admin/orders` | Admin, cashier | Active orders plus today's completed and cancelled ones |
| `PATCH /api/admin/orders/:orderNumber/status` | Admin, cashier | Move an order to its next status |
| `POST /api/admin/menu-items` · `PATCH /api/admin/menu-items/:id` | Admin | Add or edit menu items, prices and availability |
| `GET /api/admin/sales?period=today\|week\|all` | Admin | Sales summary and best sellers |

## Security notes

- **Passwords** are hashed with `crypto.scrypt` and a random 16-byte salt per user, and compared with `timingSafeEqual`. Unknown usernames still run a hash, so response time does not reveal which accounts exist.
- **Sessions** use a token signed with HMAC-SHA256, stored in an `httpOnly`, `SameSite=Strict` cookie (also `Secure` in production) that expires after 8 hours. The user's role is re-read from the database on every request.
- **Authorization** is enforced on the server for every admin endpoint. Hiding tabs in the UI is only a convenience.
- **SQL injection:** every query uses `?` placeholders. No user input is concatenated into SQL.
- **XSS:** the frontend builds the DOM with `textContent` and `createElement` (see [`public/js/lib/dom.js`](public/js/lib/dom.js)) and never uses `innerHTML` with data. A strict `Content-Security-Policy` blocks inline scripts as a second layer.
- **Privacy:** order numbers are easy to guess, so the public tracking endpoint leaves out the customer's name, phone number, address and notes.

**Known limitations** (reasonable next steps): sessions are stateless, so logging out clears the cookie but cannot revoke a copied token before it expires; there is no login rate limiting; payment is assumed to be cash on pick-up or delivery; SQLite with a single Node process suits a small café but not a multi-server setup.

## Tests

```bash
npm test
```

GitHub Actions runs the full suite on Node 22 and 24 for every push to `main` and every pull request ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

The suite uses only Node's built-in `node:test` and `node:assert`:

- **Unit tests** (`tests/unit/`): pricing and totals (delivery fee, integer centavos, merged lines, sold-out and unknown items), every status transition (valid, invalid and unknown statuses), input validation (PH mobile formats, required delivery address, cart limits, menu item rules) and the auth helpers (scrypt, signed tokens, cookie parsing, order numbers).
- **API tests** (`tests/api/`): each file starts the real app on a random free port with its **own temporary SQLite database**, then covers placing orders, tampered prices being recomputed, sold-out items being rejected with `409` and leaving no partial order, server-side validation, order tracking without personal data, staff login and forged cookies, `401` without a session, valid and invalid (`409`) status transitions, a cashier getting `403` on menu and sales endpoints, admin menu edits, and exact sales-summary numbers.

## License

[MIT](LICENSE) © 2026 Lea Fee A. Cepriano

## Author

**Lea Fee A. Cepriano — Software Developer**

LinkedIn: [linkedin.com/in/leafeecepriano](https://www.linkedin.com/in/leafeecepriano/)
