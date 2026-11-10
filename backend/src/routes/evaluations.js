// OJT Evaluation Form for one student (mounted at /students/:id/evaluation).
// - The student's coordinator fills it in (save as draft, then submit).
// - Admins can view it and download the PDF (read-only).
// - Students can't see it at all: the paper form goes in a sealed envelope.
const express = require('express');
const { z } = require('zod');
const { pool, withTransaction } = require('../db');
const { authenticate, requireRole, requireSetupComplete } = require('../middleware/auth');
const { loadStudentForStaff } = require('../middleware/access');
const { validateBody, getId, dateString } = require('../middleware/validate');
const { HttpError } = require('../middleware/errors');
const { writeAudit, changedFields } = require('../services/audit');
const { FORM, ITEM_COUNT, summarize } = require('../services/evaluation');
const { renderEvaluationPdf } = require('../services/evaluationPdf');
const { manilaDate } = require('../services/time');

const router = express.Router({ mergeParams: true }); // gives us :id from the mount path
router.use(authenticate, requireRole('coordinator', 'admin'), requireSetupComplete);

const DEFAULT_POSITION = 'OJT Coordinator';
const TEXT_FIELDS = ['period_from', 'period_to', 'cooperating_office', 'rater_position', 'comments'];

// The saved evaluation, or a new one pre-filled from the student's records:
// company, first and last attendance day, and the assigned coordinator.
async function loadEvaluation(db, student) {
  const { rows: [saved] } = await db.query(
    `SELECT e.*, u.full_name AS evaluator_name
       FROM evaluations e JOIN users u ON u.id = e.evaluator_id
      WHERE e.student_id = $1`,
    [student.id],
  );
  if (saved) return { ...saved, exists: true };

  const { rows: [range] } = await db.query(
    `SELECT min(work_date) AS first_day, max(work_date) AS last_day FROM attendance_records
      WHERE student_id = $1 AND status IN ('approved', 'pending', 'incomplete')`,
    [student.id],
  );
  const { rows: [coordinator] } = await db.query('SELECT full_name FROM users WHERE id = $1', [student.coordinator_id]);
  return {
    exists: false,
    status: 'draft',
    ratings: Array(ITEM_COUNT).fill(null),
    period_from: range.first_day,
    period_to: range.last_day,
    cooperating_office: student.company_name,
    rater_position: DEFAULT_POSITION,
    comments: null,
    submitted_at: null,
    evaluator_name: coordinator?.full_name ?? null,
  };
}

// API shape: the evaluation plus its scores.
function formatEvaluation(e) {
  return {
    exists: e.exists,
    status: e.status,
    ratings: e.ratings,
    period_from: e.period_from,
    period_to: e.period_to,
    cooperating_office: e.cooperating_office,
    rater_position: e.rater_position,
    comments: e.comments,
    submitted_at: e.submitted_at,
    updated_at: e.updated_at ?? null,
    evaluator_name: e.evaluator_name,
    summary: summarize(e.ratings),
  };
}

const studentInfo = (s) => ({ id: s.id, full_name: s.full_name, student_no: s.student_no, program: s.program, company_name: s.company_name });

router.get('/', async (req, res) => {
  const student = await loadStudentForStaff(pool, req, getId(req));
  res.json({ student: studentInfo(student), form: FORM, evaluation: formatEvaluation(await loadEvaluation(pool, student)) });
});

const optionalText = (max) => z.string().trim().max(max).nullable().optional().transform((v) => v || null);

const evaluationSchema = z
  .strictObject({
    ratings: z.array(z.number().int().min(1).max(5).nullable()).length(ITEM_COUNT, `Give all ${ITEM_COUNT} ratings (null = not rated yet).`),
    period_from: dateString.nullable().optional(),
    period_to: dateString.nullable().optional(),
    cooperating_office: optionalText(200),
    rater_position: optionalText(100),
    comments: optionalText(500),
    submit: z.boolean().default(false), // true = final ("Submit"), false = save as draft
  })
  .refine((d) => !d.period_from || !d.period_to || d.period_to >= d.period_from, {
    message: 'The "To" date must be on or after the "From" date.',
    path: ['period_to'],
  });

// What a submitted form must have, as per-field messages (empty = OK).
function missingForSubmit(body) {
  const fields = [];
  const unrated = body.ratings.filter((r) => r == null).length;
  if (unrated) fields.push({ field: 'ratings', message: `Rate all items first (${unrated} not rated yet).` });
  if (!body.period_from) fields.push({ field: 'period_from', message: 'Give the "From" date.' });
  if (!body.period_to) fields.push({ field: 'period_to', message: 'Give the "To" date.' });
  if (!body.cooperating_office) fields.push({ field: 'cooperating_office', message: 'Give the cooperating office.' });
  if (!body.rater_position) fields.push({ field: 'rater_position', message: 'Give your position.' });
  return fields;
}

// PUT /students/:id/evaluation: save (draft) or submit. Only the student's coordinator.
// A submitted evaluation stays submitted: changing it later needs a complete form again.
router.put('/', requireRole('coordinator'), validateBody(evaluationSchema), async (req, res) => {
  const body = req.body;

  const saved = await withTransaction(async (db) => {
    const student = await loadStudentForStaff(db, req, getId(req), { lock: true });
    const { rows: [before] } = await db.query('SELECT * FROM evaluations WHERE student_id = $1 FOR UPDATE', [student.id]);
    const submit = body.submit || before?.status === 'submitted';
    if (submit) {
      const fields = missingForSubmit(body);
      if (fields.length) throw new HttpError(400, 'The form is not complete yet.', { fields });
    }

    const values = [
      body.ratings, body.period_from ?? null, body.period_to ?? null,
      body.cooperating_office, body.rater_position, body.comments,
      submit ? 'submitted' : 'draft', req.user.id, student.id,
    ];
    let row;
    if (before) {
      ({ rows: [row] } = await db.query(
        `UPDATE evaluations
            SET ratings = $1, period_from = $2, period_to = $3, cooperating_office = $4, rater_position = $5,
                comments = $6, status = $7, evaluator_id = $8,
                submitted_at = CASE WHEN $7 = 'submitted' THEN now() ELSE NULL END
          WHERE student_id = $9 RETURNING *`,
        values,
      ));
    } else {
      ({ rows: [row] } = await db.query(
        `INSERT INTO evaluations (ratings, period_from, period_to, cooperating_office, rater_position,
                                  comments, status, evaluator_id, student_id, submitted_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $7 = 'submitted' THEN now() END) RETURNING *`,
        values,
      ));
    }

    const summary = summarize(row.ratings);
    let action = submit ? 'evaluation_submitted' : 'evaluation_saved';
    if (before?.status === 'submitted') action = 'evaluation_updated';
    const changes = before ? changedFields(before, row, TEXT_FIELDS) : { old: {}, new: {} };
    if (before && JSON.stringify(before.ratings) !== JSON.stringify(row.ratings)) {
      changes.old.ratings = before.ratings;
      changes.new.ratings = row.ratings;
    }
    await writeAudit(db, req, {
      action,
      module: 'evaluations',
      details: {
        student_id: student.id,
        evaluation_id: row.id,
        status: row.status,
        total: summary.total,
        grade_equivalent: summary.grade_equivalent,
        ...(before && { old: changes.old, new: changes.new }),
      },
    });
    return { ...row, exists: true, evaluator_name: req.user.full_name };
  });

  res.json({ evaluation: formatEvaluation(saved) });
});

// 'YYYY-MM-DD' -> '11/10/2026'
const slashDate = (ymd) => `${ymd.slice(5, 7)}/${ymd.slice(8, 10)}/${ymd.slice(0, 4)}`;

// GET /students/:id/evaluation/pdf: the filled-in form (a draft has "DRAFT" across it).
router.get('/pdf', async (req, res) => {
  const student = await loadStudentForStaff(pool, req, getId(req));
  const evaluation = await loadEvaluation(pool, student);
  const pdf = await renderEvaluationPdf({
    student,
    evaluation,
    summary: summarize(evaluation.ratings),
    raterName: evaluation.evaluator_name,
    signedDate: evaluation.submitted_at ? slashDate(manilaDate(evaluation.submitted_at)) : '',
  });
  const name = `OJT-Evaluation_${student.student_no.replace(/[^\w.-]+/g, '_')}.pdf`;
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${name}"` });
  res.send(pdf);
});

module.exports = router;
