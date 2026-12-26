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

CREATE INDEX IF NOT EXISTS office_wechat_subscriptions_openid_idx
  ON office_wechat_subscriptions (openid, template_id, status);
