-- 021 迁移在部分环境中已经按 user_id 旧结构执行；这里把它升级为账号/游客共用 identity_id。
CREATE TABLE IF NOT EXISTS office_wechat_bindings (
  identity_id TEXT PRIMARY KEY,
  identity_type TEXT NOT NULL CHECK (identity_type IN ('user', 'guest')),
  openid TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS office_wechat_subscriptions (
  identity_id TEXT NOT NULL,
  identity_type TEXT NOT NULL CHECK (identity_type IN ('user', 'guest')),
  openid TEXT NOT NULL,
  template_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'accept',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (identity_id, template_id)
);

ALTER TABLE office_wechat_bindings ADD COLUMN IF NOT EXISTS identity_id TEXT;
ALTER TABLE office_wechat_bindings ADD COLUMN IF NOT EXISTS identity_type TEXT;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'office_wechat_bindings' AND column_name = 'user_id') THEN
    EXECUTE 'UPDATE office_wechat_bindings SET identity_id = ''user:'' || user_id, identity_type = ''user'' WHERE identity_id IS NULL AND user_id IS NOT NULL';
  END IF;
END $$;

ALTER TABLE office_wechat_bindings DROP COLUMN IF EXISTS user_id;
ALTER TABLE office_wechat_bindings ALTER COLUMN identity_id SET NOT NULL;
ALTER TABLE office_wechat_bindings ALTER COLUMN identity_type SET NOT NULL;
ALTER TABLE office_wechat_bindings DROP CONSTRAINT IF EXISTS office_wechat_bindings_pkey;
ALTER TABLE office_wechat_bindings ADD CONSTRAINT office_wechat_bindings_pkey PRIMARY KEY (identity_id);

ALTER TABLE office_wechat_subscriptions ADD COLUMN IF NOT EXISTS identity_id TEXT;
ALTER TABLE office_wechat_subscriptions ADD COLUMN IF NOT EXISTS identity_type TEXT;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'office_wechat_subscriptions' AND column_name = 'user_id') THEN
    EXECUTE 'UPDATE office_wechat_subscriptions SET identity_id = ''user:'' || user_id, identity_type = ''user'' WHERE identity_id IS NULL AND user_id IS NOT NULL';
  END IF;
END $$;

ALTER TABLE office_wechat_subscriptions DROP COLUMN IF EXISTS user_id;
ALTER TABLE office_wechat_subscriptions ALTER COLUMN identity_id SET NOT NULL;
ALTER TABLE office_wechat_subscriptions ALTER COLUMN identity_type SET NOT NULL;
ALTER TABLE office_wechat_subscriptions DROP CONSTRAINT IF EXISTS office_wechat_subscriptions_pkey;
ALTER TABLE office_wechat_subscriptions ADD CONSTRAINT office_wechat_subscriptions_pkey PRIMARY KEY (identity_id, template_id);

CREATE INDEX IF NOT EXISTS office_wechat_subscriptions_openid_idx
  ON office_wechat_subscriptions (openid, template_id, status);
