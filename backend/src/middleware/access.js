// "Coordinators only see their assigned students" in one place, used by the
// students, review and reports routes. Admins may view all students.
const { pool } = require('../db');
const { HttpError } = require('./errors');
const { writeAudit } = require('../services/audit');

const STUDENT_SELECT = `
  SELECT u.id, u.full_name, u.username, u.is_active, sp.student_no, sp.program, sp.required_hours,
         sp.company_id, c.name AS company_name, sp.coordinator_id,
         (SELECT count(*)::int FROM correction_requests cr
           WHERE cr.student_id = u.id AND cr.status = 'pending') AS pending_corrections,
         (SELECT count(*)::int FROM attendance_records ar
           WHERE ar.student_id = u.id AND ar.status = 'pending' AND ar.time_out IS NOT NULL) AS flagged_records
    FROM student_profiles sp
    JOIN users u ON u.id = sp.user_id
    JOIN roles r ON r.id = u.role_id
    LEFT JOIN companies c ON c.id = sp.company_id
   WHERE r.name = 'student'`;

// Loads a student and checks the logged-in staff member may access them.
// Throws 404 if there is no such student, 403 if they belong to another coordinator.
// lock: true locks the student's profile row until the transaction ends.
async function loadStudentForStaff(db, req, studentId, { lock = false } = {}) {
  const { rows: [student] } = await db.query(
    `${STUDENT_SELECT} AND sp.user_id = $1 ${lock ? 'FOR UPDATE OF sp' : ''}`,
    [studentId],
  );
  if (!student) throw new HttpError(404, 'Student not found.');
  if (req.user.role === 'coordinator' && student.coordinator_id !== req.user.id) {
    // Written outside the caller's transaction, so it's kept even when that rolls back.
    await writeAudit(pool, req, {
      action: 'access_denied',
      module: 'students',
      details: { student_id: studentId, method: req.method, path: req.originalUrl },
    });
    throw new HttpError(403, 'This student is not assigned to you.', { code: 'NOT_ASSIGNED' });
  }
  return student;
}

// The students this staff member may see: their own (coordinator) or all (admin).
async function listStudentsForStaff(db, req) {
  const mine = req.user.role === 'coordinator';
  const { rows } = await db.query(
    `${STUDENT_SELECT} ${mine ? 'AND sp.coordinator_id = $1' : ''} ORDER BY u.full_name`,
    mine ? [req.user.id] : [],
  );
  return rows;
}

module.exports = { loadStudentForStaff, listStudentsForStaff };
