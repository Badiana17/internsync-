# Deploying InternSync

Everything runs on free plans:

| Part | Where | URL (example) |
|---|---|---|
| Database | Neon, `production` branch (Singapore) | — |
| Backend API | Render **Web Service**, Singapore | `https://internsync-api.onrender.com` |
| Admin console | Render **Static Site** | `https://internsync-admin.onrender.com` |
| Mobile app | Signed release **APK** built by EAS, shared by link | — |
| Backups, reminders | GitHub Actions (private repo) | — |
| Keep-awake ping | UptimeRobot (or any uptime monitor) | — |

> Your real URLs depend on the names you choose. If a name is taken, Render adds a suffix.
> Wherever this guide says `<API_URL>` or `<ADMIN_URL>`, use your real URLs (**https, no trailing slash**).

**Never paste secrets** (connection strings, passwords, keys) into chat, slides, screenshots or the repo.
They only go into Render's Environment page, GitHub Secrets, or the git-ignored `backend/.env.production`.

---

## 0. Before you start

Accounts (all free): **GitHub**, **Render** (sign up with GitHub), **Neon** (you have it), **UptimeRobot**,
**Expo** (expo.dev). For push notifications, also **Firebase** (see Phase 8 notes in section 7).

---

## 1. Put the code on GitHub (private repo)

1. GitHub → **New repository** → name `internsync` → **Private** → don't add a README/.gitignore → Create.
2. On your laptop, in the `internsync` folder:
   ```bash
   git remote add origin https://github.com/<your-username>/internsync.git
   git push -u origin main
   ```
3. Invite your groupmates: repo → **Settings → Collaborators**.

> It **must stay private**: the daily database backups are stored as workflow artifacts in this repo.

---

## 2. Neon production branch

1. Neon → project **InternSync** → branch switcher → **production**.
2. **Roles → `neondb_owner` → Reset password** (the old one was exposed during development).
3. **Connect** → copy two strings:
   - **Pooled** (pooling ON, host contains `-pooler`) → this is `DATABASE_URL`
   - **Direct** (pooling OFF) → this is `DATABASE_URL_UNPOOLED`
   - In both, change `sslmode=require` to `sslmode=verify-full`.

Keep them in a password manager for the next steps. Don't send them in chat.

---

## 3. Backend → Render Web Service

1. Render dashboard → **New → Web Service** → connect GitHub → pick the `internsync` repo.
2. Settings:

   | Field | Value |
   |---|---|
   | Name | `internsync-api` |
   | Region | **Singapore (Southeast Asia)** (same region as Neon) |
   | Branch | `main` |
   | Root Directory | `backend` |
   | Runtime | Node |
   | Build Command | `npm ci && npm run migrate` |
   | Start Command | `npm start` |
   | Instance Type | **Free** |

   **Why `npm run migrate` in the build:** the free plan has no shell or pre-deploy step, so every deploy
   applies new migrations to production. They are safe to re-run. If a migration fails, the build fails and
   the previous version keeps running.

3. **Environment Variables** (Add Environment Variable):

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | Neon production **pooled** string (step 2) |
   | `DATABASE_URL_UNPOOLED` | Neon production **direct** string (step 2) |
   | `JWT_SECRET` | click **Generate** (a new random value, not the development one) |
   | `JOB_SECRET` | click **Generate** (you'll copy it to GitHub in step 6) |
   | `ADMIN_ORIGIN` | `https://example.com` for now. You'll set the real admin URL in step 4. |
   | `NODE_ENV` | `production` |
   | `TZ_DISPLAY` | `Asia/Manila` |
   | `EXPO_ACCESS_TOKEN` | *(optional, only if "enhanced push security" is on in Expo)* |

   Do **not** add `PORT`; Render sets it.
4. **Advanced → Health Check Path:** `/health`. Auto-Deploy: **On Commit**.
5. **Create Web Service.** In the **Logs** you should see:
   ```
   Applied 014_users_auth_additions.sql … Applied 017_notification_log.sql
   Done. Applied 4 migration(s).
   InternSync API listening on http://localhost:10000
   ```
6. **Check:** open `<API_URL>/health` → `{"status":"ok", … "database":"reachable"}`.
7. Copy the URL at the top of the service page. That's your **`<API_URL>`**.

---

## 4. Admin console → Render Static Site

1. **New → Static Site** → same repo.

   | Field | Value |
   |---|---|
   | Name | `internsync-admin` |
   | Branch | `main` |
   | Root Directory | `admin` |
   | Build Command | `npm ci && npm run build` |
   | Publish Directory | `dist` |
   | Environment Variable | `VITE_API_URL` = `<API_URL>` |

2. **Create Static Site**, then go to **Redirects/Rewrites → Add rule**:
   Source `/*` · Destination `/index.html` · Action **Rewrite**.
   (Without this, refreshing a page like `/users/5` shows "Not Found".)
3. Copy the site URL. That's your **`<ADMIN_URL>`**.
4. **Allow the console to call the API (CORS):** backend service → **Environment** → set
   `ADMIN_ORIGIN` = `<ADMIN_URL>` exactly (https, no trailing slash) → **Save**. Render redeploys.

> `VITE_API_URL` is built into the site. If the backend URL ever changes, update it and click
> **Manual Deploy → Clear build cache & deploy**.

---

## 5. Create the first admin (production is empty)

The demo seed refuses to run on production. Create one real admin instead:

1. In `backend/`, copy `.env.example` to **`.env.production`** (git-ignored) and fill it in:
   `DATABASE_URL`, `DATABASE_URL_UNPOOLED` (production strings from step 2), `NODE_ENV=production`.
   The other values can stay as in the example; this file is only used for scripts on your laptop.
2. Run:
   ```bash
   cd backend
   npm run create-admin -- --production
   ```
   It shows the database host, asks for full name, email and username, asks you to type `yes`, then prints
   a **temporary password once**.
3. Open `<ADMIN_URL>`, log in, set your own password, then accept the privacy notice.
4. In the console, create the rest: **Companies** (pick the location on the map), coordinators, and students.

> *Optional, for a demo-only system:* `npm run seed -- --production --force` fills an **empty** production
> database with the demo accounts (it refuses if any user exists, so run it **instead of** create-admin).
> Their passwords are in the repo (`db/seed.js`), so change them, or deactivate those accounts, after the demo.

---

## 6. GitHub Actions secrets (backups and reminders)

Repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Value |
|---|---|
| `DATABASE_URL_UNPOOLED` | Neon production **direct** string |
| `API_URL` | `<API_URL>` |
| `JOB_SECRET` | the same value as `JOB_SECRET` on Render (Render → Environment → reveal → copy) |

Then **Actions** tab:
- **Daily database backup → Run workflow.** It should turn green, an artifact appears, and the admin
  console → **Backup & restore** shows an *Automated · success* row.
- **Scheduled jobs → Run workflow.** It should turn green; the log shows `{"checked_students":…}`.

They then run by themselves: the backup daily at 02:00 Manila, and the jobs every 15 minutes from 06:00 to 20:45 Manila
(why not 24 h: see the comment at the top of `scheduled-jobs.yml`).

---

## 7. Mobile app → signed release APK

1. **Point the app at the live API:** in `mobile/eas.json`, replace both
   `https://REPLACE-WITH-YOUR-BACKEND.onrender.com` with `<API_URL>`. Commit and push.
   (`mobile/.env` is only for local testing and is **not** uploaded to EAS.)
2. In `mobile/`:
   ```bash
   npx eas-cli@latest login
   npx eas-cli@latest init          # once: links the app to your Expo project (adds projectId to app.json)
   ```
3. *(Push notifications)* Do the Firebase / FCM steps from Phase 8: put `google-services.json` in `mobile/`,
   add `"googleServicesFile": "./google-services.json"` under `"android"` in `app.json`, and upload the FCM V1
   key with `npx eas-cli@latest credentials`. **Commit** `app.json` and `google-services.json`, but **never**
   the service-account key.
4. Build:
   ```bash
   npx eas-cli@latest build --profile production --platform android
   ```
   When asked **"Generate a new Android Keystore?"** answer **Yes**. EAS creates and keeps the signing key
   (that's what makes it a *signed release* APK; keep using the same Expo project so updates install over it).
   The build takes about 10–20 minutes in the free queue.
5. At the end you get a link. Open it on a phone → **Install** (allow "install unknown apps"). Share the same
   link with groupmates and testers.

> The API URL is built into the APK. If it changes, rebuild. Only the backend and admin redeploy
> automatically when you push.

### 7b. Local build (Android Studio / Gradle) with our own signing key

The APK we hand out is built on the team laptop instead of EAS:

1. Set `EXPO_PUBLIC_API_URL=<API_URL>` in `mobile/.env`.
2. In `mobile/android`: `gradlew app:createBundleReleaseJsAndAssets --rerun app:assembleRelease`
   (the `--rerun` makes sure the new URL is bundled). The APK is
   `mobile/android/app/build/outputs/apk/release/app-release.apk`.
3. Set `mobile/.env` back to `http://localhost:3000` for local testing.

**Signing key.** Release builds are signed with the InternSync key
(`CN=InternSync, O=EARIST College of Computing Studies`, certificate SHA-256 `7b860fb1…c440ec206ed3326`).
The keystore is `%USERPROFILE%\internsync-keystore\internsync-release.jks`; its path and password are in
`%USERPROFILE%\.gradle\gradle.properties` (`INTERNSYNC_UPLOAD_*`). Both are outside the repo and must
**never** be committed or shared in chat.

> ⚠️ **Back up both files** (the `.jks` and the `INTERNSYNC_UPLOAD_*` lines) somewhere private, e.g. a
> personal Google Drive folder. Android only installs an update over the app if it has the **same key**.
> If the key is lost, everyone has to uninstall the app and install a new one.
> Phones that installed an older debug-signed APK must uninstall it once before installing a signed one.

---

## 8. Uptime monitor (keep the server awake)

Render's free server sleeps after ~15 minutes without requests, and the next request then waits up to a minute.

1. UptimeRobot → **New monitor** → type **HTTP(s)**.
2. URL: `<API_URL>/health`. Interval: **10 minutes**. Alert contact: your email.
3. A red monitor means the API or the database is down (`/health` returns 503 when the database is unreachable).

**Why 10 and not 5 minutes:** `/health` also checks the database, so every ping wakes Neon too. Neon's free
compute suspends after 5 idle minutes, and a 10-minute interval still lets it rest between pings while Render
stays awake. Check **Neon → Usage** after a few days. If compute hours run high, use a longer interval
(the app's "Waking up the server…" message covers the slow first request).

---

## 9. Verify the full demo flow on the live system

Do this once after deploying, and again the day before the demo.

| # | Who / where | Do | Expected |
|---|---|---|---|
| 1 | Admin, web | **Companies → + New company** at the place you'll test from (search it on the map, or click "Use my location", then drag the pin onto the building). **Users → + New user**: a coordinator, then a student (company = that company, coordinator = that coordinator). | Temporary passwords shown once. Users list shows both with "Temp password". |
| 2 | Coordinator, app | Log in with the temp password → change password → accept the notice → **My students** → the student → **Set schedule** (today included, shift covering now). | Schedule saved; history shows 1 version. (With the APK + Firebase, the student phone gets "Your OJT schedule changed".) |
| 3 | Student, app | Log in → change password → accept → **Today** shows the schedule → **TIME IN** (allow location) → later **TIME OUT**. | Green "Timed in." (not flagged, because you are inside the geofence). The record appears with its hours. |
| 4 | Student, app | **Today** → progress ring; **History**. | Rendered hours > 0, the % and projected finish date are updated. |
| 5 | Coordinator, app | **My students** → the student. | Same hours and progress; schedule and history visible. |
| 6 | Admin, web | **Audit logs** (filter by user or module); **Backup & restore → Backup now**; **System status**. | `user_created`, `password_changed`, `consent_given`, `schedule_created`, `time_in`, `time_out` all present; a backup file downloads and a *Manual · success* row appears; System status all green. |

---

## 10. Updating later

- **Backend / admin:** `git push` → Render redeploys automatically (and applies new migrations).
- **Mobile:** only if mobile code changed → build again (step 7.4) → share the new link.
- **Database changes:** always as a new file in `backend/db/migrations/`, never by editing old ones.

---

## 11. Demo-day checklist

**The day before**
- [ ] GitHub **Actions**: last *Daily database backup* and *Scheduled jobs* runs are green.
- [ ] Admin console → **Backup now**, and keep the file on a USB drive or in private storage (it contains personal data).
- [ ] UptimeRobot monitor is green.
- [ ] Run the **section 9 flow** once on the live system.
- [ ] **Demo company geofence = the demo venue.** Create or edit a company and put its pin on the classroom (map search or "Use my location"),
      otherwise every time-in is flagged "outside company area". (Or show that flag on purpose as a feature.)
- [ ] Demo accounts ready (admin, 1–2 coordinators, 2–3 students), each with a schedule that covers demo time.
      Passwords are written down privately, not on slides.
- [ ] APK installed on every demo phone; logged in once; location and notification permissions allowed.
- [ ] Rehearse the backup → delete → restore demo ([BACKUP_RESTORE.md](BACKUP_RESTORE.md)).

**10 minutes before**
- [ ] Open `<API_URL>/health` in a browser to **wake the server** (wait for `"status":"ok"`).
- [ ] Open `<ADMIN_URL>` and log in (the console logs out after 30 min of inactivity, so log in close to your turn).
- [ ] Phones: charged, Wi-Fi or mobile data on, **GPS on**, the app open on the right account.
- [ ] Laptop: on the projector, zoomed to 125%, other tabs closed.

**If something goes wrong**
- Slow first request: that's the "Waking up the server…" banner. Wait up to a minute and explain why (free plan).
- "Can't reach the server": check `<API_URL>/health`; Render dashboard → Logs.
- Backup plan: run locally (`npm run dev` in `backend/` and `admin/`, Expo Go for the app), plus screenshots or a screen recording.

**After the demo**
- [ ] Deactivate demo accounts you don't need (accounts are never deleted).
- [ ] Delete downloaded backup files you no longer need.

---

## 12. Troubleshooting

| Problem | Fix |
|---|---|
| Render build fails at `npm run migrate` | Check `DATABASE_URL_UNPOOLED` (direct string, `verify-full`). Read the log line after "Migration … failed". |
| Admin console: "Can't reach the server", and the browser console shows a CORS error | `ADMIN_ORIGIN` on the backend must equal the admin URL exactly (https, no trailing slash). |
| Admin console: refreshing a page gives "Not Found" | Add the Rewrite rule `/*` → `/index.html` (step 4.2). |
| Admin console calls the wrong API | Fix `VITE_API_URL`, then **Clear build cache & deploy**. |
| App: "Can't reach the server" | The APK was built with the wrong `EXPO_PUBLIC_API_URL` (eas.json). Fix it and rebuild. |
| No push notifications | APK (not Expo Go); Firebase `google-services.json` + FCM V1 key uploaded; Profile → "Send test notification". |
| Audit logs show the same IP for everyone | Expected only behind one proxy. If all IPs look like Render's, tell us (the `trust proxy` setting). |
| `/health` says database unreachable | Neon dashboard: is the production branch active? Was the password reset without updating Render? |
