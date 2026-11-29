CREATE TABLE IF NOT EXISTS office_rooms (
  id TEXT PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  password TEXT NOT NULL,
  owner_id TEXT,
  owner_name TEXT,
  version INTEGER NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  column_widths JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS office_room_contents (
  room_id TEXT PRIMARY KEY REFERENCES office_rooms(id) ON DELETE CASCADE,
  topics JSONB NOT NULL
);
