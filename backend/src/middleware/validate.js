const { z } = require('zod');
const { HttpError } = require('./errors');
const { isValidDate } = require('../services/time');

// Reusable field rules
const dateString = z.string().refine(isValidDate, 'Use a real date in YYYY-MM-DD format.');
const timeString = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time HH:MM, e.g. 08:00.');

// Checks data against a zod schema. Returns the cleaned-up data (trimmed,
// typed), or throws a 400 listing which fields are wrong.
function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(400, 'Invalid request.', {
      fields: result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  return result.data;
}

// Middleware: validate req.body and replace it with the cleaned-up version.
function validateBody(schema) {
  return (req, res, next) => {
    req.body = parse(schema, req.body ?? {});
    next();
  };
}

// Reads :id from the URL. Anything that isn't a positive whole number is a 404.
function getId(req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    throw new HttpError(404, 'Not found.');
  }
  return id;
}

module.exports = { parse, validateBody, getId, dateString, timeString };
