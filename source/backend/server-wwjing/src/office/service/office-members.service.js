const pool = require("../../../db");
const { logger } = require("@wwj/logger");
const connectedClients = new Set();

const log = logger.child({ module: "office-members" });

function identityOf(auth) {
  if (auth?.userId) return { type: "user", id: String(auth.userId), key: `user:${auth.userId}` };
  if (auth?.guestId) return { type: "guest", id: String(auth.guestId), key: `guest:${auth.guestId}` };
  return null;
}

async function joinRoom(roomId, auth) {
  const identity = identityOf(auth);
  if (!identity || !roomId) return false;
  try {
    await pool.query(`INSERT INTO wj_office_room_member(room_id, identity_type, identity_id)
      VALUES ($1, $2, $3) ON CONFLICT (room_id, identity_type, identity_id) DO NOTHING`, [roomId, identity.type, identity.id]);
    return true;
  } catch (error) {
    // 房间主链路仍可用；部署迁移完成后会自动补登记。
    log.warn({ err: error, roomId }, "Office 房间成员登记失败");
    return false;
  }
}

async function listRoomMemberKeys(roomId) {
  try {
    const result = await pool.query("SELECT identity_type, identity_id FROM wj_office_room_member WHERE room_id = $1", [roomId]);
    return new Set(result.rows.map((row) => `${row.identity_type}:${row.identity_id}`));
  } catch (error) {
    log.warn({ err: error, roomId }, "Office 房间成员查询失败");
    return null;
  }
}

async function migrateGuestToUser(guestId, userId) {
  if (!guestId || !userId) return;
  try {
    await pool.query(`INSERT INTO wj_office_room_member(room_id, identity_type, identity_id, joined_at, last_read_revision)
      SELECT room_id, 'user', $2, joined_at, last_read_revision
      FROM wj_office_room_member WHERE identity_type = 'guest' AND identity_id = $1
      ON CONFLICT (room_id, identity_type, identity_id) DO UPDATE SET
        joined_at = LEAST(wj_office_room_member.joined_at, EXCLUDED.joined_at),
        last_read_revision = GREATEST(wj_office_room_member.last_read_revision, EXCLUDED.last_read_revision)`, [guestId, String(userId)]);
    await pool.query("DELETE FROM wj_office_room_member WHERE identity_type = 'guest' AND identity_id = $1", [guestId]);
  } catch (error) {
    log.warn({ err: error, guestId, userId }, "Office 房间成员迁移失败");
  }
}

function registerClient(client) { connectedClients.add(client); }
function unregisterClient(client) { connectedClients.delete(client); }

async function notifyRoomMembers(room, message, sourceIdentityId = "") {
  const members = await listRoomMemberKeys(room.id);
  if (!members) return;
  for (const client of connectedClients) {
    if (client.readyState !== 1 || client.officeRoomId === room.id) continue;
    if (client.officeClientId === sourceIdentityId || members.has(client.officeUserId)) {
      client.send(JSON.stringify({ type: "room:activity", roomId: room.id, roomName: room.name, ...message }));
    }
  }
}

module.exports = { identityOf, joinRoom, listRoomMemberKeys, migrateGuestToUser, registerClient, unregisterClient, notifyRoomMembers };
