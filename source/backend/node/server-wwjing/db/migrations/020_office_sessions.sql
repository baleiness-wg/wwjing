CREATE TABLE IF NOT EXISTS office_sessions (
  credential_hash CHAR(64) PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES wj_auth_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
