-- The coordinator's note when approving or rejecting a flagged attendance record.
ALTER TABLE attendance_records ADD COLUMN review_note text;

-- When a correction is approved, this points to the NEW record it created.
ALTER TABLE correction_requests ADD COLUMN corrected_record_id integer REFERENCES attendance_records (id);
CREATE INDEX correction_requests_corrected_record_idx ON correction_requests (corrected_record_id);

-- At most ONE pending correction per attendance record...
CREATE UNIQUE INDEX correction_one_pending_per_record
  ON correction_requests (attendance_record_id)
  WHERE status = 'pending' AND attendance_record_id IS NOT NULL;
-- ...and per day, for corrections of a day with no record at all.
CREATE UNIQUE INDEX correction_one_pending_per_day
  ON correction_requests (student_id, work_date)
  WHERE status = 'pending' AND attendance_record_id IS NULL;

-- An approved request must point to the corrected record it created.
-- (Reviewer and review time are already required by migration 008.)
ALTER TABLE correction_requests ADD CONSTRAINT correction_approved_has_record
  CHECK (status <> 'approved' OR corrected_record_id IS NOT NULL);
