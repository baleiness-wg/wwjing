import test from "node:test";
import assert from "node:assert/strict";
import { createOfficeSession } from "../src/apps/office/composables/useOfficeSession.js";
import { useOfficeRooms } from "../src/apps/office/composables/useOfficeRooms.js";
import { useOfficeRoomManagement } from "../src/apps/office/composables/useOfficeRoomManagement.js";
import { useOfficeRoomCatalog } from "../src/apps/office/composables/useOfficeRoomCatalog.js";
import { officeWebSocketUrl } from "../src/shared/api/services.js";

function roomFixture({ fetchRoomByName = async () => ({}), startRoomSwitch = () => {} } = {}) {
  const session = createOfficeSession();
  session.identity.officeIdentityReady.value = true;
  const actions = useOfficeRooms({ session, fetchRoomByName, startRoomSwitch });
  return { session, actions };
}

test("搜索房间后展示密码输入，并可确认进入", async () => {
  const switches = [];
  const { session, actions } = roomFixture({
    fetchRoomByName: async (name) => ({ response: { ok: true }, result: { room: { id: "room-1", name } } }),
    startRoomSwitch: (...args) => switches.push(args)
  });
  actions.openRoomSearch();
  session.room.roomName.value = "  测试房间  ";
  await actions.searchRoom();
  assert.equal(session.room.roomDialogMode.value, "enter");
  assert.equal(session.room.pendingRoomId.value, "room-1");
  session.room.roomPasswordInput.value = "密码1234";
  actions.confirmEnterRoom();
  assert.deepEqual(switches, [["room-1", "密码1234"]]);
  assert.equal(session.room.roomDialogVisible.value, false);
});

test("取消搜索后旧请求返回不会打开房间", async () => {
  let resolveSearch;
  const { session, actions } = roomFixture({
    fetchRoomByName: () => new Promise((resolve) => { resolveSearch = resolve; })
  });
  actions.openRoomSearch();
  session.room.roomName.value = "房间";
  const search = actions.searchRoom();
  session.room.roomEntrySequence.value += 1;
  resolveSearch({ response: { ok: true }, result: { room: { id: "old", name: "房间" } } });
  await search;
  assert.equal(session.room.pendingRoom.value, null);
  assert.equal(session.room.roomActionLoading.value, false);
});

test("创建房间使用身份请求头并进入新房间", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true, json: async () => ({ room: { id: "new", name: "新房间" } }) };
  };
  const switches = [];
  const { session, actions } = roomFixture({
    startRoomSwitch: (...args) => switches.push(args)
  });
  session.identity.officeSessionToken.value = "session";
  actions.beginCreateRoom();
  session.room.roomName.value = " 新房间 ";
  session.room.roomPasswordInput.value = "1234";
  await actions.createRoom();
  assert.equal(request.url, "/wwj/api/office/rooms");
  assert.equal(request.options.headers["X-Office-Session"], "session");
  assert.deepEqual(JSON.parse(request.options.body), { name: "新房间", password: "1234" });
  assert.deepEqual(switches, [["new", "1234"]]);
  assert.equal(session.room.roomActionLoading.value, false);
});

test("WebSocket 地址使用当前网站的协议和主机", (t) => {
  const originalWindow = globalThis.window;
  t.after(() => { globalThis.window = originalWindow; });
  globalThis.window = { location: { origin: "https://example.test" } };
  assert.equal(officeWebSocketUrl("/api/office/ws?roomId=1"), "wss://example.test/wwj/api/office/ws?roomId=1");
  globalThis.window.location.origin = "http://localhost:5173";
  assert.equal(officeWebSocketUrl("/api/office/ws"), "ws://localhost:5173/wwj/api/office/ws");
});

function managementFixture() {
  const session = createOfficeSession();
  session.room.rooms.value = [{ id: "r1", name: "旧房间" }];
  session.room.activeRoomId.value = "r1";
  session.room.roomPassword.value = "old-password";
  session.room.pendingRoom.value = { id: "r1", name: "旧房间" };
  session.identity.officeSessionToken.value = "session";
  const saved = [];
  const forgotten = [];
  const removed = [];
  const messages = [];
  const actions = useOfficeRoomManagement({
    session,
    saveRooms: () => saved.push(true),
    forgetRoom: (room) => forgotten.push(room),
    lookupRoomStatus: async () => "missing",
    removeExpiredRoom: (room) => removed.push(room),
    showOfficeMessage: (...args) => messages.push(args)
  });
  return { session, saved, forgotten, removed, messages, actions };
}

test("房间状态从本地恢复当前房间和密码", (t) => {
  const oldStorage = globalThis.localStorage;
  t.after(() => { globalThis.localStorage = oldStorage; });
  const entries = { office_active_room: "r1", "office_room_password:r1": "password" };
  globalThis.localStorage = { getItem: (key) => entries[key] || null, setItem() {}, removeItem() {} };
  const session = createOfficeSession();
  assert.equal(session.room.activeRoomId.value, "r1");
  assert.equal(session.room.roomPassword.value, "password");
  assert.deepEqual(session.room.rooms.value, []);
});

test("修改房间名通过 API 保存并更新当前列表", async (t) => {
  const oldWindow = globalThis.window;
  const oldFetch = globalThis.fetch;
  t.after(() => { globalThis.window = oldWindow; globalThis.fetch = oldFetch; });
  globalThis.window = { prompt: () => " 新名称 " };
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true, json: async () => ({ room: { name: "新名称" } }) };
  };
  const { session, actions, saved } = managementFixture();
  await actions.changeRoomName(session.room.rooms.value[0]);
  assert.equal(request.url, "/wwj/api/office/rooms/r1/name");
  assert.equal(request.options.headers["X-Office-Session"], "session");
  assert.deepEqual(JSON.parse(request.options.body), { name: "新名称" });
  assert.equal(session.room.rooms.value[0].name, "新名称");
  assert.equal(session.room.pendingRoom.value.name, "新名称");
  assert.equal(saved.length, 1);
  assert.equal(session.room.roomActionLoading.value, false);
});

test("修改房间密码成功后更新当前房间凭证", async (t) => {
  const oldStorage = globalThis.localStorage;
  const oldFetch = globalThis.fetch;
  t.after(() => { globalThis.localStorage = oldStorage; globalThis.fetch = oldFetch; });
  const saved = new Map();
  globalThis.localStorage = { setItem: (key, value) => saved.set(key, value) };
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return { ok: true, json: async () => ({}) };
  };
  const { session, actions } = managementFixture();
  actions.changeRoomPassword(session.room.rooms.value[0]);
  actions.roomPasswordForm.currentPassword = "old-password";
  actions.roomPasswordForm.newPassword = "new-password";
  await actions.submitRoomPasswordChange();
  assert.equal(request.url, "/wwj/api/office/rooms/r1/password");
  assert.deepEqual(JSON.parse(request.options.body), { currentPassword: "old-password", password: "new-password" });
  assert.equal(saved.get("office_room_password:r1"), "new-password");
  assert.equal(session.room.roomPassword.value, "new-password");
  assert.equal(actions.roomPasswordDialogVisible.value, false);
});

test("删除失败但确认房间已失效时只移除失效房间", async (t) => {
  const oldWindow = globalThis.window;
  const oldFetch = globalThis.fetch;
  t.after(() => { globalThis.window = oldWindow; globalThis.fetch = oldFetch; });
  globalThis.window = { confirm: () => true };
  globalThis.fetch = async () => ({ ok: false });
  const { session, actions, removed, forgotten } = managementFixture();
  await actions.deleteRoom(session.room.rooms.value[0]);
  assert.deepEqual(removed, [session.room.rooms.value[0]]);
  assert.deepEqual(forgotten, []);
});

test("房间目录只在服务端确认失效时移除本地房间", async (t) => {
  const oldWindow = globalThis.window;
  const oldFetch = globalThis.fetch;
  t.after(() => { globalThis.window = oldWindow; globalThis.fetch = oldFetch; });
  globalThis.window = { setTimeout, clearTimeout };
  const room = { id: "old", name: "房间" };
  const removed = [];
  const session = createOfficeSession();
  session.room.rooms.value = [room];
  session.identity.officeIdentityReady.value = true;
  const catalog = useOfficeRoomCatalog({
    session,
    activateRoom() {},
    forgetRoom: (...args) => removed.push(args)
  });
  globalThis.fetch = async () => { throw new Error("offline"); };
  assert.equal(await catalog.lookupRoomStatus(room), "unknown");
  assert.equal(removed.length, 0);
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({ msg: "未找到该房间" }) });
  assert.equal(await catalog.lookupRoomStatus(room), "missing");
  catalog.removeExpiredRoom(room);
  assert.deepEqual(removed, [[room, { discardChanges: true }]]);
});

test("房间业务失败通过失败通道上报并携带错误码", async () => {
  const { session, actions } = roomFixture();
  const reported = [];
  session.failures.subscribe((failure) => reported.push(failure));
  actions.openRoomSearch();
  session.room.roomName.value = "";
  await actions.searchRoom();
  assert.equal(reported.length, 1);
  assert.deepEqual(
    { level: reported[0].level, code: reported[0].code, message: reported[0].message },
    { level: "warning", code: "room.search-input", message: "请输入完整房间名称" }
  );
});
