const express = require('express');
const { z } = require('zod');
const { withTransaction } = require('../db');
const { authenticate } = require('../middleware/auth');
const { validateBody } = require('../middleware/validate');
const { HttpError } = require('../middleware/errors');
const { writeAudit } = require('../services/audit');
const { CONSENT_VERSION, CONSENT_TEXT } = require('../services/consent');

const router = express.Router();
router.use(authenticate);

// The app shows this text on first login (when needs_consent is true).
router.get('/', (req, res) => {
  res.json({ consent_version: CONSENT_VERSION, text: CONSENT_TEXT, agreed: req.user.has_consent });
});

const agreeSchema = z.strictObject({
  consent_version: z.string().min(1).max(20),
  agree: z.literal(true, { error: 'You must agree to continue.' }),
});

router.post('/', validateBody(agreeSchema), async (req, res) => {
  // The client must send the version it actually showed the user.
  if (req.body.consent_version !== CONSENT_VERSION) {
    throw new HttpError(409, 'The privacy notice was updated. Please read the latest version.', {
      consent_version: CONSENT_VERSION,
    });
  }

  await withTransaction(async (db) => {
    const { rowCount } = await db.query(
      `INSERT INTO consents (user_id, consent_version) VALUES ($1, $2)
       ON CONFLICT (user_id, consent_version) DO NOTHING`,
      [req.user.id, CONSENT_VERSION],
    );
    if (rowCount > 0) {
      await writeAudit(db, req, { action: 'consent_given', module: 'privacy', details: { consent_version: CONSENT_VERSION } });
    }
  });

  res.json({ agreed: true, consent_version: CONSENT_VERSION });
});

module.exports = router;
