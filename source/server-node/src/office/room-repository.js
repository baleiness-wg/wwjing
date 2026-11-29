const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function createRoomRepository(pool) {
  async function transaction(operation) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await operation(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }

  async function insert(client, room) {
    await client.query("INSERT INTO office_rooms (id, name, password, owner_id, owner_name, version, revision, column_widths) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)", [room.id, room.name, room.password, room.ownerId, room.ownerName, room.version, room.revision, JSON.stringify(room.columnWidths)]);
    await client.query("INSERT INTO office_room_contents (room_id, topics) VALUES ($1,$2::jsonb)", [room.id, JSON.stringify(room.topics)]);
  }

  return {
    async load() {
      const { rows } = await pool.query('SELECT r.id, r.name, r.password, r.owner_id AS "ownerId", r.owner_name AS "ownerName", r.version, r.revision, r.column_widths AS "columnWidths", c.topics FROM office_rooms r LEFT JOIN office_room_contents c ON c.room_id = r.id');
      return rows.map((room) => ({ ...room, revision: Number(room.revision) }));
    },
    create(room) { return transaction((client) => insert(client, room)); },
    save(room) {
      return transaction(async (client) => {
        const result = await client.query("UPDATE office_rooms SET name=$2, password=$3, owner_id=$4, owner_name=$5, version=$6, revision=$7, column_widths=$8::jsonb WHERE id=$1", [room.id, room.name, room.password, room.ownerId, room.ownerName, room.version, room.revision, JSON.stringify(room.columnWidths)]);
        if (result.rowCount !== 1) throw new Error("房间不存在");
        const content = await client.query("UPDATE office_room_contents SET topics=$2::jsonb WHERE room_id=$1", [room.id, JSON.stringify(room.topics)]);
        if (content.rowCount !== 1) throw new Error("房间内容不存在");
      });
    },
    async remove(id) { await pool.query("DELETE FROM office_rooms WHERE id=$1", [id]); },
    async importLegacy(directory) {
      return transaction(async (client) => {
        await client.query("SELECT pg_advisory_xact_lock(1820261129)");
        const marker = "office_legacy_files_import_v1";
        if ((await client.query("SELECT 1 FROM schema_migrations WHERE filename=$1", [marker])).rowCount) return;
        let files;
        try { files = fs.readdirSync(directory).filter((name) => /^[a-f0-9]{64}\.json$/.test(name)); }
        catch (error) { if (error.code !== "ENOENT") throw error; files = []; }
        for (const filename of files) {
          const room = JSON.parse(fs.readFileSync(path.join(directory, filename), "utf8"));
          if (!room || typeof room.id !== "string" || !room.id || typeof room.name !== "string" || typeof room.password !== "string" || !Array.isArray(room.topics) || !Array.isArray(room.columnWidths) || `${crypto.createHash("sha256").update(room.id).digest("hex")}.json` !== filename) throw new Error(`无效的旧房间文件：${filename}`);
          const existing = await client.query("SELECT id FROM office_rooms WHERE id=$1", [room.id]);
          if (!existing.rowCount) await insert(client, room);
        }
        await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [marker]);
      });
    }
  };
}

module.exports = { createRoomRepository };
