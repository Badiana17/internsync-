const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const { z } = require('zod');

// bcrypt "cost": each +1 doubles the time needed to hash (and to crack).
// CLAUDE.md requires 10 or more.
const BCRYPT_COST = 12;
const MIN_LENGTH = 8;
// bcrypt ignores everything after the first 72 bytes, so we reject longer
// passwords instead of silently cutting them.
const MAX_BYTES = 72;

const newPasswordSchema = z
  .string()
  .min(MIN_LENGTH, `Password must be at least ${MIN_LENGTH} characters.`)
  .refine((pw) => Buffer.byteLength(pw, 'utf8') <= MAX_BYTES, 'Password is too long (max 72 bytes).');

function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_COST);
}

function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

// Used when the username doesn't exist: we still run one bcrypt compare so the
// response takes the same time. Otherwise an attacker could tell which
// usernames exist just by measuring how fast the server answers.
let dummyHash;
async function verifyAgainstDummy(password) {
  dummyHash ??= await bcrypt.hash('not-a-real-password', BCRYPT_COST);
  await bcrypt.compare(password, dummyHash);
  return false;
}

// 12 random characters, skipping look-alikes (0/O, 1/l/I) so it's easy to
// read out loud or copy from a screen.
const TEMP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
function generateTemporaryPassword(length = 12) {
  let password = '';
  for (let i = 0; i < length; i++) {
    password += TEMP_ALPHABET[crypto.randomInt(TEMP_ALPHABET.length)];
  }
  return password;
}

module.exports = {
  newPasswordSchema,
  hashPassword,
  verifyPassword,
  verifyAgainstDummy,
  generateTemporaryPassword,
};
