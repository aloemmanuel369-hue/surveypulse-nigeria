const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const {
  signAuthToken,
  setAuthCookie,
  clearAuthCookie,
  requireAuth
} = require('../middleware/auth');

const router = express.Router();
const ALLOWED_SIGNUP_ROLES = new Set(['researcher', 'owner']);

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

router.post('/register', (req, res) => {
  const payload = req.body && typeof req.body === 'object' ? req.body : {};
  const name = String(payload.name || '').trim();
  const email = normalizeEmail(payload.email);
  const password = String(payload.password || '');
  const requestedRole = String(payload.role || 'researcher').trim().toLowerCase();

  if (name.length < 2) {
    return res.status(400).json({ error: 'Name must be at least 2 characters' });
  }
  if (!email.includes('@')) {
    return res.status(400).json({ error: 'Valid email is required' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }

  const role = ALLOWED_SIGNUP_ROLES.has(requestedRole) ? requestedRole : 'researcher';
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    return res.status(409).json({ error: 'Email is already registered' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(name, email, passwordHash, role);

  const user = { id: Number(info.lastInsertRowid), name, email, role };
  setAuthCookie(res, signAuthToken(user));
  return res.status(201).json({ user });
});

router.post('/login', (req, res) => {
  const payload = req.body && typeof req.body === 'object' ? req.body : {};
  const email = normalizeEmail(payload.email);
  const password = String(payload.password || '');

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const row = db
    .prepare('SELECT id, name, email, password_hash, role FROM users WHERE email = ?')
    .get(email);

  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  const user = { id: Number(row.id), name: row.name, email: row.email, role: row.role };
  setAuthCookie(res, signAuthToken(user));
  return res.json({ user });
});

router.post('/logout', (_req, res) => {
  clearAuthCookie(res);
  return res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  const user = db
    .prepare('SELECT id, name, email, role, created_at FROM users WHERE id = ?')
    .get(req.user.id);

  if (!user) {
    clearAuthCookie(res);
    return res.status(401).json({ error: 'User no longer exists' });
  }
  return res.json({ user });
});

module.exports = router;
