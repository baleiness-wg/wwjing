-- 从 server-node 旧书签表迁移「admin、a」两个用户的书签数据到 wj_bookmark_* 新表。
--
-- 迁移范围：
--   * 只迁移 target_usernames 中列出的用户名（默认 admin、a）的文件夹、书签与分享；
--   * 目标用户之间的分享一并迁移；涉及非目标用户的分享跳过；
--   * 其他用户的数据保留在旧表中，旧表与旧数据一律不删除；
--   * 新书签表必须为空，迁移后校验行数一致。
--
-- 前置条件：
--   1. 已执行 db/migrations 下的建表迁移，wj_bookmark_* 与 wj_auth_user 存在；
--   2. 旧库仍保留 server-node 的 users、bookmark_* 四张旧表；
--   3. 目标用户已在新 wj_auth_user 中创建（按用户名与旧 users 匹配）。
--   旧书签相关表全部不存在时（全新部署）自动跳过并输出 NOTICE。
--
-- 本文件不包含 BEGIN/COMMIT，由 db/migrate.js（@wwj/db.migrate）统一包裹事务；
-- 手动执行请使用 psql --single-transaction -f，避免中途失败留下半成品数据。

DO $$
DECLARE
  target_usernames TEXT[] := ARRAY['admin', 'a'];
  legacy_tables TEXT[] := ARRAY[
    'users', 'bookmark_folders', 'bookmark_items', 'bookmark_item_folders', 'bookmark_folder_shares'
  ];
  tbl TEXT;
  missing TEXT[] := ARRAY[]::TEXT[];
  missing_users TEXT;
  skipped_shares BIGINT;
  old_count BIGINT;
  new_count BIGINT;
BEGIN
  FOREACH tbl IN ARRAY legacy_tables LOOP
    IF to_regclass(tbl) IS NULL THEN
      missing := array_append(missing, tbl);
    END IF;
  END LOOP;

  IF array_length(missing, 1) = array_length(legacy_tables, 1) THEN
    RAISE NOTICE '未发现 server-node 旧书签相关表，跳过书签数据迁移';
    RETURN;
  END IF;

  IF array_length(missing, 1) > 0 THEN
    RAISE EXCEPTION '缺少 server-node 旧书签相关表：%，请确认旧表完整后再执行', array_to_string(missing, ', ');
  END IF;

  IF EXISTS (SELECT 1 FROM wj_bookmark_folder LIMIT 1)
     OR EXISTS (SELECT 1 FROM wj_bookmark_item LIMIT 1)
     OR EXISTS (SELECT 1 FROM wj_bookmark_item_folder LIMIT 1)
     OR EXISTS (SELECT 1 FROM wj_bookmark_folder_share LIMIT 1) THEN
    RAISE EXCEPTION '新书签表非空，已中止迁移，避免覆盖已有数据';
  END IF;

  -- 目标用户名必须已在新 wj_auth_user 中创建
  SELECT string_agg(t.username, ', ') INTO missing_users
  FROM unnest(target_usernames) AS t(username)
  WHERE NOT EXISTS (SELECT 1 FROM wj_auth_user a WHERE a.username = t.username);
  IF missing_users IS NOT NULL THEN
    RAISE EXCEPTION '以下目标用户在 wj_auth_user 中不存在，请先创建：%', missing_users;
  END IF;

  -- 旧账号 -> 新账号映射（仅目标用户名；旧 users 中没有同名账号时该用户名不迁移）
  CREATE TEMP TABLE bookmark_target_users (
    username TEXT PRIMARY KEY,
    old_id TEXT NOT NULL,
    new_id BIGINT NOT NULL
  ) ON COMMIT DROP;

  INSERT INTO bookmark_target_users (username, old_id, new_id)
  SELECT a.username, u.id::TEXT, a.id
  FROM unnest(target_usernames) AS t(username)
  JOIN wj_auth_user a ON a.username = t.username
  JOIN users u ON u.username = t.username;

  IF NOT EXISTS (SELECT 1 FROM bookmark_target_users) THEN
    RAISE NOTICE '目标用户（%）在旧 users 表中没有账号，跳过书签数据迁移', array_to_string(target_usernames, ', ');
    RETURN;
  END IF;

  -- 目录存在自引用外键，延迟到提交前校验
  SET CONSTRAINTS ALL DEFERRED;

  INSERT INTO wj_bookmark_folder (id, user_id, parent_id, name, position, pinned, created_at, updated_at)
  SELECT f.id, m.new_id, f.parent_id, f.name, f.position,
         COALESCE(f.pinned, FALSE), f.created_at, f.updated_at
  FROM bookmark_folders f
  JOIN bookmark_target_users m ON m.old_id = f.user_id::TEXT;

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
  JOIN bookmark_target_users m ON m.old_id = i.user_id::TEXT;

  -- 只保留同时指向已迁移书签与已迁移目录的关联
  INSERT INTO wj_bookmark_item_folder (item_id, folder_id, pinned)
  SELECT il.item_id, il.folder_id, COALESCE(il.pinned, FALSE)
  FROM bookmark_item_folders il
  WHERE EXISTS (SELECT 1 FROM wj_bookmark_item i WHERE i.id = il.item_id)
    AND EXISTS (SELECT 1 FROM wj_bookmark_folder f WHERE f.id = il.folder_id);

  -- 只迁移目标用户之间的分享；涉及非目标用户的分享跳过
  SELECT count(*) INTO skipped_shares
  FROM bookmark_folder_shares s
  WHERE NOT EXISTS (SELECT 1 FROM bookmark_target_users o WHERE o.old_id = s.owner_id::TEXT)
     OR NOT EXISTS (SELECT 1 FROM bookmark_target_users u WHERE u.old_id = s.user_id::TEXT);

  INSERT INTO wj_bookmark_folder_share (folder_id, owner_id, user_id, created_at)
  SELECT s.folder_id, o.new_id, u.new_id, s.created_at
  FROM bookmark_folder_shares s
  JOIN bookmark_target_users o ON o.old_id = s.owner_id::TEXT
  JOIN bookmark_target_users u ON u.old_id = s.user_id::TEXT
  WHERE EXISTS (SELECT 1 FROM wj_bookmark_folder f WHERE f.id = s.folder_id);

  IF skipped_shares > 0 THEN
    RAISE NOTICE '已跳过 % 条涉及非目标用户的目录分享（源自 %）', skipped_shares, array_to_string(target_usernames, ', ');
  END IF;

  -- 校验迁移前后行数一致
  SELECT count(*) INTO old_count
  FROM bookmark_folders f
  WHERE EXISTS (SELECT 1 FROM bookmark_target_users m WHERE m.old_id = f.user_id::TEXT);
  SELECT count(*) INTO new_count FROM wj_bookmark_folder;
  IF old_count <> new_count THEN
    RAISE EXCEPTION 'wj_bookmark_folder 行数不一致：旧表目标用户 %，新表 %', old_count, new_count;
  END IF;

  SELECT count(*) INTO old_count
  FROM bookmark_items i
  WHERE EXISTS (SELECT 1 FROM bookmark_target_users m WHERE m.old_id = i.user_id::TEXT);
  SELECT count(*) INTO new_count FROM wj_bookmark_item;
  IF old_count <> new_count THEN
    RAISE EXCEPTION 'wj_bookmark_item 行数不一致：旧表目标用户 %，新表 %', old_count, new_count;
  END IF;

  SELECT count(*) INTO old_count
  FROM bookmark_item_folders il
  WHERE EXISTS (SELECT 1 FROM bookmark_target_users m WHERE m.old_id = (SELECT f.user_id::TEXT FROM bookmark_folders f WHERE f.id = il.folder_id))
    AND EXISTS (SELECT 1 FROM bookmark_target_users m WHERE m.old_id = (SELECT i.user_id::TEXT FROM bookmark_items i WHERE i.id = il.item_id));
  SELECT count(*) INTO new_count FROM wj_bookmark_item_folder;
  IF old_count <> new_count THEN
    RAISE EXCEPTION 'wj_bookmark_item_folder 行数不一致：旧表目标用户 %，新表 %', old_count, new_count;
  END IF;

  SELECT count(*) INTO old_count
  FROM bookmark_folder_shares s
  WHERE EXISTS (SELECT 1 FROM bookmark_target_users o WHERE o.old_id = s.owner_id::TEXT)
    AND EXISTS (SELECT 1 FROM bookmark_target_users u WHERE u.old_id = s.user_id::TEXT)
    AND EXISTS (SELECT 1 FROM bookmark_folders f WHERE f.id = s.folder_id);
  SELECT count(*) INTO new_count FROM wj_bookmark_folder_share;
  IF old_count <> new_count THEN
    RAISE EXCEPTION 'wj_bookmark_folder_share 行数不一致：旧表目标用户 %，新表 %', old_count, new_count;
  END IF;

  RAISE NOTICE '书签迁移完成：目标用户 %，文件夹 %、书签 %', array_to_string(target_usernames, ', '),
    (SELECT count(*) FROM wj_bookmark_folder), (SELECT count(*) FROM wj_bookmark_item);
END $$;
