// 单元格编辑锁的归属规则。
// 归属以身份 ID 为准，显示名只用于界面展示：
//   room.locks       { [cellKey]: 显示名 }
//   room.lockOwners  { [cellKey]: 身份 ID } 权威归属，随快照下发
//   room.lockClients Map<cellKey, client> 当前持锁连接，用于断线释放与同身份多端转交
// WebSocket 与 HTTP 两个入口共用本模块，避免两套判断规则出现分歧。

function ensureLockState(room) {
  if (!room.locks || typeof room.locks !== "object") room.locks = {};
  if (!room.lockOwners || typeof room.lockOwners !== "object") room.lockOwners = {};
  if (!(room.lockClients instanceof Map)) room.lockClients = new Map();
  return room;
}

// 读取锁的归属身份；历史房间尚未写入 lockOwners 时回退到持锁连接的身份。
function lockOwnerId(room, key) {
  const owner = room.lockOwners?.[key];
  if (owner) return owner;
  return room.lockClients?.get(key)?.officeClientId || "";
}

// 取得锁：同一身份重复取得视为续锁并更新显示名；其他身份占用时返回当前持锁人。
function acquireCellLock(room, key, { identityId, name, client = null }) {
  ensureLockState(room);
  if (!identityId) return { ok: false, ownerId: "", ownerName: room.locks?.[key] || "" };
  const owner = lockOwnerId(room, key);
  if (owner && owner !== identityId) {
    return { ok: false, ownerId: owner, ownerName: room.locks?.[key] || "" };
  }
  room.lockOwners[key] = identityId;
  room.locks[key] = name;
  if (client) room.lockClients.set(key, client);
  return { ok: true, ownerId: identityId, ownerName: name };
}

// 释放锁：只能由持锁身份释放；WebSocket 连接释放还要求它是当前持锁连接（HTTP 通道按身份释放）。
function releaseCellLock(room, key, { identityId, client = null } = {}) {
  ensureLockState(room);
  const owner = lockOwnerId(room, key);
  if (!owner) return false;
  if (identityId && owner !== identityId) return false;
  if (client) {
    const holder = room.lockClients.get(key);
    // HTTP 创建的锁没有持锁连接；有连接持有时只允许该连接释放。
    if (holder && holder !== client) return false;
  }
  delete room.locks[key];
  delete room.lockOwners[key];
  room.lockClients.delete(key);
  return true;
}

// 清理某个工作表下的全部锁，工作表初始化、替换或删除时使用。
function clearLocksForTopic(room, topicId) {
  ensureLockState(room);
  const prefix = `${topicId}:`;
  let changed = false;
  for (const key of Object.keys(room.locks)) {
    if (key.startsWith(prefix)) {
      delete room.locks[key];
      changed = true;
    }
  }
  for (const key of Object.keys(room.lockOwners)) {
    if (key.startsWith(prefix)) delete room.lockOwners[key];
  }
  for (const key of [...room.lockClients.keys()]) {
    if (key.startsWith(prefix)) room.lockClients.delete(key);
  }
  return changed;
}

// 改名只更新锁的展示名，不改变归属身份。
function renameLockOwner(room, identityId, nextName) {
  if (!identityId || !room.lockOwners) return 0;
  let changed = 0;
  for (const [key, owner] of Object.entries(room.lockOwners)) {
    if (owner === identityId && room.locks?.[key] !== nextName) {
      room.locks[key] = nextName;
      changed += 1;
    }
  }
  return changed;
}

// 连接断开：同一身份仍有在线连接时把锁转交给它，否则释放并返回被释放的单元格 key 列表。
function releaseClientLocks(room, client, connectedClients) {
  ensureLockState(room);
  const released = [];
  for (const [key, holder] of [...room.lockClients]) {
    if (holder !== client) continue;
    const successor = [...(connectedClients || [])].find((peer) => (
      peer !== client && peer.officeClientId && peer.officeClientId === client.officeClientId
    ));
    if (successor) {
      room.lockClients.set(key, successor);
      continue;
    }
    const owner = lockOwnerId(room, key);
    room.lockClients.delete(key);
    if (!owner || owner === client.officeClientId) {
      delete room.lockOwners[key];
      delete room.locks[key];
      released.push(key);
    }
  }
  return released;
}

module.exports = {
  ensureLockState,
  lockOwnerId,
  acquireCellLock,
  releaseCellLock,
  clearLocksForTopic,
  renameLockOwner,
  releaseClientLocks
};
