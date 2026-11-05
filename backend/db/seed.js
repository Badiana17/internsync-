// npm run seed — fills an EMPTY database with demo data:
// 1 admin, 2 coordinators, 6 students, 2 companies, schedules, ~3 weeks of
// attendance (incl. a late day, an outside-geofence day, a missing time-out
// and a pending correction), and Philippine holidays.
//
// Safety:
// - Refuses to run unless NODE_ENV=development (pass --force to override).
// - Refuses to run if there are already users (it never deletes anything).
const { Client } = require('pg');
const { required } = require('../src/config');
const { hashPassword } = require('../src/services/passwords');
const { renderedMinutes } = require('../src/services/hours');
const { CONSENT_VERSION } = require('../src/services/consent');
const { manilaDate, addDays, dayKey, manilaDateTime } = require('../src/services/time');

const DEMO_PASSWORDS = {
  admin: 'Admin@12345',
  coordinator: 'Coordinator@123',
  student: 'Student@123',
};

const COMPANIES = [
  { key: 'cebu', name: 'Bayanihan Software Solutions Inc.', address: 'Cebu IT Park, Apas, Cebu City',
    latitude: 10.3304, longitude: 123.9057, geofence_radius_m: 150 },
  { key: 'pasig', name: 'Lakbay Digital Services Corp.', address: 'Ortigas Center, Pasig City, Metro Manila',
    latitude: 14.5869, longitude: 121.0614, geofence_radius_m: 200 },
];

const ADMIN = { full_name: 'Grace Villareal', username: 'admin', email: 'admin@internsync.test' };
const COORDINATORS = [
  { key: 'reyes', full_name: 'Liza Reyes', username: 'coord.reyes', email: 'liza.reyes@internsync.test' },
  { key: 'bautista', full_name: 'Ramon Bautista', username: 'coord.bautista', email: 'ramon.bautista@internsync.test' },
];

const WEEKDAYS = { mon: true, tue: true, wed: true, thu: true, fri: true, sat: false, sun: false };
const STUDENTS = [
  { full_name: 'Juan Dela Cruz', username: 'juan.delacruz', student_no: '2022-10001', coordinator: 'reyes', company: 'cebu',
    required_hours: 486, days: WEEKDAYS, shift: ['08:00', '17:00'] },
  { full_name: 'Ana Mae Villanueva', username: 'ana.villanueva', student_no: '2022-10002', coordinator: 'reyes', company: 'cebu',
    required_hours: 486, days: WEEKDAYS, shift: ['08:00', '17:00'] },
  { full_name: 'Mark Anthony Garcia', username: 'mark.garcia', student_no: '2022-10003', coordinator: 'reyes', company: 'cebu',
    required_hours: 486, days: WEEKDAYS, shift: ['07:00', '16:00'] },
  { full_name: 'Kristine Joy Mendoza', username: 'kristine.mendoza', student_no: '2022-10004', coordinator: 'bautista', company: 'pasig',
    required_hours: 486, days: WEEKDAYS, shift: ['08:00', '17:00'] },
  { full_name: 'Paolo Ramos', username: 'paolo.ramos', student_no: '2022-10005', coordinator: 'bautista', company: 'pasig',
    required_hours: 600, days: WEEKDAYS, shift: ['09:00', '18:00'], program: 'BS Computer Science' },
  { full_name: 'Jasmine Torres', username: 'jasmine.torres', student_no: '2022-10006', coordinator: 'bautista', company: 'pasig',
    required_hours: 486, days: { ...WEEKDAYS, sat: true }, shift: ['08:00', '14:00'] }, // Mon-Sat half days
];

// ---------- Helpers (all "dates" are Asia/Manila calendar days) ----------

// A Manila wall-clock time on a date, plus/minus some minutes, as a real Date.
const manilaTime = (date, hhmm, plusMinutes = 0) =>
  new Date(manilaDateTime(date, hhmm).getTime() + plusMinutes * 60_000);

// Small repeatable "random" number 0..max-1, so every seed gives the same data.
const wobble = (a, b, max) => (a * 31 + b * 17) % max;

// Fixed-date Philippine holidays (regular + special non-working).
function philippineHolidays(year) {
  return [
    [`${year}-11-01`, "All Saints' Day"],
    [`${year}-11-30`, 'Bonifacio Day'],
    [`${year}-12-08`, 'Feast of the Immaculate Conception'],
    [`${year}-12-24`, 'Christmas Eve'],
    [`${year}-12-25`, 'Christmas Day'],
    [`${year}-12-30`, 'Rizal Day'],
    [`${year}-12-31`, 'Last Day of the Year'],
    [`${year + 1}-01-01`, "New Year's Day"],
  ];
}

// ---------- Main ----------

async function seed() {
  if (process.env.NODE_ENV !== 'development' && !process.argv.includes('--force')) {
    console.error(
      'Refusing to seed: NODE_ENV is not "development".\n' +
      'The seed is for the development database only. Set NODE_ENV=development in backend/.env,\n' +
      'or run "npm run seed -- --force" if you are SURE this is not production.',
    );
    process.exit(1);
  }

  const client = new Client({
    connectionString: required('DATABASE_URL_UNPOOLED'),
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 15_000,
  });
  await client.connect();

  try {
    const { rows: [{ n }] } = await client.query('SELECT count(*)::int AS n FROM users');
    if (n > 0) {
      console.error(`Refusing to seed: the database already has ${n} user(s). The seed only runs on an empty database.`);
      process.exitCode = 1;
      return;
    }

    const hashes = {
      admin: await hashPassword(DEMO_PASSWORDS.admin),
      coordinator: await hashPassword(DEMO_PASSWORDS.coordinator),
      student: await hashPassword(DEMO_PASSWORDS.student),
    };
    const today = manilaDate();
    const historyStart = addDays(today, -21); // about 3 weeks back
    // The OJT (first schedule) starts the same day as the history, so a fresh
    // seed isn't "behind schedule" for days nobody was meant to attend.
    const scheduleStart = historyStart;

    await client.query('BEGIN'); // all or nothing

    // Demo accounts are ready to use: password already "changed", consent given.
    // (To demo the first-login flow, create a new account from the admin console.)
    async function insertUser(role, u) {
      const { rows: [row] } = await client.query(
        `INSERT INTO users (role_id, full_name, email, username, password_hash, must_change_password)
         VALUES ((SELECT id FROM roles WHERE name = $1), $2, $3, $4, $5, false) RETURNING id`,
        [role, u.full_name, u.email, u.username, hashes[role]],
      );
      await client.query('INSERT INTO consents (user_id, consent_version) VALUES ($1, $2)', [row.id, CONSENT_VERSION]);
      return row.id;
    }

    await insertUser('admin', ADMIN);
    const coordinatorIds = {};
    for (const c of COORDINATORS) coordinatorIds[c.key] = await insertUser('coordinator', c);

    const companies = {};
    for (const c of COMPANIES) {
      const { rows: [row] } = await client.query(
        `INSERT INTO companies (name, address, latitude, longitude, geofence_radius_m)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [c.name, c.address, c.latitude, c.longitude, c.geofence_radius_m],
      );
      companies[c.key] = { ...c, id: row.id };
    }

    const holidays = philippineHolidays(Number(today.slice(0, 4)));
    for (const [date, name] of holidays) {
      await client.query('INSERT INTO holidays (date, name) VALUES ($1, $2)', [date, name]);
    }
    const holidayDates = new Set(holidays.map(([date]) => date));

    let attendanceCount = 0;
    const specials = [];

    for (const [si, s] of STUDENTS.entries()) {
      const email = `${s.username.replace('.', '_')}@student.internsync.test`;
      const studentId = await insertUser('student', { ...s, email });
      const company = companies[s.company];
      const coordinatorId = coordinatorIds[s.coordinator];
      await client.query(
        `INSERT INTO student_profiles (user_id, student_no, program, required_hours, company_id, coordinator_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [studentId, s.student_no, s.program ?? 'BS Information Technology', s.required_hours, company.id, coordinatorId],
      );
      const [shiftStart, shiftEnd] = s.shift;
      await client.query(
        `INSERT INTO schedules (student_id, mon, tue, wed, thu, fri, sat, sun, shift_start, shift_end, effective_from, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [studentId, s.days.mon, s.days.tue, s.days.wed, s.days.thu, s.days.fri, s.days.sat, s.days.sun,
          shiftStart, shiftEnd, scheduleStart, coordinatorId],
      );

      // Scheduled, non-holiday days from 3 weeks ago up to yesterday.
      const workdays = [];
      for (let d = historyStart; d < today; d = addDays(d, 1)) {
        if (s.days[dayKey(d)] && !holidayDates.has(d)) workdays.push(d);
      }

      for (const [di, date] of workdays.entries()) {
        // Normal day: arrive 0-12 min early, leave 0-9 min late, GPS near the office.
        let timeIn = manilaTime(date, shiftStart, -wobble(si, di, 13));
        let timeOut = manilaTime(date, shiftEnd, wobble(di, si, 10));
        let status = 'approved';
        let flags = [];
        let [lat, lng] = [company.latitude + 0.0001 * wobble(si, di, 3), company.longitude];
        let special = null;

        if (si === 0 && di === 3) {
          // Juan: late arrival (labelled only; still counts)
          timeIn = manilaTime(date, shiftStart, 37);
          flags = ['late'];
          special = 'late arrival (+37 min)';
        } else if (si === 1 && di === workdays.length - 5) {
          // Ana: timed in ~650 m away from the company -> flagged, waits for review
          [lat, lng] = [company.latitude + 0.006, company.longitude];
          flags = ['outside_geofence'];
          status = 'pending';
          special = 'outside geofence (pending review)';
        } else if (si === 3 && di === workdays.length - 2) {
          // Kristine: forgot to time out -> incomplete (never guess the time-out)
          timeOut = null;
          status = 'incomplete';
          special = 'missing time-out (incomplete) + pending correction';
        }

        const { rows: [record] } = await client.query(
          `INSERT INTO attendance_records
             (student_id, work_date, time_in, time_out, in_lat, in_lng, out_lat, out_lng, status, flags, rendered_minutes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
          [studentId, date, timeIn, timeOut, lat, lng,
            timeOut ? lat : null, timeOut ? lng : null, status, flags,
            timeOut ? renderedMinutes(timeIn, timeOut) : null],
        );
        attendanceCount++;

        if (status === 'incomplete') {
          await client.query(
            `INSERT INTO correction_requests (attendance_record_id, student_id, work_date, requested_time_out, reason)
             VALUES ($1, $2, $3, $4, $5)`,
            [record.id, studentId, date, manilaTime(date, shiftEnd, 5),
              'Nakalimutan ko pong mag-time out, na-lowbat po ang phone ko. (Forgot to time out, phone battery died.)'],
          );
        }
        if (special) specials.push(`${s.full_name} on ${date}: ${special}`);
      }
    }

    await client.query(
      `INSERT INTO audit_logs (action, module, details) VALUES ('database_seeded', 'system', $1)`,
      [{ users: 1 + COORDINATORS.length + STUDENTS.length, attendance_records: attendanceCount }],
    );

    await client.query('COMMIT');

    console.log(`Seeded: 1 admin, ${COORDINATORS.length} coordinators, ${STUDENTS.length} students, ` +
      `${COMPANIES.length} companies, ${STUDENTS.length} schedules, ${attendanceCount} attendance records ` +
      `(${historyStart} to ${addDays(today, -1)}), 1 pending correction, ${holidays.length} holidays.\n`);
    console.log('Special records:');
    for (const line of specials) console.log(`  - ${line}`);

    console.log('\nDemo login credentials (development only):');
    console.table([
      { role: 'admin', username: ADMIN.username, password: DEMO_PASSWORDS.admin, app: 'Admin console' },
      ...COORDINATORS.map((c) => ({ role: 'coordinator', username: c.username, password: DEMO_PASSWORDS.coordinator, app: 'Mobile' })),
      ...STUDENTS.map((s) => ({ role: 'student', username: s.username, password: DEMO_PASSWORDS.student, app: 'Mobile' })),
    ]);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
