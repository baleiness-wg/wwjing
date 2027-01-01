-- 从 server-node 旧 office 表迁移「admin、a」两个用户的房间数据到 wj_office_* 新表。
--
-- 迁移范围：
--   * 只迁移 target_usernames 中列出的用户名（默认 admin、a）作为 owner 的房间；
--   * 一并迁移这些房间的内容（office_room_contents）、成员（office_room_members）、
--     成员引用到的游客（office_guests），以及目标用户的 office 登录会话（office_sessions）；
--   * 成员中的用户身份：能与 wj_auth_user 同名匹配的旧用户改写为新的 user:<新 id>，
--     其余保留原 identity_id；
--   * 其他用户的房间与数据保留在旧表中，旧表不删除；新 office 表必须为空；迁移后校验行数一致。
--
-- 前置条件：
--   1. 已执行 db/migrations 下的建表迁移，wj_office_* 与 wj_auth_user 存在；
--   2. 目标用户已在新 wj_auth_user 中创建（按用户名与旧 users 匹配）；
--   3. 旧表 office_rooms 存在；其余旧表（contents / members / guests / sessions）缺失时跳过对应部分。
--   office_rooms 不存在时（全新部署）自动跳过并输出 NOTICE。
--
-- 本文件不包含 BEGIN/COMMIT，由 db/migrate.js（@wwj/db.migrate）统一包裹事务；
-- 手动执行请使用 psql --single-transaction -f，避免中途失败留下半成品数据。

DO $$
DECLARE
  target_usernames TEXT[] := ARRAY['admin', 'a'];
  missing_users TEXT;
  old_count BIGINT;
  new_count BIGINT;
  skipped_members BIGINT;
BEGIN
  IF to_regclass('office_rooms') IS NULL THEN
    RAISE NOTICE '未发现 server-node 旧 office 房间表，跳过 office 数据迁移';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM wj_office_room LIMIT 1)
     OR EXISTS (SELECT 1 FROM wj_office_room_content LIMIT 1)
     OR EXISTS (SELECT 1 FROM wj_office_guest LIMIT 1)
     OR EXISTS (SELECT 1 FROM wj_office_session LIMIT 1)
     OR EXISTS (SELECT 1 FROM wj_office_room_member LIMIT 1) THEN
    RAISE EXCEPTION '新 office 表非空，已中止迁移，避免覆盖已有数据';
  END IF;

  -- 目标用户名必须已在新 wj_auth_user 中创建
  SELECT string_agg(t.username, ', ') INTO missing_users
  FROM unnest(target_usernames) AS t(username)
  WHERE NOT EXISTS (SELECT 1 FROM wj_auth_user a WHERE a.username = t.username);
  IF missing_users IS NOT NULL THEN
    RAISE EXCEPTION '以下目标用户在 wj_auth_user 中不存在，请先创建：%', missing_users;
  END IF;

  -- 旧账号 -> 新账号映射（按用户名）
  CREATE TEMP TABLE office_target_users (
    username TEXT PRIMARY KEY,
    old_id TEXT NOT NULL,
    new_id BIGINT NOT NULL
  ) ON COMMIT DROP;

  CREATE TEMP TABLE office_all_user_map (
    old_id TEXT PRIMARY KEY,
    new_id BIGINT NOT NULL
  ) ON COMMIT DROP;

  IF to_regclass('users') IS NOT NULL THEN
    INSERT INTO office_all_user_map (old_id, new_id)
    SELECT u.id::TEXT, a.id
    FROM users u
    JOIN wj_auth_user a ON a.username = u.username;

    INSERT INTO office_target_users (username, old_id, new_id)
    SELECT a.username, u.id::TEXT, a.id
    FROM unnest(target_usernames) AS t(username)
    JOIN wj_auth_user a ON a.username = t.username
    JOIN users u ON u.username = t.username;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM office_target_users) THEN
    RAISE NOTICE '目标用户（%）在旧 users 表中没有账号，跳过 office 数据迁移', array_to_string(target_usernames, ', ');
    RETURN;
  END IF;

  -- 房间（旧 owner_id 可能是 user:<旧 id> 或裸 <旧 id>，两种都兼容；owner_id 重写为新的 user:<新 id>）
  INSERT INTO wj_office_room (id, name, password, owner_id, owner_name, version, revision, column_widths)
  SELECT r.id, r.name, r.password, 'user:' || m.new_id, r.owner_name, r.version, r.revision, r.column_widths
  FROM office_rooms r
  JOIN office_target_users m
       ON r.owner_id = m.old_id OR r.owner_id = 'user:' || m.old_id;

  -- 房间内容
  IF to_regclass('office_room_contents') IS NOT NULL THEN
    INSERT INTO wj_office_room_content (room_id, topics)
    SELECT c.room_id, c.topics
    FROM office_room_contents c
    JOIN wj_office_room w ON w.id = c.room_id;
  END IF;

  -- 房间成员
  IF to_regclass('office_room_members') IS NOT NULL THEN
    INSERT INTO wj_office_room_member (room_id, identity_type, identity_id, joined_at, last_read_revision)
    SELECT m.room_id, m.identity_type,
           CASE
             WHEN m.identity_type = 'user'
               THEN COALESCE('user:' || um.new_id, m.identity_id)
             ELSE m.identity_id
           END,
           m.joined_at, m.last_read_revision
    FROM office_room_members m
    JOIN wj_office_room w ON w.id = m.room_id
    LEFT JOIN office_all_user_map um ON um.old_id = regexp_replace(m.identity_id, '^user:', '')
    ON CONFLICT (room_id, identity_type, identity_id) DO NOTHING;

    SELECT count(*) INTO skipped_members
    FROM wj_office_room_member m
    WHERE m.identity_type = 'user'
      AND NOT EXISTS (SELECT 1 FROM wj_auth_user a WHERE 'user:' || a.id = m.identity_id);
    IF skipped_members > 0 THEN
      RAISE NOTICE '有 % 条房间成员的用户身份无法匹配到 wj_auth_user，已保留旧 identity_id', skipped_members;
    END IF;
  END IF;

  -- 被已迁移成员引用的游客身份
  IF to_regclass('office_guests') IS NOT NULL AND to_regclass('office_room_members') IS NOT NULL THEN
    INSERT INTO wj_office_guest (id, credential_hash, created_at)
    SELECT g.id, g.credential_hash, g.created_at
    FROM office_guests g
    WHERE g.id::TEXT IN (
      SELECT identity_id FROM wj_office_room_member WHERE identity_type = 'guest'
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  -- 目标用户的 office 登录会话
  IF to_regclass('office_sessions') IS NOT NULL THEN
    INSERT INTO wj_office_session (credential_hash, user_id, created_at)
    SELECT s.credential_hash, m.new_id, s.created_at
    FROM office_sessions s
    JOIN office_target_users m ON m.old_id = s.user_id::TEXT
    ON CONFLICT (credential_hash) DO NOTHING;
  END IF;

  -- 校验行数一致
  SELECT count(*) INTO old_count
  FROM office_rooms r
  WHERE EXISTS (
    SELECT 1 FROM office_target_users m
    WHERE r.owner_id = m.old_id OR r.owner_id = 'user:' || m.old_id
  );
  SELECT count(*) INTO new_count FROM wj_office_room;
  IF old_count <> new_count THEN
    RAISE EXCEPTION 'wj_office_room 行数不一致：旧表目标用户 %，新表 %', old_count, new_count;
  END IF;

  IF to_regclass('office_room_contents') IS NOT NULL THEN
    SELECT count(*) INTO old_count
    FROM office_room_contents c
    WHERE c.room_id IN (SELECT id FROM wj_office_room);
    SELECT count(*) INTO new_count FROM wj_office_room_content;
    IF old_count <> new_count THEN
      RAISE EXCEPTION 'wj_office_room_content 行数不一致：旧表 %，新表 %', old_count, new_count;
    END IF;
  END IF;

  IF to_regclass('office_room_members') IS NOT NULL THEN
    SELECT count(*) INTO old_count
    FROM office_room_members m
    WHERE m.room_id IN (SELECT id FROM wj_office_room);
    SELECT count(*) INTO new_count FROM wj_office_room_member;
    IF old_count <> new_count THEN
      RAISE EXCEPTION 'wj_office_room_member 行数不一致：旧表 %，新表 %', old_count, new_count;
    END IF;
  END IF;

  IF to_regclass('office_sessions') IS NOT NULL THEN
    SELECT count(*) INTO old_count
    FROM office_sessions s
    WHERE EXISTS (SELECT 1 FROM office_target_users m WHERE m.old_id = s.user_id::TEXT);
    SELECT count(*) INTO new_count FROM wj_office_session;
    IF old_count <> new_count THEN
      RAISE EXCEPTION 'wj_office_session 行数不一致：旧表 %，新表 %', old_count, new_count;
    END IF;
  END IF;

  RAISE NOTICE 'office 迁移完成：目标用户 %，房间 %、内容 %、成员 %',
    array_to_string(target_usernames, ', '),
    (SELECT count(*) FROM wj_office_room),
    (SELECT count(*) FROM wj_office_room_content),
    (SELECT count(*) FROM wj_office_room_member);
END $$;
