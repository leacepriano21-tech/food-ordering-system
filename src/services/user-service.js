function toUser(row) {
  return { id: row.id, username: row.username, role: row.role };
}

/** Returns the user plus their password hash (for login only), or null. */
export function findUserWithHashByUsername(db, username) {
  const row = db.prepare('SELECT id, username, role, password_hash FROM users WHERE username = ?').get(username);
  return row ? { ...toUser(row), passwordHash: row.password_hash } : null;
}

export function findUserById(db, id) {
  const row = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(id);
  return row ? toUser(row) : null;
}

export function insertUser(db, { username, passwordHash, role }) {
  const { lastInsertRowid } = db
    .prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)')
    .run(username, passwordHash, role);
  return Number(lastInsertRowid);
}

/** Sets a new password hash and role for an existing user (used by `npm run set-password`). */
export function updateUser(db, id, { passwordHash, role }) {
  db.prepare('UPDATE users SET password_hash = ?, role = ? WHERE id = ?').run(passwordHash, role, id);
}

export function countUsers(db) {
  return db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
}
