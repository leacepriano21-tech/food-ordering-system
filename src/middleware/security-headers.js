/**
 * Basic security headers. The pages use no inline scripts or styles and load nothing from other sites,
 * so a strict Content-Security-Policy works and blocks most injected-script attacks.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export function securityHeaders(req, res, next) {
  res.set({
    'Content-Security-Policy': CONTENT_SECURITY_POLICY,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
  });
  next();
}

/** API responses contain live data (orders, sessions), so browsers and proxies must not cache them. */
export function noStore(req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}
