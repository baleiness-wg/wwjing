ALTER TABLE office_sessions
  DROP CONSTRAINT IF EXISTS office_sessions_user_id_fkey;

DELETE FROM office_sessions;

ALTER TABLE office_sessions
  ALTER COLUMN user_id TYPE BIGINT
  USING NULLIF(TRIM(user_id), '')::BIGINT;

ALTER TABLE office_sessions
  ADD CONSTRAINT office_sessions_user_id_fkey
  FOREIGN KEY (user_id)
  REFERENCES wj_auth_users(id)
  ON DELETE CASCADE;