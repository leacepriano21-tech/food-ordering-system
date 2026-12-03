/**
 * An error that maps directly to an HTTP response.
 * Thrown from routes/services and turned into `{ error, details? }` JSON by the error handler.
 */
export class HttpError extends Error {
  /**
   * @param {number} status  HTTP status code, e.g. 404
   * @param {string} message Safe, user-facing message
   * @param {object} [details] Extra machine-readable information (e.g. field errors)
   */
  constructor(status, message, details) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.details = details;
  }
}
