// The mobile app registers its Expo push token here after login.
// One token = one phone. If someone else logs in on the same phone, the token
// moves to the new user (so the previous user stops getting notifications there).
const express = require('express');
const { z } = require('zod');
const { pool } = require('../db');
const { authenticate, requireSetupComplete } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { PUSH_TOKEN_PATTERN, notifySafely } = require('../services/push');

const router = express.Router();
router.use(authenticate, requireSetupComplete);

const tokenSchema = z.strictObject({
  token: z.string().max(200).regex(PUSH_TOKEN_PATTERN, 'Not an Expo push token.'),
});

router.post('/', validateBody(tokenSchema), async (req, res) => {
  await pool.query(
    `INSERT INTO push_tokens (user_id, token) VALUES ($1, $2)
     ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id`,
    [req.user.id, req.body.token],
  );
  res.json({ registered: true });
});

router.delete('/', validateBody(tokenSchema), async (req, res) => {
  await pool.query('DELETE FROM push_tokens WHERE token = $1 AND user_id = $2', [req.body.token, req.user.id]);
  res.json({ registered: false });
});

// "Send test notification" button in the app's Profile screen.
router.post('/test', async (req, res) => {
  const { sent } = await notifySafely(pool, [req.user.id], {
    title: 'InternSync test notification',
    body: 'Push notifications work on this phone. 🎉',
    data: { url: '/' },
  });
  res.json({ sent });
});

module.exports = router;
