Claude.md 

# InternSync — Project Guide for Claude

InternSync is our group's SYSADM (System Administration) school project: **a mobile application for internship (OJT) scheduling and progress tracking**, with a web-based admin console. We are 4 BSIT students. Read this whole file before every task.

## How to work with us
- Work **one phase at a time** (we will tell you which phase). Do not build features from later phases unless asked.
- Before writing code for a phase, show a short plan (files to create/change). Then build it.
- After each phase: run the tests/build, start the app, and prove the feature works (show the command output). Then summarize what changed in simple terms (casual Taglish is okay).
- Keep the code simple and readable for students. Add short comments on anything non-obvious. No unnecessary libraries.
- **Never** commit `.env` files, passwords, or the database connection string. Never print secrets in logs.
- **Ask before** any destructive database action (dropping tables, deleting data, resetting the database).
- If something in this file is unclear or contradicts itself, ask us instead of guessing.

## Tech stack (all JavaScript, all free)
| Part | Tech | Folder | Hosting |
|---|---|---|---|
| Mobile app (Students, Coordinators) | React Native with **Expo** | `mobile/` | Android APK (shared via link) |
| Web admin console (System Administrator) | **React + Vite** | `admin/` | Render Static Site (free) |
| Backend / REST API | **Node.js + Express** | `backend/` | Render Web Service (free, **Singapore** region) |
| Database | **PostgreSQL** on **Neon** (free plan, Singapore region) | `backend/db/` | Neon |
| Push notifications | `expo-notifications` + Expo Push Service | `mobile/`, `backend/` | Free |
| Automated backups | GitHub Actions scheduled workflow | `.github/workflows/` | Free |

Repo layout (monorepo, one **private** GitHub repo):
```
internsync/
├── CLAUDE.md
├── backend/
├── mobile/
├── admin/
└── .github/workflows/
```

### Backend details
- Database driver: `pg` (node-postgres) with a connection **Pool**. Use Neon's **pooled** connection string for the app (`DATABASE_URL`) and the **direct/unpooled** one (`DATABASE_URL_UNPOOLED`) for migrations and `pg_dump`. Use SSL (`sslmode=require`).
- Plain SQL migration files in `backend/db/migrations/` run by a small script (`npm run migrate`). No ORM.
- `npm run seed` creates demo data (see "Seed data").
- Security packages: `bcrypt` (password hashing), `jsonwebtoken` (JWT), `helmet`, `cors`, `express-rate-limit`, and a validation library (`zod`).
- Tests: Node's built-in test runner (`node --test`). Required for hours computation and key business rules.
- Env vars (put in `backend/.env`, and later in Render's Environment settings): `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `JWT_SECRET`, `ADMIN_ORIGIN` (the admin site URL, for CORS), `PORT`, `TZ_DISPLAY=Asia/Manila`.
- Provide a `backend/.env.example` with placeholder values only.

### Mobile details
- Expo (managed). API base URL from `EXPO_PUBLIC_API_URL`.
- Store the login token with `expo-secure-store` (never AsyncStorage for tokens).
- Location: `expo-location` (for geofenced time-in). Notifications: `expo-notifications`.
- Developed/tested on a real Android phone using the **Expo Go** app. Final build = signed release **APK**.

### Admin console details
- React + Vite, simple clean UI. API base URL from `VITE_API_URL`.
- Only users with role `admin` may log in. Others get "Access denied."

## Users and roles (RBAC)
Three roles. **The backend enforces every permission** — never trust the client.

| Role | Platform | Can do |
|---|---|---|
| `student` (OJT Student) | Mobile app | View own schedule; time in / time out; view own attendance history, rendered/remaining hours, progress %, projected completion date; file attendance correction requests; see request status |
| `coordinator` (Coordinator / Supervisor) | Mobile app | View assigned students and their progress; create/update schedules for assigned students; review flagged attendance; approve/reject correction requests; view reports |
| `admin` (System Administrator) | Web admin console | Create/edit/deactivate user accounts and roles; assign students to coordinators and companies; manage companies (with geofence); manage holidays; view audit logs; backup and restore; view system monitoring |

- One login system shared by mobile and web. Students/coordinators who try to log in to the admin console are rejected; admin-only API routes reject non-admins even if called directly.
- Accounts are created by the admin with a temporary password; the user **must change it on first login**.
- Accounts are **deactivated, never deleted** (soft delete) so their records stay intact.

## Core business rules (get these exactly right)
### Time
- **Server time only.** The phone never sends the timestamp; the server stamps time-in/out with its own clock.
- Store all timestamps as `timestamptz` (UTC). Display everything in **Asia/Manila (UTC+8)**.
- Determine "today" and the workday in Asia/Manila time, not UTC.

### Attendance
- A student can only have **one open time-in** at a time. Block: double time-in, time-out without time-in.
- Time-in on a non-scheduled day or a holiday is allowed but **flagged** (`unscheduled`) for coordinator review.
- **Geofence:** each company has latitude, longitude, and radius (meters, default 150). The app sends the device's GPS location with time-in/out; the server checks the distance (Haversine). Outside the radius or no GPS → record is allowed but **flagged** (`outside_geofence` / `no_location`).
- Flagged records are `pending` and do **not** count toward hours until a coordinator approves them. Unflagged records are `approved` automatically.
- **Missing time-out:** a daily job (end of day, Asia/Manila) marks any still-open record as `incomplete` and notifies the student to file a correction. Never guess the time-out.
- Late / undertime: compare against the assigned schedule and label the record (`late`, `undertime`) — informational only.

### Hours computation
- Store durations in **minutes** (integers) to avoid rounding errors. Display as hours with 2 decimals.
- Rendered minutes for a day = (time_out − time_in) − lunch deduction, where lunch deduction = **60 minutes if the raw duration is more than 5 hours**, else 0.
- **Daily cap: 8 hours (480 minutes).** Excess is not counted.
- Only `approved` records count.
- Required hours are stored **per student** (`required_hours`, e.g., 486) — never hardcode.
- Progress % = approved rendered hours ÷ required hours (max 100%).
- **Projected completion date:** from remaining hours and the student's assigned schedule (workdays, shift length after lunch deduction), skipping holidays.
- Put all of this in one module (e.g., `backend/src/services/hours.js`) with unit tests covering: normal day, short day (no lunch deduction), over 8 hours (cap), late arrival, missing time-out, flagged record (not counted), holiday, shift that crosses midnight.

### Corrections (never edit raw records)
- The original attendance record is **never overwritten or deleted**.
- Student files a correction request: date, corrected time-in and/or time-out, reason (required).
- Coordinator approves or rejects with an optional note. On approval, create a **new corrected attendance record** linked to the original (`corrects_record_id`); the original is marked `superseded`. Hours use the corrected record.
- Every step is written to the audit log.

### Schedules
- A schedule = student, workdays (Mon–Sun flags), shift start, shift end, effective_from, effective_to (nullable).
- Changing a schedule creates a new schedule row with a new effective date; old schedules are kept so the past is not rewritten.

## Database tables (PostgreSQL)
Design these with proper primary keys, foreign keys, `NOT NULL`, `CHECK` constraints, and indexes on foreign keys and dates. All tables get `created_at`; mutable ones get `updated_at`.
- `roles` (id, name: student/coordinator/admin, description)
- `users` (id, role_id, full_name, email unique, username unique, password_hash, must_change_password, is_active, failed_login_attempts, locked_until, last_login_at)
- `companies` (id, name, address, latitude, longitude, geofence_radius_m)
- `student_profiles` (user_id PK/FK, student_no, program, required_hours, company_id, coordinator_id → users)
- `schedules` (id, student_id, mon..sun booleans, shift_start, shift_end, effective_from, effective_to, created_by)
- `attendance_records` (id, student_id, work_date, time_in, time_out, in_lat, in_lng, out_lat, out_lng, status: approved/pending/rejected/incomplete/superseded, flags text[], rendered_minutes, corrects_record_id, reviewed_by, reviewed_at)
- `correction_requests` (id, attendance_record_id nullable, student_id, work_date, requested_time_in, requested_time_out, reason, status: pending/approved/rejected, reviewed_by, review_note, reviewed_at)
- `holidays` (id, date unique, name)
- `audit_logs` (id, user_id nullable, action, module, details jsonb, ip_address, user_agent, created_at) — **append-only**: no update/delete routes, including for admin.
- `backup_history` (id, type: automated/manual, status, file_name, size_bytes, triggered_by, created_at, notes)
- `push_tokens` (id, user_id, token, created_at)
- `consents` (id, user_id, consent_version, agreed_at) — Data Privacy Act (RA 10173) consent on first login.

## Security requirements (graded — implement and be able to demo)
- Passwords hashed with bcrypt (cost 10+). Minimum 8 characters.
- JWT access tokens expire (8 hours). Mobile auto-logs out on expiry; admin console auto-logs out after 30 minutes of inactivity.
- **Account lockout:** 5 failed logins → locked for 15 minutes. Log failed logins.
- Rate limit the login route and the API in general.
- Validate every request body on the server (zod). Parameterized SQL only — never build SQL with string concatenation.
- `helmet`, CORS restricted to `ADMIN_ORIGIN` (mobile app requests don't need CORS).
- HTTPS in production (Render provides it).
- Generic error messages to clients; details only in server logs.
- Students can only access their own data; coordinators only their assigned students.

## Audit logging
Log at least: login success/failure, logout, password change, account create/update/deactivate, role change, schedule create/update, time-in/out, flagged records, correction request create/approve/reject, holiday changes, backup/restore actions. Each log has who, what, when, IP, and a JSON `details` with old/new values when something changes. Admin console: filterable by user, module, action, and date range; read-only.

## System monitoring (admin console)
- `GET /health` (public): returns status, uptime, and whether the database is reachable. Used by an uptime monitor.
- Admin "System Status" page: API status, database connection, database size (`pg_database_size`), table row counts, active users (logged in last 24h), last backup time and status, recent errors (last 50 server errors, stored in a table or in-memory ring buffer — explain the choice).

## Backup & recovery (graded — must demo a live restore)
1. **Automated daily backup:** GitHub Actions workflow (cron, early morning Asia/Manila) runs `pg_dump` using `DATABASE_URL_UNPOOLED` from GitHub Secrets and uploads the dump as a workflow artifact (retention 7 days). The repo must be **private** because the dump contains personal data. Record the result in `backup_history` (via an authenticated API call or a direct insert).
2. **Manual backup (admin console "Backup now"):** backend exports all tables to a JSON file the admin downloads; logged in `backup_history` and `audit_logs`.
3. **Restore (admin console):** admin uploads a backup file → backend validates it → shows a summary → admin types a confirmation → restore runs inside **one transaction** (all or nothing) → logged. Admin only.
4. Write `docs/BACKUP_RESTORE.md` with step-by-step demo instructions: create data → backup → delete a record → restore → show the record is back. Also mention Neon's built-in point-in-time restore as a second safety layer.

## Notifications (should-have)
Time-in reminder 15 minutes after shift start if not yet timed in; time-out reminder at shift end; correction approved/rejected; schedule changed. Scheduled reminders run from the backend or a GitHub Actions cron calling a protected endpoint (Render free has no cron).

## Free-tier constraints (keep in mind)
- Render free web services **sleep after ~15 minutes** idle and take up to ~1 minute to wake. Add a lightweight `/health` route for an uptime monitor ping. The mobile app should show a friendly "Waking up the server…" message on slow first requests (longer timeout + retry).
- Render's filesystem is **ephemeral** — never store uploads or backups on the server's disk.
- Neon free compute suspends after 5 minutes idle (first query is slower) and has 1 GB storage per project.

## Seed data (`npm run seed`)
1 admin, 2 coordinators, 6 students, 2 companies (real-looking coordinates in the Philippines), schedules for all students, and about 3 weeks of attendance history (including a late day, a flagged outside-geofence day, a missing time-out, and one pending correction), plus a few Philippine holidays. Print the demo login credentials when seeding. Seed must refuse to run against production unless `--force` is passed.

## Deployment (final phase)
- Backend → Render Web Service, **Singapore** region, root directory `backend/`, env vars set in Render.
- Admin → Render Static Site, root directory `admin/`.
- Mobile → set `EXPO_PUBLIC_API_URL` to the Render backend URL, build a signed release APK (local build with Android SDK, or EAS Build).
- `docs/DEPLOYMENT.md` with every step, plus a demo-day checklist (wake the server 10 minutes before, backup mobile data, demo accounts ready).

## Scope priority
- **Must-have:** auth + RBAC, user management, companies, schedules, time-in/out with server time, geofence flagging, hours computation + progress, corrections workflow, audit logs, monitoring page, backup & restore, deployment.
- **Should-have:** push notifications, projected completion date, attendance report export (CSV/PDF) for coordinators.
- **Nice-to-have:** DTR PDF with signature lines, offline time-in queue, device binding.
Finish must-haves completely and tested before starting should-haves.