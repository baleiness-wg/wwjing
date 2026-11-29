const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { spawn } = require("node:child_process");
const WebSocket = require("ws");
const { initializeRoomStorage, createNamedRoom, getRoom, commitRoom } = require("../src/office/room-manager");

const temporaryRoot = path.resolve(__dirname, "../../../.test-tmp");

test("房间和工作表可跨进程重启恢复，删除后不会复活", async (t) => {
  fs.mkdirSync(temporaryRoot, { recursive: true });
  const directory = fs.mkdtempSync(path.join(temporaryRoot, "office-persistence-"));
  const probe = http.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  let process;
  async function stop() {
    if (!process || process.exitCode !== null) return;
    const exited = new Promise((resolve) => process.once("exit", resolve));
    process.kill();
    await exited;
  }
  t.after(async () => { await stop(); fs.rmSync(directory, { recursive: true, force: true }); });
  async function start() {
    process = spawn(globalThis.process.execPath, ["server.js"], {
      cwd: path.resolve(__dirname, ".."),
      env: { ...globalThis.process.env, HOST: "127.0.0.1", PORT: String(port), OFFICE_DATA_DIR: directory },
      stdio: "ignore"
    });
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (process.exitCode !== null) throw new Error("服务启动失败");
      try { if ((await fetch(`${base}/api/health`)).ok) return; } catch {}
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error("服务启动超时");
  }
  await start();
  const create = await fetch(`${base}/api/office/rooms`, { method: "POST", headers: { "Content-Type": "application/json", "X-Office-Guest": "owner" }, body: JSON.stringify({ name: "持久房间", password: "pass" }) });
  assert.equal(create.status, 201);
  const { room } = await create.json();
  const headers = { "Content-Type": "application/json", "X-Office-Guest": "owner", "X-Office-Room": room.id, "X-Office-Password": "pass", "X-Office-Client-Id": "device-a" };
  const write = await fetch(`${base}/api/office/cell`, { method: "POST", headers, body: JSON.stringify({ topicId: "topic-1", row: 2, column: 0, value: "重启后保留" }) });
  assert.equal(write.status, 200);
  const socket = new WebSocket(`${base.replace("http", "ws")}/api/office/ws?roomId=${room.id}&password=pass&clientId=device-a`);
  await new Promise((resolve, reject) => { socket.once("message", resolve); socket.once("error", reject); });
  const replaced = new Promise((resolve) => socket.on("message", (data) => { const message = JSON.parse(data); if (message.type === "sheet:replaced") resolve(message); }));
  socket.send(JSON.stringify({ type: "sheet:replace", topicId: "topic-1", cells: [["标题"], ["列"], ["导入内容"]], cellStyles: { "2:0": { bold: true } }, columnWidths: [200], rowHeights: { 2: 40 }, imported: true }));
  await replaced;
  const updated = new Promise((resolve) => socket.on("message", (data) => { const message = JSON.parse(data); if (message.type === "cell:update:ack" && message.requestId === "ws-edit") resolve(message); }));
  socket.send(JSON.stringify({ type: "cell:update", topicId: "topic-1", row: 2, column: 0, value: "实时编辑后保留", requestId: "ws-edit" }));
  await updated;
  socket.terminate();
  const password = await fetch(`${base}/api/office/rooms/${room.id}/password`, { method: "PATCH", headers, body: JSON.stringify({ password: "newpass" }) });
  assert.equal(password.status, 200);
  await stop();
  await start();
  const search = await fetch(`${base}/api/office/rooms?name=${encodeURIComponent("持久房间")}`);
  assert.equal((await search.json()).room.id, room.id);
  assert.equal((await fetch(`${base}/api/office/snapshot`, { headers })).status, 403);
  const snapshot = await fetch(`${base}/api/office/snapshot`, { headers: { ...headers, "X-Office-Password": "newpass" } });
  const data = await snapshot.json();
  assert.equal(data.topics[0].cells[2][0], "实时编辑后保留");
  assert.equal(data.topics[0].cellAuthorIds["2:0"], "device-a");
  assert.equal(data.topics[0].cellStyles["2:0"].bold, true);
  assert.equal(data.topics[0].rowHeights[2], 40);
  assert.equal(data.columnWidths[0], 200);
  assert.deepEqual(data.locks, {});
  assert.equal((await fetch(`${base}/api/office/rooms/${room.id}`, { method: "DELETE", headers })).status, 204);
  await stop();
  await start();
  assert.equal((await fetch(`${base}/api/office/rooms?name=${encodeURIComponent("持久房间")}`)).status, 404);
});

test("存储写入失败时回滚内存，旧房间文件不受影响", (t) => {
  fs.mkdirSync(temporaryRoot, { recursive: true });
  const directory = fs.mkdtempSync(path.join(temporaryRoot, "office-failure-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  initializeRoomStorage(directory);
  const room = createNamedRoom("失败测试", "pass", "owner", "owner");
  const previous = room.topics[0].cells[2][0];
  const original = fs.renameSync;
  fs.renameSync = () => { throw new Error("磁盘不可用"); };
  try {
    assert.throws(() => commitRoom(room, () => { room.topics[0].cells[2][0] = "未保存"; }), /磁盘不可用/);
  } finally { fs.renameSync = original; }
  assert.equal(getRoom(room.id).topics[0].cells[2][0], previous);
  initializeRoomStorage(directory);
  assert.equal(getRoom(room.id).topics[0].cells[2][0], previous);
});
