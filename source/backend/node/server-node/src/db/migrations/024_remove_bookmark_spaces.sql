-- bookmark ID 已全局唯一，删除空间维度不会合并或删除任何数据。
DROP INDEX IF EXISTS bookmark_folders_space_tree_idx;
DROP INDEX IF EXISTS bookmark_items_space_page_idx;
DROP INDEX IF EXISTS bookmark_items_space_folder_idx;
DROP INDEX IF EXISTS bookmark_items_space_normalized_url_idx;
DROP INDEX IF EXISTS bookmark_folder_shares_user_idx;

ALTER TABLE bookmark_folders DROP CONSTRAINT IF EXISTS bookmark_folders_space_check;
ALTER TABLE bookmark_items DROP CONSTRAINT IF EXISTS bookmark_items_space_check;
ALTER TABLE bookmark_folder_shares DROP CONSTRAINT IF EXISTS bookmark_folder_shares_space_check;

ALTER TABLE bookmark_folders DROP COLUMN IF EXISTS space;
ALTER TABLE bookmark_items DROP COLUMN IF EXISTS space;
ALTER TABLE bookmark_folder_shares DROP COLUMN IF EXISTS space;

CREATE INDEX IF NOT EXISTS bookmark_folder_shares_user_idx
  ON bookmark_folder_shares(user_id, folder_id);
