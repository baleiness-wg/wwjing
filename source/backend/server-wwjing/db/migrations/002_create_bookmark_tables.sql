-- WhaleLand 书签相关表；用户表 wj_auth_user 由 server-auth 迁移创建，这里只引用。
CREATE TABLE IF NOT EXISTS wj_bookmark_folder (
  id VARCHAR(32) PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES wj_auth_user(id) ON DELETE CASCADE,
  parent_id VARCHAR(32),
  name VARCHAR(120) NOT NULL CHECK (char_length(btrim(name)) > 0),
  position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT wj_bookmark_folder_id_user_unique UNIQUE (id, user_id),
  CONSTRAINT wj_bookmark_folder_parent_not_self CHECK (parent_id IS NULL OR parent_id <> id),
  CONSTRAINT wj_bookmark_folder_parent_owner_fk
    FOREIGN KEY (parent_id, user_id)
    REFERENCES wj_bookmark_folder(id, user_id)
    ON DELETE RESTRICT
    DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE IF NOT EXISTS wj_bookmark_item (
  id VARCHAR(32) PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES wj_auth_user(id) ON DELETE CASCADE,
  folder_id VARCHAR(32),
  item_type VARCHAR(20) NOT NULL DEFAULT 'link' CHECK (item_type IN ('link', 'inspiration', 'note')),
  title TEXT,
  description TEXT,
  images JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(images) = 'array'),
  source_url TEXT,
  normalized_url TEXT,
  source_host TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT wj_bookmark_item_folder_fk
    FOREIGN KEY (folder_id)
    REFERENCES wj_bookmark_folder(id)
    ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS wj_bookmark_item_folder (
  item_id VARCHAR(32) NOT NULL REFERENCES wj_bookmark_item(id) ON DELETE CASCADE,
  folder_id VARCHAR(32) NOT NULL REFERENCES wj_bookmark_folder(id) ON DELETE CASCADE,
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (item_id, folder_id)
);

CREATE TABLE IF NOT EXISTS wj_bookmark_folder_share (
  folder_id VARCHAR(32) NOT NULL REFERENCES wj_bookmark_folder(id) ON DELETE CASCADE,
  owner_id BIGINT NOT NULL REFERENCES wj_auth_user(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES wj_auth_user(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (folder_id, user_id),
  CONSTRAINT wj_bookmark_folder_share_not_owner CHECK (owner_id <> user_id)
);

CREATE INDEX IF NOT EXISTS wj_bookmark_folder_tree_idx
  ON wj_bookmark_folder(user_id, parent_id, position, name, id);
CREATE INDEX IF NOT EXISTS wj_bookmark_item_page_idx
  ON wj_bookmark_item(user_id, updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS wj_bookmark_item_folder_page_idx
  ON wj_bookmark_item(user_id, folder_id, updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS wj_bookmark_item_normalized_url_idx
  ON wj_bookmark_item(user_id, normalized_url);
CREATE INDEX IF NOT EXISTS wj_bookmark_item_folder_folder_idx
  ON wj_bookmark_item_folder(folder_id, item_id);
CREATE INDEX IF NOT EXISTS wj_bookmark_folder_share_user_idx
  ON wj_bookmark_folder_share(user_id, folder_id);
