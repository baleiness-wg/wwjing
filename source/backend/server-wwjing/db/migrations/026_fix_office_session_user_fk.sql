ALTER TABLE wj_office_session
  DROP CONSTRAINT IF EXISTS wj_office_session_user_id_fkey;

DELETE FROM wj_office_session;

ALTER TABLE wj_office_session
  ALTER COLUMN user_id TYPE BIGINT
  USING user_id::BIGINT;

ALTER TABLE wj_office_session
  ADD CONSTRAINT wj_office_session_user_id_fkey
  FOREIGN KEY (user_id)
  REFERENCES wj_auth_user(id)
  ON DELETE CASCADE;
