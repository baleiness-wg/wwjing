-- WhaleLand 中转内容表：每个用户最多保存一条内容（文字或文件）；用户表 wj_auth_user 由 server-auth 迁移创建，这里只引用。
CREATE TABLE IF NOT EXISTS wj_transfer_content (
  id VARCHAR(32) PRIMARY KEY,
  user_id BIGINT NOT NULL UNIQUE REFERENCES wj_auth_user(id) ON DELETE CASCADE,
  content_type VARCHAR(10) NOT NULL CHECK (content_type IN ('text', 'file')),
  payload BYTEA NOT NULL,
  file_name TEXT,
  mime_type TEXT,
  file_size BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT wj_transfer_content_file_metadata_check CHECK (
    (content_type = 'text' AND file_name IS NULL AND mime_type IS NULL AND file_size IS NULL)
    OR
    (content_type = 'file' AND file_name IS NOT NULL AND mime_type IS NOT NULL AND file_size IS NOT NULL)
  )
);
