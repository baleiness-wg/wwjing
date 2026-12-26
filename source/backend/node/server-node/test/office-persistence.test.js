const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const bcrypt = require("bcryptjs");
const { spawn } = require("node:child_process");
const { Pool } = require("pg");
const WebSocket = require("ws");
const { initializeRoomStorage, createNamedRoom, getRoom, commitRoom, withRoomOperation } = require("../src/services/room-manager");

const temporaryRoot = path.resolve(__dirname, "../../../.test-tmp");

test("房间持久化失败回滚内存，后续操作按顺序进行", async () => {
  let saved = [];
  let fail = false;
  const store = {
    importLegacy: async () => {},
    load: async () => structuredClone(saved),
    create: async (room) => { saved.push(structuredClone(room)); },
    save: async (room) => { if (fail) throw new Error("数据库不可用"); saved = saved.map((item) => item.id === room.id ? structuredClone(room) : item); },
    remove: async () => {}
  };
  await initializeRoomStorage(store, "unused");
  const room = await createNamedRoom("失败测试", "pass", "owner", "owner");
  const previous = room.topics[0].cells[2][0];
  fail = true;
  await assert.rejects(commitRoom(room, () => { room.topics[0].cells[2][0] = "未保存"; }), /数据库不可用/);
  assert.equal(getRoom(room.id).topics[0].cells[2][0], previous);
  fail = false;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const order = [];
  const first = withRoomOperation(room.id, async () => { order.push("first"); await gate; await commitRoom(room, () => { room.topics[0].cells[2][0] = "第一次"; }); });
  const second = withRoomOperation(room.id, async () => { order.push("second"); await commitRoom(room, () => { room.topics[0].cells[3][0] = "第二次"; }); });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(order, ["first"]);
  release();
  await Promise.all([first, second]);
  await initializeRoomStorage(store, "unused");
  assert.equal(getRoom(room.id).topics[0].cells[2][0], "第一次");
  assert.equal(getRoom(room.id).topics[0].cells[3][0], "第二次");
});

test("PostgreSQL 保存房间及内容并跨进程恢复", { skip: !process.env.OFFICE_TEST_DATABASE_URL }, async (t) => {
  const url = new URL(process.env.OFFICE_TEST_DATABASE_URL);
  const schema = `office_test_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
  const admin = new Pool({ connectionString: url.toString() });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const db = new Pool({ connectionString: url.toString(), options: `-c search_path=${schema}` });
  fs.mkdirSync(temporaryRoot, { recursive: true });
  const directory = fs.mkdtempSync(path.join(temporaryRoot, "office-pg-"));
  let child;
  async function stop() {
    if (!child || child.exitCode !== null) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await exited;
  }
  t.after(async () => { await stop(); await db.end(); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end(); fs.rmSync(directory, { recursive: true, force: true }); });
  await db.query("CREATE TABLE schema_migrations (filename VARCHAR(255) PRIMARY KEY, executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  await db.query("CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL)");
  await db.query("INSERT INTO users (id,username,password_hash) VALUES ($1,$2,$3)", ["user-test", "测试账号", await bcrypt.hash("account-pass", 4)]);
  await db.query(fs.readFileSync(path.resolve(__dirname, "../src/db/migrations/018_create_office_rooms.sql"), "utf8"));
  await db.query("INSERT INTO office_rooms(id,name,password,version,column_widths) VALUES('legacy','旧房间','pass',7,'[]')");
  await db.query("INSERT INTO office_room_contents(room_id,topics) VALUES('legacy','[]')");
  await db.query(fs.readFileSync(path.resolve(__dirname, "../src/db/migrations/019_office_guest_identity.sql"), "utf8"));
  await db.query(fs.readFileSync(path.resolve(__dirname, "../src/db/migrations/020_office_sessions.sql"), "utf8"));
  assert.equal((await db.query("SELECT * FROM office_rooms")).rowCount, 0);
  assert.equal((await db.query("SELECT * FROM office_room_contents")).rowCount, 0);
  await db.query("INSERT INTO office_rooms(id,name,password,version,column_widths) VALUES('preserved','新房间','pass',7,'[]')");
  await db.query("INSERT INTO office_room_contents(room_id,topics) VALUES('preserved','[]')");
  await db.query(fs.readFileSync(path.resolve(__dirname, "../src/db/migrations/020_office_sessions.sql"), "utf8"));
  assert.equal((await db.query("SELECT * FROM office_rooms WHERE id='preserved'")).rowCount, 1);
  await db.query("DELETE FROM office_rooms WHERE id='preserved'");
  const probe = http.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  async function start() {
    child = spawn(process.execPath, ["server.js"], { cwd: path.resolve(__dirname, ".."), stdio: "ignore", env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), OFFICE_DATA_DIR: directory, DB_HOST: url.hostname, DB_PORT: url.port || "5432", DB_NAME: decodeURIComponent(url.pathname.slice(1)), DB_USER: decodeURIComponent(url.username), DB_PASSWORD: decodeURIComponent(url.password), PGOPTIONS: `-c search_path=${schema}` } });
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (child.exitCode !== null) throw new Error("服务启动失败");
      try { if ((await fetch(`${base}/api/health`)).ok) return; } catch {}
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error("服务启动超时");
  }
  await start();
  const identity = await (await fetch(`${base}/api/office/guest`, { method: "POST" })).json();
  const auth = { "X-Office-Guest-Id": identity.id, "X-Office-Guest-Credential": identity.credential };
  const create = await fetch(`${base}/api/office/rooms`, { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ name: "持久房间", password: "pass" }) });
  assert.equal(create.status, 201);
  const { room } = await create.json();
  const headers = { ...auth, "Content-Type": "application/json", "X-Office-Room": room.id, "X-Office-Password": "pass", "X-Office-Client-Id": "device-a" };
  assert.equal((await fetch(`${base}/api/office/cell`, { method: "POST", headers, body: JSON.stringify({ topicId: "topic-1", row: 2, column: 0, value: "重启后保留" }) })).status, 200);
  const socket = new WebSocket(`${base.replace("http", "ws")}/api/office/ws?roomId=${room.id}&password=pass&clientId=device-a`, ["office", `office-id.${identity.id}`, `office-secret.${identity.credential}`]);
  await new Promise((resolve, reject) => { socket.once("message", resolve); socket.once("error", reject); });
  const replaced = new Promise((resolve) => socket.on("message", (data) => { const message = JSON.parse(data); if (message.type === "sheet:replaced") resolve(message); }));
  socket.send(JSON.stringify({ type: "sheet:replace", topicId: "topic-1", cells: [["标题"], ["列"], ["导入内容"]], cellStyles: { "2:0": { bold: true } }, columnWidths: [200], rowHeights: { 2: 40 }, imported: true }));
  await replaced;
  const updated = new Promise((resolve) => socket.on("message", (data) => { const message = JSON.parse(data); if (message.type === "cell:update:ack" && message.requestId === "ws-edit") resolve(message); }));
  socket.send(JSON.stringify({ type: "cell:update", topicId: "topic-1", row: 2, column: 0, value: "实时编辑后保留", requestId: "ws-edit" }));
  await updated;
  socket.terminate();
  const login = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "测试账号", password: "account-pass" }) });
  assert.equal(login.status, 200);
  const account = await login.json();
  const session = await fetch(`${base}/api/office/session`, { method: "POST", headers: { ...headers, Authorization: account.token } });
  assert.equal(session.status, 200);
  const loggedIn = await session.json();
  assert.equal((await fetch(`${base}/api/office/guest`, { headers: auth })).status, 401);
  const accountHeaders = { "Content-Type": "application/json", "X-Office-Session": loggedIn.token, "X-Office-Room": room.id, "X-Office-Password": "pass" };
  const accountSnapshot = await (await fetch(`${base}/api/office/snapshot`, { headers: accountHeaders })).json();
  assert.equal(accountSnapshot.topics[0].cellAuthors["2:0"], "测试账号");
  assert.equal(accountSnapshot.topics[0].cellAuthorIds["2:0"], "user:user-test");
  assert.equal((await fetch(`${base}/api/office/rooms/${room.id}/password`, { method: "PATCH", headers: accountHeaders, body: JSON.stringify({ currentPassword: "pass", password: "newpass" }) })).status, 200);
  await stop();
  await start();
  assert.equal((await (await fetch(`${base}/api/office/rooms?name=${encodeURIComponent("持久房间")}`, { headers: accountHeaders })).json()).room.id, room.id);
  const data = await (await fetch(`${base}/api/office/snapshot`, { headers: { ...accountHeaders, "X-Office-Password": "newpass" } })).json();
  assert.equal(data.topics[0].cells[2][0], "实时编辑后保留");
  assert.equal(data.topics[0].cellAuthorIds["2:0"], "user:user-test");
  assert.equal(data.topics[0].cellStyles["2:0"].bold, true);
  assert.equal(data.columnWidths[0], 200);
  const logout = await fetch(`${base}/api/office/logout`, { method: "POST", headers: accountHeaders });
  assert.equal(logout.status, 200);
  const newGuest = await logout.json();
  assert.notEqual(newGuest.id, identity.id);
  assert.equal((await fetch(`${base}/api/office/guest`, { headers: accountHeaders })).status, 401);
  const newGuestHeaders = { "X-Office-Guest-Id": newGuest.id, "X-Office-Guest-Credential": newGuest.credential };
  assert.equal((await fetch(`${base}/api/office/rooms/${room.id}`, { method: "DELETE", headers: newGuestHeaders })).status, 403);
  assert.equal((await db.query("SELECT * FROM office_rooms WHERE id=$1", [room.id])).rowCount, 1);
  await db.query("DELETE FROM office_rooms WHERE id=$1", [room.id]);
  assert.equal((await db.query("SELECT * FROM office_room_contents WHERE room_id=$1", [room.id])).rowCount, 0);
});
