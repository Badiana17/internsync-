-- audit_logs and backup_history are HISTORY: they must survive a restore.
--
-- A restore replaces all users with the users in the backup file. If these
-- tables kept a foreign key to users, any user who appears in an old audit
-- log (e.g. a student created after the backup) could never be removed, and
-- the restore would fail. And because audit_logs is append-only, we can't
-- set those user_id values to NULL either.
--
-- So these two tables keep the user id as a plain number (like a name
-- written in a logbook). The admin console shows "deleted user" when the
-- id no longer exists.
ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_user_id_fkey;
ALTER TABLE backup_history DROP CONSTRAINT backup_history_triggered_by_fkey;
