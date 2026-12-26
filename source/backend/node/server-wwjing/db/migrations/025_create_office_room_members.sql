CREATE TABLE IF NOT EXISTS office_room_members (
  room_id TEXT NOT NULL REFERENCES office_rooms(id) ON DELETE CASCADE,
  identity_type VARCHAR(20) NOT NULL,
  identity_id TEXT NOT NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_read_revision BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (room_id, identity_type, identity_id)
);
