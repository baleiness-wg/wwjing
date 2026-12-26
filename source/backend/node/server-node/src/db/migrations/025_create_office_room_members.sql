CREATE TABLE IF NOT EXISTS office_room_members (
  room_id TEXT NOT NULL REFERENCES office_rooms(id) ON DELETE CASCADE,
  identity_type TEXT NOT NULL CHECK (identity_type IN ('guest', 'user')),
  identity_id TEXT NOT NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_read_revision INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (room_id, identity_type, identity_id)
);

CREATE INDEX IF NOT EXISTS office_room_members_identity_idx
  ON office_room_members(identity_type, identity_id);
