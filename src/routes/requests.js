const express = require('express');
const db = require('../db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

const ALLOWED_STATUSES = new Set(['pending', 'assigned', 'completed']);
const ALLOWED_TRANSITIONS = {
  pending: new Set(['assigned', 'completed']),
  assigned: new Set(['pending', 'completed']),
  completed: new Set(['assigned'])
};

function parsePositiveInt(value) {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    return null;
  }
  return num;
}

router.get('/', (req, res) => {
  const statusFilter = String(req.query?.status || '').trim().toLowerCase();
  const lgaFilter = String(req.query?.lga || '').trim();

  const conditions = [];
  const params = [];

  if (statusFilter) {
    if (!ALLOWED_STATUSES.has(statusFilter)) {
      return res.status(400).json({ error: 'Invalid status filter' });
    }
    conditions.push('r.status = ?');
    params.push(statusFilter);
  }

  if (lgaFilter) {
    conditions.push('LOWER(r.lga_or_city) LIKE LOWER(?)');
    params.push(`%${lgaFilter}%`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `SELECT
         r.id,
         r.owner_id,
         u.name AS owner_name,
         r.title,
         r.lga_or_city,
         r.sample_size,
         r.deadline,
         r.status,
         r.created_at,
         COUNT(n.id) AS notes_count
       FROM requests r
       JOIN users u ON u.id = r.owner_id
       LEFT JOIN request_notes n ON n.request_id = r.id
       ${whereClause}
       GROUP BY r.id
       ORDER BY r.created_at DESC, r.id DESC`
    )
    .all(...params);

  return res.json({ requests: rows });
});

router.get('/:id', (req, res) => {
  const requestId = parsePositiveInt(req.params.id);
  if (!requestId) {
    return res.status(400).json({ error: 'Invalid request id' });
  }

  const request = db
    .prepare(
      `SELECT
         r.id,
         r.owner_id,
         u.name AS owner_name,
         r.title,
         r.lga_or_city,
         r.sample_size,
         r.deadline,
         r.status,
         r.created_at
       FROM requests r
       JOIN users u ON u.id = r.owner_id
       WHERE r.id = ?`
    )
    .get(requestId);

  if (!request) {
    return res.status(404).json({ error: 'Request not found' });
  }

  const notes = db
    .prepare(
      `SELECT
         n.id,
         n.request_id,
         n.author_id,
         u.name AS author_name,
         n.body,
         n.created_at
       FROM request_notes n
       JOIN users u ON u.id = n.author_id
       WHERE n.request_id = ?
       ORDER BY n.created_at ASC, n.id ASC`
    )
    .all(requestId);

  return res.json({ request, notes });
});

router.post('/', requireAuth, requireRole('owner', 'admin'), (req, res) => {
  const title = String(req.body?.title || '').trim();
  const lgaOrCity = String(req.body?.lga_or_city || '').trim();
  const sampleSize = Number(req.body?.sample_size);
  const deadline = String(req.body?.deadline || '').trim();

  if (title.length < 3) {
    return res.status(400).json({ error: 'Title must be at least 3 characters' });
  }
  if (lgaOrCity.length < 2) {
    return res.status(400).json({ error: 'LGA or city is required' });
  }
  if (!Number.isInteger(sampleSize) || sampleSize <= 0) {
    return res.status(400).json({ error: 'Sample size must be a positive integer' });
  }
  if (!deadline) {
    return res.status(400).json({ error: 'Deadline is required' });
  }

  const info = db
    .prepare(
      `INSERT INTO requests (owner_id, title, lga_or_city, sample_size, deadline, status)
       VALUES (?, ?, ?, ?, ?, 'pending')`
    )
    .run(req.user.id, title, lgaOrCity, sampleSize, deadline);

  const created = db
    .prepare('SELECT * FROM requests WHERE id = ?')
    .get(info.lastInsertRowid);

  return res.status(201).json({ request: created });
});

router.patch('/:id/status', requireAuth, (req, res) => {
  const requestId = parsePositiveInt(req.params.id);
  if (!requestId) {
    return res.status(400).json({ error: 'Invalid request id' });
  }

  const nextStatus = String(req.body?.status || '').trim().toLowerCase();
  if (!ALLOWED_STATUSES.has(nextStatus)) {
    return res.status(400).json({ error: 'Invalid target status' });
  }

  const existing = db
    .prepare('SELECT id, owner_id, status FROM requests WHERE id = ?')
    .get(requestId);

  if (!existing) {
    return res.status(404).json({ error: 'Request not found' });
  }

  const isOwner = Number(existing.owner_id) === Number(req.user.id);
  const isAdmin = req.user.role === 'admin';
  if (!isOwner && !isAdmin) {
    return res.status(403).json({ error: 'Only the request owner or admin can update status' });
  }

  if (existing.status === nextStatus) {
    const unchanged = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);
    return res.json({ request: unchanged });
  }

  const allowedNext = ALLOWED_TRANSITIONS[existing.status];
  if (!allowedNext || !allowedNext.has(nextStatus)) {
    return res.status(409).json({
      error: `Cannot transition request from ${existing.status} to ${nextStatus}`
    });
  }

  db.prepare('UPDATE requests SET status = ? WHERE id = ?').run(nextStatus, requestId);

  const updated = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);
  return res.json({ request: updated });
});

router.post('/:id/notes', requireAuth, (req, res) => {
  const requestId = parsePositiveInt(req.params.id);
  if (!requestId) {
    return res.status(400).json({ error: 'Invalid request id' });
  }

  const body = String(req.body?.body || '').trim();
  if (body.length < 2) {
    return res.status(400).json({ error: 'Note body must be at least 2 characters' });
  }

  const existing = db.prepare('SELECT id FROM requests WHERE id = ?').get(requestId);
  if (!existing) {
    return res.status(404).json({ error: 'Request not found' });
  }

  const info = db
    .prepare(
      'INSERT INTO request_notes (request_id, author_id, body) VALUES (?, ?, ?)'
    )
    .run(requestId, req.user.id, body);

  const note = db
    .prepare(
      `SELECT n.id, n.request_id, n.author_id, u.name AS author_name, n.body, n.created_at
       FROM request_notes n
       JOIN users u ON u.id = n.author_id
       WHERE n.id = ?`
    )
    .get(info.lastInsertRowid);

  return res.status(201).json({ note });
});

module.exports = router;