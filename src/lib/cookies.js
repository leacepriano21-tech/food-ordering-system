/** Parses a `Cookie` request header into a plain name → value lookup. The first occurrence of a name wins. */
export function parseCookies(header) {
  const cookies = Object.create(null);
  if (typeof header !== 'string' || header === '') return cookies;

  for (const pair of header.split(';')) {
    const separator = pair.indexOf('=');
    if (separator === -1) continue;

    const name = pair.slice(0, separator).trim();
    if (!name || name in cookies) continue;

    let value = pair.slice(separator + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }
  return cookies;
}
