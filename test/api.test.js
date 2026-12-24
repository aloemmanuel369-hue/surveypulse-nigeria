const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'surveypulse-test-'));
const tmpDbPath = path.join(tmpDir, 'test.db');
process.env.SQLITE_PATH = tmpDbPath;
process.env.JWT_SECRET = 'test-secret-key';

const app = require('../src/app');

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function extractCookie(res) {
  const raw = res.headers.get('set-cookie');
  if (!raw) return '';
  return raw.split(';')[0];
}

async function apiRequest(baseUrl, method, routePath, { body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (cookie) {
    headers['Cookie'] = cookie;
  }
  const res = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, body: json };
}

describe('SurveyPulse Nigeria API', () => {
  let server;
  let baseUrl;
  let ownerCookie;
  let researcherCookie;
  let requestId;
  const runId = Date.now();

  before(async () => {
    const started = await startServer();
    server = started.server;
    baseUrl = started.baseUrl;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup lock on Windows if SQLite file is still closing
    }
  });

  it('returns health status', async () => {
    const res = await apiRequest(baseUrl, 'GET', '/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
  });

  it('registers an owner with httpOnly cookie and checks /api/auth/me', async () => {
    const reg = await apiRequest(baseUrl, 'POST', '/api/auth/register', {
      body: {
        name: 'Adaeze Owner',
        email: `adaeze.${runId}@example.ng`,
        password: 'Password123!',
        role: 'owner'
      }
    });
    assert.equal(reg.status, 201, JSON.stringify(reg.body));
    const setCookie = reg.headers.get('set-cookie') || '';
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    ownerCookie = extractCookie(reg);
    assert.ok(ownerCookie.startsWith('sp_token='));

    const me = await apiRequest(baseUrl, 'GET', '/api/auth/me', { cookie: ownerCookie });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.role, 'owner');
  });

  it('blocks researcher from creating a request (403 RBAC)', async () => {
    const reg = await apiRequest(baseUrl, 'POST', '/api/auth/register', {
      body: {
        name: 'Tunde Researcher',
        email: `tunde.${runId}@example.ng`,
        password: 'Password123!',
        role: 'researcher'
      }
    });
    assert.equal(reg.status, 201, JSON.stringify(reg.body));
    researcherCookie = extractCookie(reg);

    const create = await apiRequest(baseUrl, 'POST', '/api/requests', {
      cookie: researcherCookie,
      body: {
        title: 'Market Price Audit',
        lga_or_city: 'Ikeja, Lagos',
        sample_size: 120,
        deadline: '2026-06-30'
      }
    });
    assert.equal(create.status, 403);
  });

  it('creates, filters, updates status only for owner, and records notes', async () => {
    const created = await apiRequest(baseUrl, 'POST', '/api/requests', {
      cookie: ownerCookie,
      body: {
        title: 'Primary Healthcare Access Survey',
        lga_or_city: 'Akure South, Ondo',
        sample_size: 250,
        deadline: '2026-07-15'
      }
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    requestId = created.body.request.id;
    assert.equal(created.body.request.status, 'pending');

    const filtered = await apiRequest(
      baseUrl,
      'GET',
      '/api/requests?status=pending&lga=Akure'
    );
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.requests.length, 1);

    const forbiddenPatch = await apiRequest(baseUrl, 'PATCH', `/api/requests/${requestId}/status`, {
      cookie: researcherCookie,
      body: { status: 'assigned' }
    });
    assert.equal(forbiddenPatch.status, 403);

    const ownerPatch = await apiRequest(baseUrl, 'PATCH', `/api/requests/${requestId}/status`, {
      cookie: ownerCookie,
      body: { status: 'assigned' }
    });
    assert.equal(ownerPatch.status, 200);
    assert.equal(ownerPatch.body.request.status, 'assigned');

    const noteRes = await apiRequest(baseUrl, 'POST', `/api/requests/${requestId}/notes`, {
      cookie: researcherCookie,
      body: { body: 'Enumerators briefed for Ward 3.' }
    });
    assert.equal(noteRes.status, 201);

    const detail = await apiRequest(baseUrl, 'GET', `/api/requests/${requestId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.notes.length, 1);
  });

  it('logs out and clears the session cookie', async () => {
    const logout = await apiRequest(baseUrl, 'POST', '/api/auth/logout', { cookie: ownerCookie });
    assert.equal(logout.status, 200);
    const setCookie = logout.headers.get('set-cookie') || '';
    assert.match(setCookie, /sp_token=;/i);
  });
});
