ALTER TABLE wj_auth_user
  ADD COLUMN IF NOT EXISTS profile_description TEXT NOT NULL DEFAULT '';
