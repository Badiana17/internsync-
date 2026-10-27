# InternSync

Mobile app for internship (OJT) scheduling and progress tracking, with a web
admin console. SYSADM group project. Project rules and requirements: [CLAUDE.md](CLAUDE.md).

| Part | Folder | Tech |
|---|---|---|
| REST API | `backend/` | Node.js + Express, PostgreSQL (Neon) |
| Mobile app (students, coordinators) | `mobile/` | React Native, Expo |
| Admin console (system administrator) | `admin/` | React + Vite |
| Daily backup, reminders | `.github/workflows/` | GitHub Actions |

## Run locally

Each part has an `.env.example`. Copy it to `.env` and fill it in (never commit `.env` files).

```bash
cd backend && npm install && npm run migrate && npm run dev   # API on :3000
cd admin   && npm install && npm run dev                      # http://localhost:5173
cd mobile  && npm install && npx expo start                   # scan with Expo Go
```

Backend tests: `cd backend && npm test`. Demo data on the development database: `npm run seed`.

## Docs
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): deploy to Render + Neon, build the APK, demo-day checklist
- [docs/BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md): backups, restore, live restore demo
