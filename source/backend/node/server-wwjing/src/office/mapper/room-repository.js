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
    await client.query("INSERT INTO wj_office_room (id, name, password, owner_id, owner_name, version, revision, column_widths) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)", [room.id, room.name, room.password, room.ownerId, room.ownerName, room.version, room.revision, JSON.stringify(room.columnWidths)]);
    await client.query("INSERT INTO wj_office_room_content (room_id, topics) VALUES ($1,$2::jsonb)", [room.id, JSON.stringify(room.topics)]);
  }

  return {
    async load() {
      const { rows } = await pool.query('SELECT r.id, r.name, r.password, r.owner_id AS "ownerId", r.owner_name AS "ownerName", r.version, r.revision, r.column_widths AS "columnWidths", c.topics FROM wj_office_room r LEFT JOIN wj_office_room_content c ON c.room_id = r.id');
      return rows.map((room) => ({ ...room, revision: Number(room.revision) }));
    },
    create(room) { return transaction((client) => insert(client, room)); },
    save(room) {
      return transaction(async (client) => {
        const result = await client.query("UPDATE wj_office_room SET name=$2, password=$3, owner_id=$4, owner_name=$5, version=$6, revision=$7, column_widths=$8::jsonb WHERE id=$1", [room.id, room.name, room.password, room.ownerId, room.ownerName, room.version, room.revision, JSON.stringify(room.columnWidths)]);
        if (result.rowCount !== 1) throw new Error("房间不存在");
        const content = await client.query("UPDATE wj_office_room_content SET topics=$2::jsonb WHERE room_id=$1", [room.id, JSON.stringify(room.topics)]);
        if (content.rowCount !== 1) throw new Error("房间内容不存在");
      });
    },
    migrateIdentity(guestId, user, tokenHash, changedRooms) {
      return transaction(async (client) => {
        const revoked = await client.query("DELETE FROM wj_office_guest WHERE id=$1", [guestId]);
        if (revoked.rowCount !== 1) throw Object.assign(new Error("游客身份已失效"), { status: 401 });
        await client.query("INSERT INTO wj_office_session (credential_hash,user_id) VALUES ($1,$2)", [tokenHash, user.id]);
        for (const room of changedRooms) {
          const result = await client.query("UPDATE wj_office_room SET owner_id=$2, owner_name=$3, revision=$4 WHERE id=$1", [room.id, room.ownerId, room.ownerName, room.revision]);
          if (result.rowCount !== 1) throw new Error("房间不存在");
          const content = await client.query("UPDATE wj_office_room_content SET topics=$2::jsonb WHERE room_id=$1", [room.id, JSON.stringify(room.topics)]);
          if (content.rowCount !== 1) throw new Error("房间内容不存在");
        }
      });
    },
    async remove(id) { await pool.query("DELETE FROM wj_office_room WHERE id=$1", [id]); }
  };
}

module.exports = { createRoomRepository };
