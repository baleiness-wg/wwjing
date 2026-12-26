CREATE TABLE IF NOT EXISTS office_wechat_bindings (
  identity_id TEXT PRIMARY KEY,
  identity_type VARCHAR(20) NOT NULL,
  openid TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS office_wechat_subscriptions (
  identity_id TEXT NOT NULL,
  identity_type VARCHAR(20) NOT NULL,
  openid TEXT NOT NULL,
  template_id TEXT NOT NULL,
  status TEXT NOT NULL,
  room_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (identity_id, template_id)
);
