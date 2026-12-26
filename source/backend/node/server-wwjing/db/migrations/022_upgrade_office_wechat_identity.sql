ALTER TABLE office_wechat_subscriptions
  ADD COLUMN IF NOT EXISTS room_id TEXT;
