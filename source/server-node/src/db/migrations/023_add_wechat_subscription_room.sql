ALTER TABLE office_wechat_subscriptions
  ADD COLUMN IF NOT EXISTS room_id TEXT;

CREATE INDEX IF NOT EXISTS office_wechat_subscriptions_room_idx
  ON office_wechat_subscriptions (room_id, status, template_id);
