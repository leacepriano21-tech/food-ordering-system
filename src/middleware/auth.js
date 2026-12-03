import { parseCookies } from '../lib/cookies.js';
import { HttpError } from '../lib/http-error.js';
import { verifySessionToken } from '../lib/session-token.js';
import { findUserById } from '../services/user-service.js';

export const SESSION_COOKIE = 'fos_session';

/**
 * Builds the authentication middleware for one app instance.
 * The signed cookie proves who the user is; the role is always re-read from the database,
 * so a changed or deleted account takes effect on the very next request.
 */
export function createAuth({ db, sessionSecret }) {
  /** Returns the logged-in user for this request, or null. */
  function getSessionUser(req) {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    const payload = verifySessionToken(token, sessionSecret);
    return payload ? findUserById(db, payload.sub) : null;
  }

  /** Rejects the request with 401 unless a valid staff session cookie is present. */
  function requireAuth(req, res, next) {
    const user = getSessionUser(req);
    if (!user) return next(new HttpError(401, 'Please log in to continue.'));
    req.user = user;
    next();
  }

  /** Rejects the request with 403 unless the logged-in user has one of the given roles. */
  function requireRole(...roles) {
    return (req, res, next) => {
      if (!req.user || !roles.includes(req.user.role)) {
        return next(new HttpError(403, 'Your account does not have permission to do that.'));
      }
      next();
    };
  }

  return { getSessionUser, requireAuth, requireRole };
}
