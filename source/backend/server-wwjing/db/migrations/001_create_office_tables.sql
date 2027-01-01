-- Office 房间协作相关表；用户表 wj_auth_user 由 server-auth 迁移创建，这里只引用。
CREATE TABLE IF NOT EXISTS wj_office_room (
  id TEXT PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  password TEXT NOT NULL,
  owner_id TEXT,
  owner_name VARCHAR(80),
  version INTEGER NOT NULL DEFAULT 7,
  revision BIGINT NOT NULL DEFAULT 0,
  column_widths JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wj_office_room_content (
  room_id TEXT PRIMARY KEY REFERENCES wj_office_room(id) ON DELETE CASCADE,
  topics JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wj_office_guest (
  id UUID PRIMARY KEY,
  credential_hash CHAR(64) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wj_office_session (
  credential_hash CHAR(64) PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES wj_auth_user(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wj_office_room_member (
  room_id TEXT NOT NULL REFERENCES wj_office_room(id) ON DELETE CASCADE,
  identity_type VARCHAR(20) NOT NULL CHECK (identity_type IN ('guest', 'user')),
  identity_id TEXT NOT NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_read_revision BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (room_id, identity_type, identity_id)
);

CREATE INDEX IF NOT EXISTS wj_office_room_member_identity_idx
  ON wj_office_room_member(identity_type, identity_id);
