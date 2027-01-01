CREATE TABLE IF NOT EXISTS wj_wwjing_schema_migration (
  version VARCHAR(255) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
