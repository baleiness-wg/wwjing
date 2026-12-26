const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const WebSocket = require("ws");
const app = require("../src/app");
const { attachOfficeWebSocket } = require("../src/utils/office-ws");
const { createNamedRoom, removeRoom } = require("../src/services/room-manager");
const { testGuest } = require("./office-test-guests");

test("房间在线设备隔离、同设备去重并同步改名及离开", async (t) => {
  const first = await createNamedRoom("在线测试一", "pass", "owner", "owner");
  const second = await createNamedRoom("在线测试二", "pass", "owner", "owner");
  const server = http.createServer(app);
  attachOfficeWebSocket(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const sockets = [];
  const guests = new Map();
  t.after(async () => {
    sockets.forEach((socket) => socket.terminate());
    await new Promise((resolve) => server.close(resolve));
    await removeRoom(first.id);
    await removeRoom(second.id);
  });
  function connect(room, clientId, name, device = "") {
    if (!guests.has(clientId)) guests.set(clientId, testGuest());
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/api/office/ws?roomId=${room.id}&password=pass&clientId=${clientId}&displayName=${encodeURIComponent(name)}${device}`, guests.get(clientId).protocols);
    sockets.push(socket);
    const messages = [];
    let notify;
    socket.on("message", (data) => {
      messages.push(JSON.parse(data));
      notify?.();
    });
    return {
      socket,
      async next(predicate) {
        const deadline = Date.now() + 3000;
        while (true) {
          const index = messages.findIndex(predicate);
          if (index >= 0) return messages.splice(index, 1)[0];
          if (Date.now() >= deadline) throw new Error("等待在线状态超时");
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, 50);
            notify = () => { clearTimeout(timer); notify = null; resolve(); };
          });
        }
      }
    };
  }
  const a = connect(first, "device-a", "甲", "&browser=Edge&deviceType=desktop");
  assert.deepEqual((await a.next((message) => message.type === "snapshot")).members, [{ clientId: guests.get("device-a").id, name: "甲", browser: "Edge", deviceType: "desktop" }]);
  const otherRoom = connect(second, "device-c", "丙");
  await otherRoom.next((message) => message.type === "snapshot");
  const duplicate = connect(first, "device-a", "甲", "&browser=Edge&deviceType=desktop");
  assert.equal((await duplicate.next((message) => message.type === "snapshot")).online, 1);
  const b = connect(first, "device-b", "乙", "&browser=Safari&deviceType=tablet");
  const snapshot = await b.next((message) => message.type === "snapshot");
  assert.deepEqual(snapshot.members, [{ clientId: guests.get("device-a").id, name: "甲", browser: "Edge", deviceType: "desktop" }, { clientId: guests.get("device-b").id, name: "乙", browser: "Safari", deviceType: "tablet" }]);
  assert.equal(snapshot.online, 2);
  a.socket.send(JSON.stringify({ type: "user:rename", oldName: "甲", name: "甲的新名" }));
  const renamed = await b.next((message) => message.type === "presence" && message.members?.some((member) => member.name === "甲的新名"));
  assert.equal(renamed.count, 2);
  a.socket.close();
  const afterOneClose = await b.next((message) => message.type === "presence" && message.count === 2 && message.members?.[0]?.name === "甲的新名");
  assert.equal(afterOneClose.members.length, 2);
  duplicate.socket.close();
  const afterLastClose = await b.next((message) => message.type === "presence" && message.count === 1);
  assert.deepEqual(afterLastClose.members, [{ clientId: guests.get("device-b").id, name: "乙", browser: "Safari", deviceType: "tablet" }]);
  const legacy = connect(first, "legacy", "旧客户端", "&browser=invalid&deviceType=invalid");
  const legacySnapshot = await legacy.next((message) => message.type === "snapshot");
  assert.deepEqual(legacySnapshot.members.find((member) => member.clientId === guests.get("legacy").id), { clientId: guests.get("legacy").id, name: "旧客户端", browser: "未知浏览器", deviceType: "unknown" });
});
