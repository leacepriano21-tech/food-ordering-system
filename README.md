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
- **Checkout** with name, PH mobile number, **Pick-up or Delivery**, delivery address (required only for delivery), notes, and a flat **₱50 delivery fee**. Inputs are validated in the browser for quick feedback and **again on the server**. If a price changed after the menu was loaded, the order is not placed and the cart shows the new prices, and retrying after a network error never creates a second order.
- **Order confirmation** with an order number such as `ORD-0007` (to quote at the counter) and a private **tracking code** such as `7K3M-Q9TX-2HWD`.
- **Track order** page: enter the tracking code (or follow the link on the confirmation) to see the order's progress (Order received → Being prepared → Ready → Completed). It refreshes itself.

### Staff side (`/admin`)

- **Login** with a signed, httpOnly session cookie. Passwords are hashed with salted `scrypt`.
- **Two roles**, enforced by the API: `admin` (orders, menu and sales) and `cashier` (orders only).
- **Orders board** with columns per status, auto-refresh every 10 seconds (keyboard focus stays where it was), and buttons for the valid next steps only: Pending → Preparing → Ready → Completed, or Pending/Preparing → Cancelled. Invalid transitions return `409 Conflict`.
- **Menu management** (admin): add and edit items, set prices, toggle availability.
- **Sales summary** (admin): order count, revenue from completed orders, average order value and best-selling items for today, the last 7 days or all time, all computed in SQL. "Today" starts at midnight in the café's time zone (`Asia/Manila` by default), and completed orders count on the day they were completed, so today's sales match the board's "Completed today" column.

## Tech stack

| Layer    | Technology |
| -------- | ---------- |
| Runtime  | Node.js **22.13+ or 23.4+** (for the built-in `node:sqlite` module) |
| Backend  | Express 5 (the only runtime dependency) |
| Database | SQLite via `node:sqlite` (`DatabaseSync`), foreign keys on, parameterized queries only |
| Frontend | HTML, CSS and vanilla JavaScript (ES modules, `fetch`), no frameworks |
| Security | `crypto.scrypt` password hashing, HMAC-SHA256 signed cookies, Content-Security-Policy |
| Tests    | Node's built-in test runner (`node:test`), with no extra test dependencies |

## Getting started

**Prerequisite:** [Node.js](https://nodejs.org/) 22.13+ or 23.4+ (`node --version`). Node 24 LTS works.

```bash
git clone https://github.com/leacepriano21-tech/food-ordering-system.git
cd food-ordering-system
npm install
npm start
```

Then open:

- Customer site: <http://127.0.0.1:3000>
- Staff dashboard: <http://127.0.0.1:3000/admin>

On the first start the app creates `data/app.db` and fills it with the demo menu, the demo staff accounts and a few sample orders, so the dashboard has something to show. Run `npm run seed` at any time to reset it.

No `.env` file is needed for local use. Without one, the server listens on `127.0.0.1:3000` (this computer only) and generates a random session secret each time it starts, so staff are logged out when you restart it (it prints a warning saying so).

### Settings

Copy `.env.example` to `.env` (`cp .env.example .env`, or `copy .env.example .env` on Windows) to change any of these. Real environment variables take precedence over `.env`.

| Variable | Default | Meaning |
| -------- | ------- | ------- |
| `PORT` | `3000` | Port to listen on. |
| `HOST` | `127.0.0.1` | Network interface to listen on. `127.0.0.1` accepts connections from this computer only; use `0.0.0.0` to accept them from other machines (in production, behind an HTTPS reverse proxy). |
| `SESSION_SECRET` | random per start | Secret that signs staff session cookies. Required, at least 32 characters, when `NODE_ENV=production`. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. |
| `DB_PATH` | `data/app.db` | SQLite database file, relative to the project root. |
| `BUSINESS_TIME_ZONE` | `Asia/Manila` | IANA time zone of the café. "Today" on the orders board and in the sales summary starts at midnight here, whatever the server's own time zone. |
| `NODE_ENV` | (development) | `production` (any letter case) requires `SESSION_SECRET`, sends cookies only over HTTPS (`Secure`) and creates the database without demo accounts or sample orders. Any other value counts as development. |

### Running in production

1. Set `NODE_ENV=production` and a `SESSION_SECRET` of at least 32 random characters. Serve the app over HTTPS (session cookies are `Secure` in production), typically with `HOST=127.0.0.1` behind a reverse proxy.
2. `npm start` creates the database with the menu only: **no demo accounts and no sample orders**. It reminds you when no staff account exists yet.
3. Create the first admin: `npm run set-password -- <username> admin`. It asks for the password twice without showing it (or reads the first line of standard input, e.g. `echo "$PASSWORD" | npm run set-password -- owner admin`); passwords need 8 to 200 characters. Run the same command to change a password later; leave out the role to keep it, or give `cashier` to create a cashier account.

`npm run seed` refuses to run when `NODE_ENV=production`, so it cannot wipe real orders.

### Upgrading an existing database

Databases created by an earlier version of this app are upgraded automatically the next time the server starts: the new `orders` columns are added, every existing order gets a random tracking code, and completed or cancelled orders get their completion or cancellation time from their last update. Old tracking links that used the order number (`/track?number=ORD-0001`) stop working on purpose. To start over with fresh demo data instead, run `npm run seed`.

## Demo accounts

| Username  | Password     | Role    | Can use |
| --------- | ------------ | ------- | ------- |
| `admin`   | `admin123`   | Admin   | Orders board, menu management, sales summary |
| `cashier` | `cashier123` | Cashier | Orders board only |

> **Demo only.** These accounts and passwords are public and exist so reviewers can try the staff screens on their own machine. They are created only in development; a production database (`NODE_ENV=production`) never gets them. Use `npm run set-password` to create real accounts.

## Scripts

| Command         | What it does |
| --------------- | ------------ |
| `npm start`     | Starts the server (creates and seeds the database on first run). |
| `npm run dev`   | Same as `start`, restarting automatically when files change (`node --watch`). |
| `npm run seed`  | Deletes `data/app.db` and recreates it from `schema.sql` and the seed data. Refuses to run in production. |
| `npm run set-password -- <username> [admin\|cashier]` | Creates a staff account or changes its password (asked at a hidden prompt, never passed as an argument). |
| `npm test`      | Runs all unit, API, database and script tests with `node:test`. |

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
│   │   ├── seed.js            # Demo menu, demo accounts and sample orders (menu only in production)
│   │   ├── reset.js           # `npm run seed`
│   │   └── set-password.js    # `npm run set-password`: create a staff account or change its password
│   ├── lib/                   # Pure logic, no database or HTTP (unit tested)
│   │   ├── pricing.js         # Line totals, subtotal, delivery fee, total
│   │   ├── status.js          # Order status state machine
│   │   ├── validation.js      # Input validation and normalization
│   │   ├── order-number.js    # ORD-0001 <-> id
│   │   ├── tracking-code.js   # Random tracking codes (7K3M-Q9TX-2HWD) for the public tracking page
│   │   ├── time-zone.js       # Start of "today" in the business time zone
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
│   ├── unit/                  # pricing, status, validation, auth helpers, config, time zone, cart
│   ├── api/                   # customer and staff API tests against a temporary database
│   ├── db/                    # upgrading a first-release database, seeding per environment
│   ├── scripts/               # npm start / set-password / seed run as real processes
│   ├── fixtures/schema-v1.sql # Frozen first-release schema for the upgrade test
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
| `orders`      | `id`, `tracking_code` (unique), `idempotency_key` (unique), `customer_name`, `contact_number`, `order_type` (`pickup`/`delivery`), `delivery_address`, `notes`, `status`, `subtotal_cents`, `delivery_fee_cents`, `total_cents`, `created_at`, `updated_at`, `completed_at`, `cancelled_at` |
| `order_items` | `id`, `order_id` → orders, `menu_item_id` → menu_items, `item_name`, `unit_price_cents`, `quantity`, `line_total_cents` |
| `users`       | `id`, `username` (unique), `password_hash`, `role` (`admin`/`cashier`) |

```mermaid
erDiagram
    categories ||--o{ menu_items : contains
    orders ||--|{ order_items : has
    menu_items ||--o{ order_items : "ordered as"
```

`CHECK` constraints back up the application logic: valid statuses and order types, non-negative prices, `total_cents = subtotal_cents + delivery_fee_cents`, `line_total_cents = unit_price_cents * quantity`, and a delivery address for every delivery order. The order number (`ORD-0001`) is derived from `orders.id`, so it is never stored twice. Because order numbers count up, they are not used for public tracking: each order also gets a random `tracking_code`.

## How order totals are computed (server-side)

The browser shows a running total for convenience, but **the server never trusts prices from the client**:

1. The client sends only `menuItemId` and `quantity` for each cart line. Any `price`, `total` or `name` fields in the request are dropped during validation.
2. `validateOrderInput()` checks the form (name, PH mobile number, order type, address for delivery, notes) and the cart (1 to 30 lines, quantities 1 to 50, duplicate lines merged).
3. Inside a single `BEGIN IMMEDIATE … COMMIT` transaction, `placeOrder()` loads each menu item from the database and calls the pure `priceOrder()` function:
   - unknown item → `422`, sold-out item → `409`, and nothing is saved;
   - `line total = unit price × quantity`, `subtotal = sum of line totals`;
   - `delivery fee = ₱50.00` for delivery, `₱0.00` for pick-up; `total = subtotal + delivery fee`.
4. If the browser sent `expectedTotalCents` (the total the customer was shown) and it differs from the server's total, the order is rejected with `409` (`PRICE_CHANGED`) instead of charging a different amount; the storefront then reloads the menu so the customer sees the new prices.
5. If the browser sent an `idempotencyKey` that an earlier order already used, that order is returned (`200`) instead of creating a second one. The storefront sends a random key with each checkout and reuses it when the customer retries, e.g. after a network error.
6. The order and its items are inserted in the same transaction. Each item's name and unit price are copied into `order_items`, so later menu edits never change past orders.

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

The allowed transitions live in one place ([`src/lib/status.js`](src/lib/status.js)). The API returns `allowedNextStatuses` with each order, so the orders board only shows valid buttons, and any other change is rejected with `409 Conflict`. Reaching `completed` or `cancelled` records `completed_at` or `cancelled_at`; the board's "Completed today" column and the sales summary both use these times.

## API overview

All endpoints return JSON. Errors look like `{ "error": "message", "details": { ... } }`, with `400` (malformed JSON or URL), `401` (not logged in), `403` (wrong role), `404`, `409` (conflict, e.g. sold out, price changed or invalid transition) or `422` (validation failed).

| Method & path | Access | Purpose |
| ------------- | ------ | ------- |
| `GET /api/menu` | Public | Categories and items (including sold-out ones) |
| `POST /api/orders` | Public | Place an order; returns `201` with the order number, tracking code and server-computed totals (`200` with the same order when an idempotency key is repeated) |
| `GET /api/orders/:trackingCode` | Public | Track an order by its tracking code (status, items, totals, without personal details). Order numbers are not accepted here. |
| `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me` | Staff | Session management |
| `GET /api/admin/orders` | Admin, cashier | Active orders plus today's completed and cancelled ones |
| `PATCH /api/admin/orders/:orderNumber/status` | Admin, cashier | Move an order to its next status |
| `POST /api/admin/menu-items` · `PATCH /api/admin/menu-items/:id` | Admin | Add or edit menu items, prices and availability |
| `GET /api/admin/sales?period=today\|week\|all` | Admin | Sales summary and best sellers |

## Security notes

- **Passwords** are hashed with `crypto.scrypt` and a random 16-byte salt per user, and compared with `timingSafeEqual`. Unknown usernames still run a hash, so response time does not reveal which accounts exist. A stored hash that is not exactly in the expected format (16-byte salt, 64-byte key) never matches.
- **Sessions** use a token signed with HMAC-SHA256, stored in an `httpOnly`, `SameSite=Strict` cookie (also `Secure` in production) that expires after 8 hours. The user's role is re-read from the database on every request.
- **Session secret:** the repository contains no usable secret. Production refuses to start without a `SESSION_SECRET` of at least 32 characters; development without one generates a random secret per start.
- **Network exposure:** the server listens on `127.0.0.1` unless `HOST` says otherwise.
- **No default accounts in production:** demo accounts with published passwords and sample orders are created only in development. Production accounts are made with `npm run set-password`.
- **Authorization** is enforced on the server for every admin endpoint. Hiding tabs in the UI is only a convenience.
- **SQL injection:** every query uses `?` placeholders. No user input is concatenated into SQL.
- **XSS:** the frontend builds the DOM with `textContent` and `createElement` (see [`public/js/lib/dom.js`](public/js/lib/dom.js)) and never uses `innerHTML` with data. A strict `Content-Security-Policy` blocks inline scripts as a second layer.
- **Order tracking:** order numbers count up (`ORD-0001`, `ORD-0002`, …), so they cannot open an order; otherwise anyone could list every order and add up the café's daily sales. Tracking uses a random 12-character code (60 bits, from `crypto.randomBytes`), which is far too many combinations to guess. Even with the code, the public view leaves out the customer's name, phone number, address and notes.
- **Errors:** client mistakes such as a malformed `%`-escape in a URL get a `4xx` response without a stack trace in the log; unexpected errors are logged on the server and hidden from the client.

**Known limitations** (reasonable next steps): sessions are stateless, so logging out clears the cookie but cannot revoke a copied token before it expires; there is no login rate limiting (tracking codes need none, because guessing 60 random bits is not practical); payment is assumed to be cash on pick-up or delivery; SQLite with a single Node process suits a small café but not a multi-server setup.

## Tests

```bash
npm test
```

GitHub Actions runs the full suite on Node 22.13 (the oldest supported release), the latest Node 22 and Node 24 for every push to `main` and every pull request ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

The suite has **118 tests** and uses only Node's built-in `node:test` and `node:assert`:

- **Unit tests** (`tests/unit/`): pricing and totals (delivery fee, integer centavos, merged lines, sold-out and unknown items), every status transition (valid, invalid and unknown statuses), input validation (PH mobile formats, required delivery address, cart limits, menu item rules, checkout keys, staff accounts), the auth helpers (scrypt including malformed hashes, signed tokens, cookie parsing, order numbers, tracking codes), configuration (random development secret, production rules, `HOST`, time zone), the start of "today" in a time zone (including daylight saving time) and the cart's maximum quantity.
- **API tests** (`tests/api/`): each file starts the real app on a random free port with its **own temporary SQLite database**, then covers placing orders, tampered prices being recomputed, sold-out items and changed prices being rejected with `409` and leaving no partial order, a retried checkout not creating a second order, server-side validation, tracking by code (and order numbers being refused), a malformed URL giving `400`, staff login and forged cookies, `401` without a session, valid and invalid (`409`) status transitions, a cashier getting `403` on menu and sales endpoints with nothing changed, admin menu edits, and exact sales-summary numbers on a fixed clock, including an order completed just after midnight in Manila showing up both on the board and in today's sales.
- **Database tests** (`tests/db/`): a database built with the first release's schema is upgraded on start (new columns, tracking codes, completion times) and still works; production seeding adds the menu only.
- **Script tests** (`tests/scripts/`): `npm start` in production refuses a missing secret, listens on `127.0.0.1` and creates no demo accounts; `npm run set-password` creates and changes accounts and rejects bad input; `npm run seed` refuses to run in production.

## License

[MIT](LICENSE) © 2026 Lea Fee A. Cepriano

## Author

**Lea Fee A. Cepriano — Software Developer**

LinkedIn: [linkedin.com/in/leafeecepriano](https://www.linkedin.com/in/leafeecepriano/)
