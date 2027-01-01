const test = require("node:test");
const assert = require("node:assert/strict");
const cellLocks = require("../src/office/service/cell-locks");
const roomManager = require("../src/office/service/room-manager");

function blankRoom() {
  return { locks: {}, lockOwners: {}, lockClients: new Map() };
}

test("锁归属以身份 ID 为准，同名不同身份也不能占用", () => {
  const room = blankRoom();
  const first = cellLocks.acquireCellLock(room, "topic-1:2:0", { identityId: "user:1", name: "小明" });
  assert.equal(first.ok, true);
  assert.equal(room.lockOwners["topic-1:2:0"], "user:1");

  // 同名但不同身份：按显示名会误判为本人，按身份必须拒绝。
  const sameName = cellLocks.acquireCellLock(room, "topic-1:2:0", { identityId: "user:2", name: "小明" });
  assert.equal(sameName.ok, false);
  assert.equal(sameName.ownerId, "user:1");
  assert.equal(sameName.ownerName, "小明");
  assert.equal(room.lockOwners["topic-1:2:0"], "user:1");
});

test("同一身份改名后仍可续锁并更新显示名", () => {
  const room = blankRoom();
  cellLocks.acquireCellLock(room, "topic-1:2:0", { identityId: "user:1", name: "小明" });
  const again = cellLocks.acquireCellLock(room, "topic-1:2:0", { identityId: "user:1", name: "大明" });
  assert.equal(again.ok, true);
  assert.equal(room.locks["topic-1:2:0"], "大明");
  assert.equal(room.lockOwners["topic-1:2:0"], "user:1");
  assert.equal(cellLocks.renameLockOwner(room, "user:1", "新名字"), 1);
  assert.equal(room.locks["topic-1:2:0"], "新名字");
  assert.equal(room.lockOwners["topic-1:2:0"], "user:1");
});

test("释放锁只允许持锁身份，其他身份无效", () => {
  const room = blankRoom();
  cellLocks.acquireCellLock(room, "topic-1:2:0", { identityId: "user:1", name: "小明" });
  assert.equal(cellLocks.releaseCellLock(room, "topic-1:2:0", { identityId: "user:2" }), false);
  assert.equal(room.locks["topic-1:2:0"], "小明");
  assert.equal(cellLocks.releaseCellLock(room, "topic-1:2:0", { identityId: "user:1" }), true);
  assert.equal(room.locks["topic-1:2:0"], undefined);
  assert.equal(room.lockOwners["topic-1:2:0"], undefined);
  assert.equal(room.lockClients.has("topic-1:2:0"), false);
});

test("同身份多连接断线时锁转交，全部断开才释放并广播", async () => {
  const room = await roomManager.createNamedRoom(`锁断线测试-${Date.now()}`, "pw", "user:1", "小明");
  const received = [];
  const makeClient = (identityId, name) => ({
    officeClientId: identityId,
    officeUser: { name },
    readyState: 1,
    send: (payload) => received.push(JSON.parse(payload))
  });
  const first = makeClient("user:1", "小明");
  const second = makeClient("user:1", "小明");
  const other = makeClient("user:2", "小李");
  room.clients.add(first);
  room.clients.add(second);
  room.clients.add(other);
  cellLocks.acquireCellLock(room, "topic-1:2:0", { identityId: "user:1", name: "小明", client: first });

  roomManager.removeClient(room.id, first);
  assert.equal(room.lockOwners["topic-1:2:0"], "user:1");
  assert.equal(room.lockClients.get("topic-1:2:0"), second);
  assert.equal(received.some((message) => message.type === "cell:unlock"), false);

  roomManager.removeClient(room.id, second);
  assert.equal(room.lockOwners["topic-1:2:0"], undefined);
  assert.equal(room.locks["topic-1:2:0"], undefined);
  assert.equal(received.some((message) => message.type === "cell:unlock" && message.key === "topic-1:2:0"), true);
});

test("改名同步更新房间内锁的展示名且不改归属", async () => {
  const room = await roomManager.createNamedRoom(`锁改名测试-${Date.now()}`, "pw", "user:1", "小明");
  cellLocks.acquireCellLock(room, "topic-1:2:0", { identityId: "user:1", name: "小明" });
  const updated = await roomManager.renameClientAuthors("user:1", "小明", "大明", room);
  assert.equal(room.locks["topic-1:2:0"], "大明");
  assert.equal(room.lockOwners["topic-1:2:0"], "user:1");
  assert.equal(updated.includes(room), true);
});

test("清理工作表时同步清理锁的显示名、归属和持锁连接", () => {
  const room = blankRoom();
  const client = { officeClientId: "user:1" };
  cellLocks.acquireCellLock(room, "topic-1:2:0", { identityId: "user:1", name: "小明", client });
  cellLocks.acquireCellLock(room, "topic-2:2:0", { identityId: "user:1", name: "小明", client });
  cellLocks.clearLocksForTopic(room, "topic-1");
  assert.equal(room.locks["topic-1:2:0"], undefined);
  assert.equal(room.lockOwners["topic-1:2:0"], undefined);
  assert.equal(room.lockClients.has("topic-1:2:0"), false);
  assert.equal(room.lockOwners["topic-2:2:0"], "user:1");
});
