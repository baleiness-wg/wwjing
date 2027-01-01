-- 从 server-node 旧书签表迁移全部书签数据到 wj_bookmark_* 新表。
--
-- 前置条件：
--   1. 已经执行 server-wwjing/db/migrations 下的建表迁移，wj_bookmark_* 新表存在且为空；
--   2. 当前数据库中存在 server-node 的旧表：
--        bookmark_folders、bookmark_items、bookmark_item_folders、bookmark_folder_shares；
--   3. 旧账号可通过「数字 user_id 直接对应 wj_auth_user.id」或
--      「旧 users.username = wj_auth_user.username」映射到新账号。
--      若存在无法映射的旧用户，脚本会报错并回滚，不会丢数据。
--
-- 说明：
--   - 整个过程在单个事务中完成，任何一步失败全部回滚；
--   - 新表结构完全由 db/migrations 创建，本脚本只搬迁数据，不修改新表结构；
--   - 旧 bookmark_items.cover_url 是历史列，若旧行 images 为空但 cover_url 有值，
--     会写入新表 images 数组，保持封面不变；
--   - 校验旧/新各表行数一致后删除四张旧书签表。
--   - 本文件不包含 BEGIN/COMMIT，由 db/migrate.js（@wwj/db.migrate）统一包裹事务；
--     手动执行请使用 psql --single-transaction -f，避免中途失败留下半成品数据。

DO $$
DECLARE
  missing TEXT[] := ARRAY[]::TEXT[];
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'bookmark_folders', 'bookmark_items', 'bookmark_item_folders', 'bookmark_folder_shares'
  ] LOOP
    IF to_regclass(tbl) IS NULL THEN
      missing := array_append(missing, tbl);
    END IF;
  END LOOP;
  IF array_length(missing, 1) > 0 THEN
    RAISE EXCEPTION '缺少 server-node 旧书签表：%', array_to_string(missing, ', ');
  END IF;

  missing := ARRAY[]::TEXT[];
  FOREACH tbl IN ARRAY ARRAY[
    'wj_bookmark_folder', 'wj_bookmark_item', 'wj_bookmark_item_folder', 'wj_bookmark_folder_share'
  ] LOOP
    IF to_regclass(tbl) IS NULL THEN
      missing := array_append(missing, tbl);
    END IF;
  END LOOP;
  IF array_length(missing, 1) > 0 THEN
    RAISE EXCEPTION '缺少新书签表：%，请先执行 db/migrations 下的建表迁移', array_to_string(missing, ', ');
  END IF;

  IF EXISTS (SELECT 1 FROM wj_bookmark_folder LIMIT 1)
     OR EXISTS (SELECT 1 FROM wj_bookmark_item LIMIT 1)
     OR EXISTS (SELECT 1 FROM wj_bookmark_item_folder LIMIT 1)
     OR EXISTS (SELECT 1 FROM wj_bookmark_folder_share LIMIT 1) THEN
    RAISE EXCEPTION '新书签表非空，已中止迁移，避免覆盖已有数据';
  END IF;
END $$;

-- 旧用户 ID -> 新 wj_auth_user.id 映射（仅本次会话有效）。
CREATE TEMP TABLE bookmark_user_map (
  old_id TEXT PRIMARY KEY,
  new_id BIGINT NOT NULL
) ON COMMIT DROP;

-- 情形一：旧 user_id 本身是数字，直接匹配新账号 ID。
INSERT INTO bookmark_user_map (old_id, new_id)
SELECT DISTINCT ids.old_id, u.id
FROM (
  SELECT user_id::TEXT AS old_id FROM bookmark_folders
  UNION
  SELECT user_id::TEXT FROM bookmark_items
  UNION
  SELECT owner_id::TEXT FROM bookmark_folder_shares
  UNION
  SELECT user_id::TEXT FROM bookmark_folder_shares
) ids
JOIN wj_auth_user u ON u.id::TEXT = ids.old_id
WHERE ids.old_id ~ '^[0-9]+$'
ON CONFLICT (old_id) DO NOTHING;

-- 情形二：旧 user_id 是 md5 字符串，经旧 users 表按用户名匹配新账号。
DO $$
BEGIN
  IF to_regclass('users') IS NOT NULL THEN
    EXECUTE $sql$
      INSERT INTO bookmark_user_map (old_id, new_id)
      SELECT DISTINCT ids.old_id, a.id
      FROM (
        SELECT user_id::TEXT AS old_id FROM bookmark_folders
        UNION
        SELECT user_id::TEXT FROM bookmark_items
        UNION
        SELECT owner_id::TEXT FROM bookmark_folder_shares
        UNION
        SELECT user_id::TEXT FROM bookmark_folder_shares
      ) ids
      JOIN users old_user ON old_user.id::TEXT = ids.old_id
      JOIN wj_auth_user a ON a.username = old_user.username
      ON CONFLICT (old_id) DO NOTHING
    $sql$;
  END IF;
END $$;

-- 确认所有旧用户都能映射，否则中止并提示，避免丢失任何收藏。
DO $$
DECLARE
  missing_count BIGINT;
  sample TEXT;
BEGIN
  WITH old_ids AS (
    SELECT DISTINCT user_id::TEXT AS old_id FROM bookmark_folders
    UNION
    SELECT DISTINCT user_id::TEXT FROM bookmark_items
    UNION
    SELECT DISTINCT owner_id::TEXT FROM bookmark_folder_shares
    UNION
    SELECT DISTINCT user_id::TEXT FROM bookmark_folder_shares
  )
  SELECT count(*), string_agg(old_id, ', ' ORDER BY old_id)
    INTO missing_count, sample
  FROM old_ids
  WHERE NOT EXISTS (
    SELECT 1 FROM bookmark_user_map m WHERE m.old_id = old_ids.old_id
  );

  IF missing_count > 0 THEN
    RAISE EXCEPTION '有 % 个旧用户 ID 无法映射到 wj_auth_user（示例：%）。请确认旧 users 表存在且用户名与新账号一致，或先补齐新账号后再执行',
      missing_count, left(COALESCE(sample, ''), 300);
  END IF;
END $$;

-- 目录有自引用外键，延迟到提交前校验，避免父目录尚未插入时报错。
SET CONSTRAINTS ALL DEFERRED;

INSERT INTO wj_bookmark_folder (id, user_id, parent_id, name, position, pinned, created_at, updated_at)
SELECT f.id, m.new_id, f.parent_id, f.name, f.position,
       COALESCE(f.pinned, FALSE), f.created_at, f.updated_at
FROM bookmark_folders f
JOIN bookmark_user_map m ON m.old_id = f.user_id::TEXT;

INSERT INTO wj_bookmark_item (
  id, user_id, folder_id, item_type, title, description, images,
  source_url, normalized_url, source_host, metadata, created_at, updated_at
)
SELECT i.id, m.new_id, i.folder_id, i.item_type, i.title, i.description,
       CASE
         WHEN COALESCE(jsonb_array_length(i.images), 0) = 0
              AND NULLIF(btrim(i.cover_url), '') IS NOT NULL
           THEN jsonb_build_array(i.cover_url)
         ELSE COALESCE(i.images, '[]'::jsonb)
       END,
       i.source_url, i.normalized_url, i.source_host,
       COALESCE(i.metadata, '{}'::jsonb), i.created_at, i.updated_at
FROM bookmark_items i
JOIN bookmark_user_map m ON m.old_id = i.user_id::TEXT;

INSERT INTO wj_bookmark_item_folder (item_id, folder_id, pinned)
SELECT item_id, folder_id, COALESCE(pinned, FALSE)
FROM bookmark_item_folders;

INSERT INTO wj_bookmark_folder_share (folder_id, owner_id, user_id, created_at)
SELECT s.folder_id, owner_map.new_id, user_map.new_id, s.created_at
FROM bookmark_folder_shares s
JOIN bookmark_user_map owner_map ON owner_map.old_id = s.owner_id::TEXT
JOIN bookmark_user_map user_map ON user_map.old_id = s.user_id::TEXT;

-- 校验四张表迁移前后行数一致。
DO $$
DECLARE
  old_count BIGINT;
  new_count BIGINT;
BEGIN
  SELECT count(*) INTO old_count FROM bookmark_folders;
  SELECT count(*) INTO new_count FROM wj_bookmark_folder;
  IF old_count <> new_count THEN
    RAISE EXCEPTION 'wj_bookmark_folder 行数不一致：旧表 %，新表 %', old_count, new_count;
  END IF;

  SELECT count(*) INTO old_count FROM bookmark_items;
  SELECT count(*) INTO new_count FROM wj_bookmark_item;
  IF old_count <> new_count THEN
    RAISE EXCEPTION 'wj_bookmark_item 行数不一致：旧表 %，新表 %', old_count, new_count;
  END IF;

  SELECT count(*) INTO old_count FROM bookmark_item_folders;
  SELECT count(*) INTO new_count FROM wj_bookmark_item_folder;
  IF old_count <> new_count THEN
    RAISE EXCEPTION 'wj_bookmark_item_folder 行数不一致：旧表 %，新表 %', old_count, new_count;
  END IF;

  SELECT count(*) INTO old_count FROM bookmark_folder_shares;
  SELECT count(*) INTO new_count FROM wj_bookmark_folder_share;
  IF old_count <> new_count THEN
    RAISE EXCEPTION 'wj_bookmark_folder_share 行数不一致：旧表 %，新表 %', old_count, new_count;
  END IF;
END $$;

-- 迁移完成并校验通过后移除旧表，使库内书签表与 db/migrations 保持一致。
DROP TABLE bookmark_folder_shares;
DROP TABLE bookmark_item_folders;
DROP TABLE bookmark_items;
DROP TABLE bookmark_folders;
