// Unit tests for the OJT Evaluation Form: scoring, grade equivalent and the PDF.
// (No database needed.)
const test = require('node:test');
const assert = require('node:assert');
const { AREAS, ITEM_COUNT, gradeEquivalent, summarize } = require('../src/services/evaluation');
const { renderEvaluationPdf, abbreviate } = require('../src/services/evaluationPdf');

test('the form has the 4 areas and 20 items of the paper form (30 + 25 + 25 + 20 points)', () => {
  assert.strictEqual(ITEM_COUNT, 20);
  assert.deepStrictEqual(AREAS.map((a) => a.items.length * 5), [30, 25, 25, 20]);
});

test('grade equivalent follows the table on the form, at every boundary', () => {
  const cases = [
    [100, '1.0'], [97, '1.0'], [96, '1.25'], [94, '1.25'], [93, '1.5'], [91, '1.5'],
    [90, '1.75'], [88, '1.75'], [87, '2.0'], [85, '2.0'], [84, '2.25'], [82, '2.25'],
    [81, '2.5'], [79, '2.5'], [78, '2.75'], [76, '2.75'], [75, '3.0'], [73, '3.0'],
    [72, '5.0'], [20, '5.0'],
  ];
  for (const [total, grade] of cases) assert.strictEqual(gradeEquivalent(total), grade, `total ${total}`);
});

test('summary: area scores and total; the grade only when all 20 items are rated', () => {
  const all5 = Array(20).fill(5);
  const full = summarize(all5);
  assert.deepStrictEqual(full.areas.map((a) => [a.score, a.max]), [[30, 30], [25, 25], [25, 25], [20, 20]]);
  assert.strictEqual(full.total, 100);
  assert.strictEqual(full.grade_equivalent, '1.0');

  // Area 1 all 4s, the rest 5s: 24 + 25 + 25 + 20 = 94 -> 1.25
  const mixed = summarize([...Array(6).fill(4), ...Array(14).fill(5)]);
  assert.strictEqual(mixed.areas[0].score, 24);
  assert.strictEqual(mixed.total, 94);
  assert.strictEqual(mixed.grade_equivalent, '1.25');

  // Half-done draft: partial totals, no grade yet.
  const draft = summarize([5, 4, null, ...Array(17).fill(null)]);
  assert.strictEqual(draft.rated, 2);
  assert.strictEqual(draft.total, 9);
  assert.strictEqual(draft.complete, false);
  assert.strictEqual(draft.grade_equivalent, null);
});

test('PDF: one A4 page; long program names are shortened for the Course blank', async () => {
  assert.strictEqual(abbreviate('BS Information Technology'), 'BSIT');
  assert.strictEqual(abbreviate('Bachelor of Science in Computer Science'), 'BSCS');

  const ratings = Array(20).fill(4);
  const pdf = await renderEvaluationPdf({
    student: { full_name: 'Juan Dela Cruz', program: 'BS Information Technology' },
    evaluation: { ratings, period_from: '2026-10-06', period_to: '2026-11-10', cooperating_office: 'Test Co', rater_position: 'OJT Coordinator', comments: 'Good.', status: 'submitted' },
    summary: summarize(ratings),
    raterName: 'Liza Reyes',
    signedDate: '11/10/2026',
  });
  assert.strictEqual(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.strictEqual((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 1);
});
