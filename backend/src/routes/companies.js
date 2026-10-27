// Admin-only company management. Each company has a geofence: a circle of
// geofence_radius_m meters around (latitude, longitude) where time-ins count
// as "on site".
const express = require('express');
const { z } = require('zod');
const { pool, withTransaction } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { validateBody, getId } = require('../middleware/validate');
const { HttpError } = require('../middleware/errors');
const { writeAudit, changedFields } = require('../services/audit');

const DEFAULT_GEOFENCE_RADIUS_M = 150; // same as the database default

const router = express.Router();
router.use(authenticate, requireRole('admin'), requireSetupComplete);

const companyFields = {
  name: z.string().trim().min(1).max(200),
  address: z.string().trim().max(500).nullable(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  geofence_radius_m: z.number().int().min(10).max(5000),
};
const FIELDS = Object.keys(companyFields);

const createCompanySchema = z.strictObject({
  ...companyFields,
  address: companyFields.address.optional(),
  geofence_radius_m: companyFields.geofence_radius_m.optional(),
});
const updateCompanySchema = z
  .strictObject(companyFields)
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'Nothing to update.');

const COMPANY_SELECT = `
  SELECT c.id, c.name, c.address, c.latitude, c.longitude, c.geofence_radius_m,
         c.created_at, c.updated_at,
         (SELECT count(*)::int FROM student_profiles sp WHERE sp.company_id = c.id) AS student_count
    FROM companies c`;

async function findCompany(db, id, { lock = false } = {}) {
  const { rows } = await db.query(`${COMPANY_SELECT} WHERE c.id = $1 ${lock ? 'FOR UPDATE' : ''}`, [id]);
  if (!rows[0]) throw new HttpError(404, 'Company not found.');
  return rows[0];
}

router.get('/', async (req, res) => {
  const { rows } = await pool.query(`${COMPANY_SELECT} ORDER BY c.name`);
  res.json({ companies: rows });
});

router.get('/:id', async (req, res) => {
  res.json({ company: await findCompany(pool, getId(req)) });
});

router.post('/', validateBody(createCompanySchema), async (req, res) => {
  const c = { address: null, geofence_radius_m: DEFAULT_GEOFENCE_RADIUS_M, ...req.body };

  const company = await withTransaction(async (db) => {
    const { rows: [created] } = await db.query(
      `INSERT INTO companies (name, address, latitude, longitude, geofence_radius_m)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [c.name, c.address, c.latitude, c.longitude, c.geofence_radius_m],
    );
    await writeAudit(db, req, { action: 'company_created', module: 'companies', details: { company_id: created.id, new: c } });
    return findCompany(db, created.id);
  });

  res.status(201).json({ company });
});

router.patch('/:id', validateBody(updateCompanySchema), async (req, res) => {
  const id = getId(req);

  const company = await withTransaction(async (db) => {
    const before = await findCompany(db, id, { lock: true });
    const c = { ...before, ...req.body };
    await db.query(
      `UPDATE companies SET name = $2, address = $3, latitude = $4, longitude = $5, geofence_radius_m = $6
        WHERE id = $1`,
      [id, c.name, c.address, c.latitude, c.longitude, c.geofence_radius_m],
    );
    await writeAudit(db, req, {
      action: 'company_updated',
      module: 'companies',
      details: { company_id: id, ...changedFields(before, c, FIELDS) },
    });
    return findCompany(db, id);
  });

  res.json({ company });
});

module.exports = router;
