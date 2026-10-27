const path = require('node:path');

// Load backend/.env if it exists. On Render there is no .env file;
// the variables come from Render's Environment settings instead.
//
// Scripts started with --production (e.g. `npm run create-admin -- --production`)
// read backend/.env.production instead, so you can work on the PRODUCTION
// database from your laptop on purpose. Both files are git-ignored.
const envFile = process.argv.includes('--production') ? '.env.production' : '.env';
try {
  process.loadEnvFile(path.join(__dirname, '..', envFile));
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
  if (envFile === '.env.production') {
    console.error('backend/.env.production not found (see docs/DEPLOYMENT.md).');
    process.exit(1);
  }
}

// Read a required variable, or stop the app with a clear message.
// We only print the variable NAME, never its value (it may be a secret).
function required(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required environment variable: ${name} (see backend/.env.example)`);
    process.exit(1);
  }
  return value;
}

module.exports = { required };
