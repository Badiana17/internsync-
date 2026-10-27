-- token_version is copied into every login token. Increasing it (on logout,
-- password change, deactivation) makes all older tokens for that user invalid,
-- because the server compares the two on every request.
ALTER TABLE users ADD COLUMN token_version integer NOT NULL DEFAULT 0;

-- Users can log in with username OR email. Usernames may not contain "@",
-- so a username can never be confused with someone else's email.
ALTER TABLE users ADD CONSTRAINT users_username_no_at CHECK (position('@' IN username) = 0);
