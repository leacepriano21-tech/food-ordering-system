import path from 'node:path';
import express from 'express';
import { DEFAULT_TIME_ZONE, ROOT_DIR } from './config.js';
import { createAuth } from './middleware/auth.js';
import { apiNotFound, errorHandler, pageNotFound } from './middleware/errors.js';
import { requestLogger } from './middleware/request-logger.js';
import { noStore, securityHeaders } from './middleware/security-headers.js';
import { createAdminMenuRouter } from './routes/admin-menu.js';
import { createAdminSalesRouter } from './routes/admin-sales.js';
import { createAuthRouter } from './routes/auth.js';
import { createMenuRouter } from './routes/menu.js';
import { createOrdersRouter } from './routes/orders.js';
import { createStaffOrdersRouter } from './routes/staff-orders.js';

const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

/**
 * Builds the Express application. It receives its dependencies instead of importing globals,
 * so tests can create an app with a temporary database and listen on a random port.
 *
 * @param {object} options
 * @param {import('node:sqlite').DatabaseSync} options.db open database connection
 * @param {string} options.sessionSecret secret used to sign session cookies
 * @param {boolean} [options.secureCookies=false] send cookies only over HTTPS
 * @param {boolean} [options.logRequests=false] log one line per API request
 * @param {string} [options.timeZone] business time zone that decides when "today" starts (default Asia/Manila)
 * @param {() => Date} [options.clock] current time for "today" on the board and in sales (tests pass a fixed one)
 */
export function createApp({
  db,
  sessionSecret,
  secureCookies = false,
  logRequests = false,
  timeZone = DEFAULT_TIME_ZONE,
  clock = () => new Date(),
}) {
  const app = express();
  const auth = createAuth({ db, sessionSecret });

  app.disable('x-powered-by');
  app.use(securityHeaders);

  // ----- JSON API -----
  const api = express.Router();
  if (logRequests) api.use(requestLogger);
  api.use(noStore);
  api.use(express.json({ limit: '20kb' }));

  api.get('/health', (req, res) => res.json({ status: 'ok' }));
  api.use('/menu', createMenuRouter({ db }));
  api.use('/orders', createOrdersRouter({ db }));
  api.use('/auth', createAuthRouter({ db, auth, sessionSecret, secureCookies }));
  api.use(
    '/admin',
    auth.requireAuth,
    createStaffOrdersRouter({ db, auth, clock, timeZone }),
    createAdminMenuRouter({ db, auth }),
    createAdminSalesRouter({ db, auth, clock, timeZone }),
  );
  api.use(apiNotFound);

  app.use('/api', api);

  // ----- Static pages (customer site at /, staff dashboard at /admin/) -----
  app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));
  app.use(pageNotFound);

  app.use(errorHandler);
  return app;
}
