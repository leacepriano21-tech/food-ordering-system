import { HttpError } from '../lib/http-error.js';

/** 404 for unknown /api routes (always JSON, never an HTML page). */
export function apiNotFound(req, res, next) {
  next(new HttpError(404, 'API route not found.'));
}

/** 404 for unknown pages. */
export function pageNotFound(req, res) {
  res.status(404).type('text/plain').send('Page not found.');
}

/**
 * Central error handler: every error becomes `{ "error": "message", "details"?: {...} }` with the right status code.
 * Unexpected errors are logged on the server and hidden from the client.
 */
// Express recognizes error handlers by their four parameters, so `next` must stay in the signature.
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof HttpError) {
    const body = { error: err.message };
    if (err.details) body.details = err.details;
    return res.status(err.status).json(body);
  }

  // Errors raised by express.json() while reading the request body.
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'The request body is not valid JSON.' });
  }
  // Other client errors from Express and its parsers, e.g. a 400 URIError for a malformed %-escape in the URL
  // (/api/orders/%E0%A4%A). They are the client's mistake: answer with their status, without logging a stack trace.
  if (Number.isInteger(err.status) && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.expose ? err.message : 'The request is not valid.' });
  }

  console.error(err);
  return res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
}
