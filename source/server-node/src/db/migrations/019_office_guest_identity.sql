CREATE TABLE IF NOT EXISTS office_guests (
  id UUID PRIMARY KEY,
  credential_hash CHAR(64) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS office_sessions (
  credential_hash CHAR(64) PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 本次升级按用户要求清除旧 Office 房间及其关联内容。
DELETE FROM office_rooms;
INSERT INTO schema_migrations (filename) VALUES ('office_legacy_files_import_v1') ON CONFLICT DO NOTHING;
