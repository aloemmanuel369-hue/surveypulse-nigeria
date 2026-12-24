const bcrypt = require('bcryptjs');
const db = require('./db');

function upsertUser({ name, email, password, role }) {
  const normalized = email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalized);
  if (existing) return existing.id;

  const hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(name, normalized, hash, role);
  return Number(info.lastInsertRowid);
}

const ownerId = upsertUser({
  name: 'Adaeze Okonkwo',
  email: 'owner@surveypulse.ng',
  password: 'Password123!',
  role: 'owner'
});

const researcherId = upsertUser({
  name: 'Tunde Adeyemi',
  email: 'researcher@surveypulse.ng',
  password: 'Password123!',
  role: 'researcher'
});

const existingRequests = db.prepare('SELECT COUNT(*) AS count FROM requests').get().count;
if (existingRequests === 0) {
  const insertReq = db.prepare(
    `INSERT INTO requests (owner_id, title, lga_or_city, sample_size, deadline, status)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const req1 = insertReq.run(
    ownerId,
    'Market Price Audit',
    'Ikeja, Lagos',
    120,
    '2027-02-15',
    'pending'
  ).lastInsertRowid;

  const req2 = insertReq.run(
    ownerId,
    'Primary Healthcare Access Survey',
    'Akure South, Ondo',
    250,
    '2027-03-01',
    'assigned'
  ).lastInsertRowid;

  db.prepare('INSERT INTO request_notes (request_id, author_id, body) VALUES (?, ?, ?)').run(
    req2,
    researcherId,
    'Ward coordinators confirmed and enumerator kits staged.'
  );
  console.log(`Seeded requests #${req1} and #${req2}.`);
} else {
  console.log('Requests table already has data; skipped request seeding.');
}

console.log('Seed complete: owner@surveypulse.ng / researcher@surveypulse.ng (Password123!)');
