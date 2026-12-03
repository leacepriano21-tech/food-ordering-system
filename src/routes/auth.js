import { Router } from 'express';
import { HttpError } from '../lib/http-error.js';
import { DUMMY_PASSWORD_HASH, verifyPassword } from '../lib/passwords.js';
import { createSessionToken, SESSION_TTL_SECONDS } from '../lib/session-token.js';
import { validateCredentials } from '../lib/validation.js';
import { SESSION_COOKIE } from '../middleware/auth.js';
import { findUserWithHashByUsername } from '../services/user-service.js';

/** Staff login / logout / current user. */
export function createAuthRouter({ db, auth, sessionSecret, secureCookies }) {
  const router = Router();
  const cookieOptions = {
    httpOnly: true, // not readable from page JavaScript
    sameSite: 'strict', // not sent on cross-site requests, which blocks CSRF
    secure: secureCookies, // HTTPS only in production
    path: '/',
  };

  // POST /api/auth/login { username, password } → sets the session cookie
  router.post('/login', async (req, res) => {
    const result = validateCredentials(req.body);
    if (!result.ok) {
      throw new HttpError(422, 'Enter your username and password.', { fields: result.errors });
    }

    const { username, password } = result.value;
    const user = findUserWithHashByUsername(db, username);
    // Always run scrypt, even for unknown usernames, so response time does not reveal valid accounts.
    const passwordMatches = await verifyPassword(password, user ? user.passwordHash : DUMMY_PASSWORD_HASH);
    if (!user || !passwordMatches) {
      throw new HttpError(401, 'Incorrect username or password.');
    }

    const token = createSessionToken(user, sessionSecret);
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_TTL_SECONDS * 1000 });
    res.json({ user: { id: user.id, username: user.username, role: user.role } });
  });

  // POST /api/auth/logout → clears the session cookie
  router.post('/logout', (req, res) => {
    res.clearCookie(SESSION_COOKIE, cookieOptions);
    res.status(204).end();
  });

  // GET /api/auth/me → the logged-in user, or 401
  router.get('/me', auth.requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
