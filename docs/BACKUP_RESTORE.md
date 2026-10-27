# Backup & Recovery: InternSync

InternSync has **three layers** of protection:

| Layer | What | How often | Restore with |
|---|---|---|---|
| 1. Automated backup | Full `pg_dump` of the database, made by GitHub Actions | Every day, 02:00 Philippine time | `pg_restore` (see section 4) |
| 2. Manual backup | JSON export of all tables, from the admin console ("Backup now") | Whenever the admin clicks it | Admin console → **Backup & restore** (one click, all or nothing) |
| 3. Neon point-in-time restore | Neon keeps a short history of every change | Always on | Neon console (see section 5) |

> ⚠️ **Backups contain personal data and password hashes.** The GitHub repository must stay **private**.
> Delete downloaded backup files you no longer need, and never upload them anywhere public.

---

## 1. Live demo (admin console), about 5 minutes

**Before the demo:** backend and admin console running, logged in as `admin`.

### Step 1: Create some data
1. Go to **Holidays → + Add holiday**.
2. Date: any free day, e.g. **2026-12-26**. Name: **Backup Demo Day**. Click **Save**.
3. The holiday appears in the list.

### Step 2: Back up
1. Go to **Backup & restore** and click **Backup now**.
2. A file like `internsync-backup-2026-10-27_1545.json` downloads.
3. The **Backup history** table shows a new row: *Manual · success · size · by Grace Villareal*.
4. *(Optional)* **System status** → "Last backup: success".

### Step 3: "Accidentally" delete a record
1. Go to **Holidays** and click **Remove** next to **Backup Demo Day**, then confirm.
2. The holiday is gone from the list.
3. *(Harder version: a record that has no delete button.)* In the Neon console → **SQL Editor**, delete
   one attendance record, for example
   `DELETE FROM attendance_records WHERE id = <id of one of Juan's approved records>;`
   Juan's rendered hours on his progress screen go down.

### Step 4: Restore
1. Go to **Backup & restore → Restore from a backup file** and choose the file from Step 2.
2. The server **checks the file first** (nothing changes yet). The summary table shows, per table,
   *rows now* vs *rows in backup*. For example, holidays shows one fewer row now than in the backup.
3. Type **RESTORE** in the confirmation box. The red button only unlocks with the exact word.
4. Click **Restore this backup**. The message reads "Restore complete."

### Step 5: Prove the record is back
1. **Holidays**: **Backup Demo Day** is back, with the same date and name.
2. *(Harder version)* Juan's attendance record is back with the same id and times, and his hours are back.
3. **Audit logs** (newest first) show the whole story. Nothing was erased, not even by the restore:
   - `Restore completed` (module *backup*): details show the backup's date and row counts
   - `Holiday deleted`: the accidental deletion is still recorded
   - `Backup created`
   - `Holiday created`

### What to explain to the panel
- **All or nothing:** the restore runs in **one database transaction**. If any row fails (for example a
  broken file), PostgreSQL rolls everything back and the data stays exactly as it was. An audit log
  `Restore failed` is written. (This is tested automatically in `backend/test/backup.test.js`.)
- **Validation first:** wrong file type, a different database version, missing tables, unknown or missing
  columns, or a file with no active admin (which would lock everyone out) are all rejected before anything changes.
- **Typed confirmation:** the admin must type `RESTORE`. The server checks the word too.
- **History is never erased:** `audit_logs` and `backup_history` are *merged* (missing rows are added back,
  newer rows are kept), because audit logs are append-only.
- **Data created after the backup is removed:** a restore puts the app data back to the moment of the backup.
  That's why you click **Backup now** right before a restore, so you can undo it.

---

## 2. What is in a backup file

```json
{
  "format": "internsync-backup",
  "format_version": 1,
  "created_at": "2026-10-27T07:45:00.000Z",
  "created_by": { "id": 1, "username": "admin" },
  "schema_version": "016_history_tables_without_user_fk.sql",
  "tables": { "roles": [...], "users": [...], "companies": [...], "...": [...] }
}
```

- All 12 tables. The export reads every table from the same moment (one REPEATABLE READ transaction),
  so the file is consistent even while people use the app.
- The file is created in memory and downloaded by the browser. It is **never stored on the server**
  (Render's disk is temporary anyway).
- `schema_version` must match the database. A backup from an older database version can't be restored
  after new migrations; use the automated `pg_dump` + Neon in that case.

---

## 3. Automated daily backup (GitHub Actions)

File: `.github/workflows/backup.yml`

1. Every day at **02:00 Asia/Manila** (18:00 UTC), GitHub runs `pg_dump` (PostgreSQL 18 client) on the
   **direct (unpooled)** connection.
2. The `.dump` file is uploaded as a **workflow artifact**, kept **7 days**.
3. A row is added to `backup_history` (*Automated · success/failed*), plus an audit log. Both are visible in the
   admin console.

**One-time setup:** GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Used by | Value |
|---|---|---|
| `DATABASE_URL_UNPOOLED` | backup.yml | Neon **production** branch, **direct** (pooling OFF) connection string |
| `API_URL` | scheduled-jobs.yml | The Render backend URL (add after deployment) |
| `JOB_SECRET` | scheduled-jobs.yml | The same `JOB_SECRET` as the backend's environment (add after deployment) |

**Test it now (no need to wait for 02:00):** **Actions → Daily database backup → Run workflow**.
After about 1–2 minutes the run is green, the artifact is listed at the bottom of the run page, and
**Backup & restore** shows an *Automated* row.

**Download a dump:** Actions → pick a run → **Artifacts** → click the file name (it downloads as a .zip).

Notes:
- Scheduled workflows only run on the default branch, can start a few minutes late, and GitHub pauses
  them after 60 days without commits (re-enable under Actions).
- If the run fails, the history shows *Automated · failed*, with a link to the run in the notes.

---

## 4. Restoring an automated `pg_dump` backup

Use this when the JSON backup isn't enough (e.g. after a bad migration, or the whole database is broken).
**Practice on a new Neon branch first, never directly on production.**

1. In Neon: **Branches → Create branch** (e.g. `restore-test`) and copy its **direct** connection string.
2. Install the PostgreSQL 18 client tools on your computer, then:
   ```bash
   pg_restore --clean --if-exists --no-owner --no-privileges \
     --dbname "<restore-test direct connection string>" internsync-2026-10-27_0200.dump
   ```
   (Unzip the artifact first. On Windows, use the same command in PowerShell or Git Bash.)
3. Point a local backend at that branch (in `backend/.env`) and check the data.
4. Only if it's correct, restore production the same way, or use Neon's **branch reset**.

---

## 5. Second safety layer: Neon point-in-time restore

Neon keeps a history of every change for a limited window (check **Project settings → Storage** for your
plan's history retention). In the Neon console:

1. Open **Backup & Restore** in the sidebar (or **Branches → production → Restore**).
2. Pick a date and time **before** the problem happened.
3. Neon restores the branch to that moment. It can also make a copy first, so you can inspect it.

This works even if no backup file exists. It's limited to Neon's history window, which is why we also keep
the daily dumps (7 days) and manual JSON backups.
