# InternSync admin console

React + Vite web console for the System Administrator (users, companies,
holidays, audit logs, system status, backup & restore).

```bash
cp .env.example .env      # VITE_API_URL=http://localhost:3000
npm install
npm run dev               # http://localhost:5173 (must be this port: CORS)
npm run build             # production build in dist/
npm run lint
```

Deployment: see [../docs/DEPLOYMENT.md](../docs/DEPLOYMENT.md).
