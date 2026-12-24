# SurveyPulse Nigeria

Field-research request tracking platform built with Node.js, Express, and SQLite (`better-sqlite3`), with role-based access control (`owner` vs. `researcher`) and `httpOnly` `SameSite=Lax` session cookies.

## Features
- Cookie-based authentication (`/api/auth/register`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`) using `bcrypt` password hashes and JWTs.
- Strict RBAC: `owner` accounts can create requests and update request statuses; `researcher` accounts can filter requests, inspect details, and post field notes.
- Parameterized SQLite queries in WAL mode with foreign-key enforcement.
- Browser console served from `public/` using `credentials: 'include'`.

## Setup
1. Install dependencies: `npm install`
2. Seed the database: `node src\seed.js`
3. Start the server: `node -e "const app = require('./src/app'); const port = process.env.PORT || 3000; app.listen(port, () => console.log('Listening on [http://127.0.0.1](http://127.0.0.1):' + port));"`

## Environment Variables
- `PORT` ? HTTP port (defaults to `3000` in your local runner)
- `SQLITE_PATH` ? Path to SQLite database file (defaults to `data/surveypulse.db`)
- `JWT_SECRET` ? Signing secret for session cookies

## Database Schema
- `users` ? `id`, `name`, `email`, `password_hash`, `role` (`researcher`, `owner`, `admin`), `created_at`
- `requests` ? `id`, `owner_id` (FK -> `users.id`), `title`, `lga_or_city`, `sample_size`, `deadline`, `status` (`pending`, `assigned`, `completed`), `created_at`
- `request_notes` ? `id`, `request_id` (FK -> `requests.id`), `author_id` (FK -> `users.id`), `body`, `created_at`

## Seeded Accounts
- Owner: `owner@surveypulse.ng` / `Password123!`
- Researcher: `researcher@surveypulse.ng` / `Password123!`

## Testing
Run `npm test`.
