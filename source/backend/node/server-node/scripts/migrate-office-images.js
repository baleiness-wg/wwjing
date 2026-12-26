const pool = require("../src/db");
const oss = require("../src/services/oss.service");

const EXTENSIONS = { "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

function parseDataUrl(value) {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(String(value || ""));
  if (!match) return null;
  return { mime: match[1].toLowerCase(), buffer: Buffer.from(match[2], "base64") };
}

async function migrateRoom(roomId, topics) {
  let changed = false;
  for (const topic of topics || []) {
    for (const image of topic.images || []) {
      if (!image?.data || image.key) continue;
      const parsed = parseDataUrl(image.data);
      if (!parsed) continue;
      const extension = EXTENSIONS[parsed.mime] || "jpg";
      const safeId = String(image.id || "").replace(/[^a-zA-Z0-9_-]/g, "") || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const key = `office/${roomId}/${safeId}.${extension}`;
      await oss.putObject(key, parsed.buffer, parsed.mime);
      image.key = key;
      image.mime = image.mime || parsed.mime;
      delete image.data;
      changed = true;
    }
  }
  if (changed) {
    await pool.query("UPDATE office_room_contents SET topics=$2::jsonb WHERE room_id=$1", [roomId, JSON.stringify(topics)]);
  }
  return changed;
}

async function main() {
  if (!oss.isConfigured()) {
    console.error("OSS 未配置，无法迁移图片。请先配置 OSS_* 环境变量。");
    process.exitCode = 1;
    return;
  }
  const { rows } = await pool.query("SELECT room_id, topics FROM office_room_contents ORDER BY room_id");
  let migrated = 0;
  for (const row of rows) {
    const changed = await migrateRoom(row.room_id, row.topics);
    if (changed) migrated += 1;
    console.log(`${changed ? "已迁移" : "跳过"}  房间 ${row.room_id}`);
  }
  console.log(`迁移完成，共更新 ${migrated} 个房间。`);
}

main()
  .catch((error) => { console.error("图片迁移失败", error); process.exitCode = 1; })
  .finally(() => pool.end());
