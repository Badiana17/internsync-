-- One profile per student user. The backend makes sure user_id belongs to a
-- 'student' and coordinator_id to a 'coordinator' (a CHECK can't look at
-- another table's role).
CREATE TABLE student_profiles (
  user_id        integer PRIMARY KEY REFERENCES users (id),
  student_no     text NOT NULL UNIQUE CHECK (length(trim(student_no)) > 0),
  program        text NOT NULL CHECK (length(trim(program)) > 0),
  required_hours integer NOT NULL CHECK (required_hours > 0), -- per student, never hardcoded
  company_id     integer REFERENCES companies (id),          -- NULL until the admin assigns one
  coordinator_id integer REFERENCES users (id),              -- NULL until the admin assigns one
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (coordinator_id IS NULL OR coordinator_id <> user_id)
);

CREATE INDEX student_profiles_company_id_idx     ON student_profiles (company_id);
CREATE INDEX student_profiles_coordinator_id_idx ON student_profiles (coordinator_id);

CREATE TRIGGER student_profiles_set_updated_at
  BEFORE UPDATE ON student_profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
