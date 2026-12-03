const express = require('express');
const sharp = require('sharp');
const { z } = require('zod');
const { pool } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { HttpError } = require('../middleware/errors');

const router = express.Router();
router.use(authenticate, requireRole('student', 'coordinator'), requireSetupComplete);
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const photoSchema = z.strictObject({
  photo: z.string().min(4).max(87384).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Choose a valid photo.'),
});

router.get('/profile-photo', async (req, res) => {
  const { rows: [row] } = await pool.query('SELECT jpeg_base64 FROM profile_photos WHERE user_id = $1', [req.user.id]);
  res.json({ photo: row?.jpeg_base64 ?? null });
});

router.put('/profile-photo', validateBody(photoSchema), async (req, res) => {
  let photo;
  try {
    const source = Buffer.from(req.body.photo, 'base64');
    if (source.length > 65536 || source.toString('base64') !== req.body.photo) throw new Error('Invalid encoding');
    const image = sharp(source, { limitInputPixels: 1024 * 1024 });
    if ((await image.metadata()).format !== 'jpeg') throw new Error('Expected JPEG');
    photo = (await image.rotate().resize(192, 192, { fit: 'cover' }).jpeg({ quality: 82 }).toBuffer()).toString('base64');
  } catch {
    throw new HttpError(400, 'This photo could not be processed. Choose a different image.');
  }
  await pool.query(
    `INSERT INTO profile_photos (user_id, jpeg_base64) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET jpeg_base64 = EXCLUDED.jpeg_base64`,
    [req.user.id, photo],
  );
  res.json({ photo });
});

router.delete('/profile-photo', async (req, res) => {
  await pool.query('DELETE FROM profile_photos WHERE user_id = $1', [req.user.id]);
  res.json({ photo: null });
});

router.get('/notifications', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, title, body, destination, read_at, created_at
       FROM mobile_notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 50`,
    [req.user.id],
  );
  res.json({ notifications: rows });
});

router.put('/notifications/:id/read', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) throw new HttpError(404, 'Notification not found.');
  const { rows: [row] } = await pool.query(
    `UPDATE mobile_notifications SET read_at = COALESCE(read_at, now())
       WHERE id = $1 AND user_id = $2 RETURNING read_at`,
    [id, req.user.id],
  );
  if (!row) throw new HttpError(404, 'Notification not found.');
  res.json(row);
});

module.exports = router;
