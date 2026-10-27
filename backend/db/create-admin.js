// npm run create-admin [-- --production]
//
// Creates an admin account with a random TEMPORARY password (shown once).
// The admin must change it and accept the privacy notice on first login.
// Use it to create the first admin on a new (empty) production database.
const readline = require('node:readline');
const { Client } = require('pg');
const { required } = require('../src/config');
const { hashPassword, generateTemporaryPassword } = require('../src/services/passwords');

const USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,50}$/;

async function main() {
  const url = new URL(required('DATABASE_URL_UNPOOLED'));
  // Reads answers line by line (works when typing, and when answers are piped in).
  const rl = readline.createInterface({ input: process.stdin });
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (question) => {
    process.stdout.write(question);
    const { value, done } = await lines.next();
    if (done) throw new Error('Cancelled. Nothing was created.');
    return value.trim();
  };

  // Show WHERE we are about to write (host only, never the password).
  console.log(`Database: ${url.host} (NODE_ENV=${process.env.NODE_ENV ?? 'not set'})`);
  const fullName = await ask('Full name: ');
  const email = (await ask('Email: ')).toLowerCase();
  const username = await ask('Username: ');
  if (!fullName || !email.includes('@') || !USERNAME_PATTERN.test(username)) {
    rl.close();
    throw new Error('Invalid input. Username: 3-50 letters, numbers, dot, dash or underscore.');
  }
  const confirmed = (await ask(`Create admin "${username}" on ${url.host}? Type yes: `)) === 'yes';
  rl.close();
  if (!confirmed) throw new Error('Cancelled. Nothing was created.');

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  const client = new Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: true } });
  await client.connect();
  try {
    await client.query('BEGIN');
    const { rows: [user] } = await client.query(
      `INSERT INTO users (role_id, full_name, email, username, password_hash, must_change_password)
       VALUES ((SELECT id FROM roles WHERE name = 'admin'), $1, $2, $3, $4, true)
       RETURNING id`,
      [fullName, email, username, passwordHash],
    );
    await client.query(
      `INSERT INTO audit_logs (action, module, details) VALUES ('user_created', 'users', $1)`,
      [{ user_id: user.id, created_by: 'create-admin script', new: { full_name: fullName, email, username, role: 'admin' } }],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.code === '23505') throw new Error('That username or email already exists.');
    throw err;
  } finally {
    await client.end();
  }

  console.log(`\nAdmin "${username}" created.`);
  console.log(`Temporary password: ${temporaryPassword}`);
  console.log('Log in to the admin console; you will be asked to change it. It is not shown again.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
