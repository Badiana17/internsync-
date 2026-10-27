// Holidays: everyone can read them (the apps show them), only admins change them.
const express = require('express');
const { z } = require('zod');
const { pool, withTransaction } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { parse, validateBody, getId, dateString } = require('../middleware/validate');
const { HttpError } = require('../middleware/errors');
const { writeAudit, changedFields } = require('../services/audit');

// ---------- GET /holidays (any logged-in user) ----------

const publicRouter = express.Router();
publicRouter.use(authenticate, requireSetupComplete);

publicRouter.get('/', async (req, res) => {
  const { year } = parse(z.object({ year: z.string().regex(/^\d{4}$/).optional() }), req.query);
  const { rows } = await pool.query(
    `SELECT id, date, name FROM holidays
      WHERE $1::int IS NULL OR extract(year FROM date) = $1
      ORDER BY date`,
    [year ?? null],
  );
  res.json({ holidays: rows });
});

// ---------- /admin/holidays (admin only) ----------

const adminRouter = express.Router();
adminRouter.use(authenticate, requireRole('admin'), requireSetupComplete);

const holidayFields = {
  date: dateString,
  name: z.string().trim().min(1).max(150),
};
const createSchema = z.strictObject(holidayFields);
const updateSchema = z
  .strictObject(holidayFields)
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'Nothing to update.');

async function findHoliday(db, id) {
  const { rows } = await db.query('SELECT id, date, name FROM holidays WHERE id = $1 FOR UPDATE', [id]);
  if (!rows[0]) throw new HttpError(404, 'Holiday not found.');
  return rows[0];
}

adminRouter.post('/', validateBody(createSchema), async (req, res) => {
  const holiday = await withTransaction(async (db) => {
    const { rows: [created] } = await db.query(
      'INSERT INTO holidays (date, name) VALUES ($1, $2) RETURNING id, date, name',
      [req.body.date, req.body.name],
    );
    await writeAudit(db, req, { action: 'holiday_created', module: 'holidays', details: { holiday_id: created.id, new: req.body } });
    return created;
  });
  res.status(201).json({ holiday });
});

adminRouter.patch('/:id', validateBody(updateSchema), async (req, res) => {
  const id = getId(req);
  const holiday = await withTransaction(async (db) => {
    const before = await findHoliday(db, id);
    const h = { ...before, ...req.body };
    const { rows: [updated] } = await db.query(
      'UPDATE holidays SET date = $2, name = $3 WHERE id = $1 RETURNING id, date, name',
      [id, h.date, h.name],
    );
    await writeAudit(db, req, {
      action: 'holiday_updated',
      module: 'holidays',
      details: { holiday_id: id, ...changedFields(before, h, ['date', 'name']) },
    });
    return updated;
  });
  res.json({ holiday });
});

// Removing a holiday doesn't change past attendance flags; those were set at time-in.
adminRouter.delete('/:id', async (req, res) => {
  const id = getId(req);
  await withTransaction(async (db) => {
    const before = await findHoliday(db, id);
    await db.query('DELETE FROM holidays WHERE id = $1', [id]);
    await writeAudit(db, req, { action: 'holiday_deleted', module: 'holidays', details: { holiday_id: id, old: before } });
  });
  res.json({ message: 'Holiday removed.' });
});

module.exports = { publicRouter, adminRouter };
