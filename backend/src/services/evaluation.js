// The school's On-the-Job Training Evaluation Form (EARIST College of
// Computing Studies): 4 areas, 20 job factors, each rated 1-5.
// Pure functions, so the scoring is easy to unit test.

const AREAS = [
  {
    title: 'Competence and Dependability',
    items: [
      'Quality of work (performs an assigned job efficiently as possible)',
      'Quality of work (can cope with the demand of additional unexpected work load in a limited time)',
      'Application of acquired knowledge & skill',
      'Use of tools and equipment',
      'Care of materials and supplies',
      'Knowledge of the vocabulary related to the job',
    ],
  },
  {
    title: 'Accuracy & Work Habits',
    items: ['Reliability', 'Initiative', 'Self-dependence', 'Attendance and punctuality', 'Ability to follow direction'],
  },
  {
    title: 'Interest / Cooperation',
    items: [
      'Ability to work together with other people',
      "Ability to control one's emotions (self-control)",
      'Demonstrate self-confidence appropriate for the job',
      'Willingness to follow directions or instructions',
      'Ability to adjust to new problems and changing situations',
    ],
  },
  {
    title: 'Personality / Interpersonal Relationship',
    items: [
      'Ability to handle issues and constructive criticism',
      'Personality and character',
      'Human and public relations',
      'Grooming / Dress Code',
    ],
  },
];

const ITEM_COUNT = AREAS.reduce((n, a) => n + a.items.length, 0); // 20
const MAX_RATING = 5;

const SCALE = { 5: 'Excellent', 4: 'Very Good', 3: 'Good', 2: 'Poor', 1: 'Needs Improvement' };

// The form's "Grade Equivalent" table: lowest total for each grade, highest first.
const GRADE_TABLE = [
  [97, '1.0'], [94, '1.25'], [91, '1.5'], [88, '1.75'], [85, '2.0'],
  [82, '2.25'], [79, '2.5'], [76, '2.75'], [73, '3.0'],
];
const FAILING_GRADE = '5.0'; // 72 and below

// Total score (out of 100) -> grade, e.g. 86 -> '2.0'
function gradeEquivalent(total) {
  return GRADE_TABLE.find(([min]) => total >= min)?.[1] ?? FAILING_GRADE;
}

// ratings: 20 numbers (1-5) or null for "not rated yet", in the form's order.
// Area scores and the total only count rated items; the grade needs all 20.
function summarize(ratings) {
  let start = 0;
  const areas = AREAS.map((area) => {
    const own = ratings.slice(start, start + area.items.length);
    start += area.items.length;
    return {
      title: area.title,
      max: area.items.length * MAX_RATING,
      score: own.reduce((sum, r) => sum + (r ?? 0), 0),
      rated: own.filter((r) => r != null).length,
    };
  });
  const rated = ratings.filter((r) => r != null).length;
  const total = areas.reduce((sum, a) => sum + a.score, 0);
  const complete = rated === ITEM_COUNT;
  return { areas, total, rated, complete, grade_equivalent: complete ? gradeEquivalent(total) : null };
}

// The form's items, scale and grade table, so the app shows the same form.
const FORM = {
  areas: AREAS,
  scale: SCALE,
  grade_table: [...GRADE_TABLE.map(([min, grade]) => ({ min, grade })), { min: 0, grade: FAILING_GRADE }],
};

module.exports = { AREAS, ITEM_COUNT, SCALE, GRADE_TABLE, FORM, gradeEquivalent, summarize };
