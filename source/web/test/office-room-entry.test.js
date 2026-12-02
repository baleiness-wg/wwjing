import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse, compileScript } from "@vue/compiler-sfc";
import * as vue from "vue";

const source = readFileSync(new URL("../src/features/office/views/ChatWorkbenchView.vue", import.meta.url), "utf8");
const compiled = compileScript(parse(source).descriptor, { id: "office-test" }).content
  .replace(/^import .*;\n/gm, "")
  .replace("export default", "return");
const notices = [];
const errors = [];
const warnings = [];
const component = new Function("computed", "nextTick", "onMounted", "onUnmounted", "reactive", "ref", "watch", "ElMessage", "changePassword", compiled)(
  vue.computed, vue.nextTick, vue.onMounted, vue.onUnmounted, vue.reactive, vue.ref, vue.watch,
  { error(message) { errors.push(message); }, warning(message) { warnings.push(message); }, info(message) { notices.push(message); }, success() {} }, () => {}
);
component.render = () => null;

const renderer = vue.createRenderer({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  insert() {}, remove() {}, setText() {}, setElementText() {}, patchProp() {},
  parentNode: () => null, nextSibling: () => null
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function snapshot(value) {
  return { user: { name: "游客" }, topics: [{ id: "topic-1", cells: [["标题"], ["列"], [value]], cellAuthors: {} }], locks: {}, revision: 1 };
}

function setup(t, fetchHandler, initial = {}) {
  const originals = Object.fromEntries(["window", "document", "localStorage", "fetch", "WebSocket", "BroadcastChannel", "Notification", "navigator"].map((key) => [key, globalThis[key]]));
  const storage = new Map(Object.entries(initial));
  notices.length = 0;
  errors.length = 0;
  warnings.length = 0;
  globalThis.localStorage = { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) };
  globalThis.window = { location: { protocol: "http:", host: "localhost" }, setTimeout, clearTimeout, setInterval: () => 1, clearInterval() {}, addEventListener() {}, removeEventListener() {} };
  globalThis.document = { title: "test", visibilityState: "visible", hasFocus: () => true, addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ getContext: () => ({ measureText: (value) => ({ width: value.length }) }) }) };
  globalThis.BroadcastChannel = undefined;
  globalThis.fetch = fetchHandler;
  class FakeWebSocket {
    static OPEN = 1;
  static CONNECTING = 0;
    static CLOSING = 2;
    static CLOSED = 3;
    static instances = [];
    constructor(url) { this.url = url; this.readyState = 0; this.messages = []; FakeWebSocket.instances.push(this); }
    close() { this.readyState = 3; }
    send(message) { this.messages.push(JSON.parse(message)); }
  }
  globalThis.WebSocket = FakeWebSocket;
  const app = renderer.createApp(component);
  const instance = app.mount({});
  t.after(() => {
    app.unmount();
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  return { state: instance.$.setupState, sockets: FakeWebSocket.instances, storage };
}

test("快速重复创建只发送一次请求", async (t) => {
  const request = deferred();
  let posts = 0;
  const { state, sockets } = setup(t, (url, options) => {
    if (options?.method === "POST") { posts += 1; return request.promise; }
    if (url.endsWith("/snapshot")) return Promise.resolve({ ok: true, json: async () => snapshot("新房间") });
    return Promise.resolve({ ok: true, json: async () => ({ rooms: [] }) });
  });
  state.roomName = "测试房间";
  state.roomPasswordInput = "test-password";
  const first = state.createRoom();
  await state.createRoom();
  assert.equal(posts, 1);
  assert.equal(state.roomActionLoading, true);
  request.resolve({ ok: true, json: async () => ({ room: { id: "room-1", name: "测试房间" } }) });
  await first;
  assert.equal(state.activeRoomId, "room-1");
  assert.equal(state.roomActionLoading, false);
  assert.equal(sockets.length, 1);
  sockets[0].onmessage({ data: JSON.stringify({ type: "snapshot", ...snapshot("新房间") }) });
  assert.equal(state.activeTopic.cells[2][0], "新房间");
});

test("刷新并行恢复已保存房间并保留游客 ID", async (t) => {
  const list = deferred();
  const { state, sockets, storage } = setup(t, (url) => {
    if (url.endsWith("/rooms")) return list.promise;
    return Promise.resolve({ ok: true, json: async () => snapshot("立即显示") });
  }, { office_active_room: "saved", "office_room_password:saved": "password" });
  const guest = storage.get("office_guest_name");
  assert.ok(guest);
  assert.ok(storage.get("office_client_id"));
  assert.equal(sockets.length, 1);
  assert.match(sockets[0].url, new RegExp(`guest=${encodeURIComponent(guest)}`));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.activeTopic.cells[2][0], "立即显示");
  list.resolve({ ok: true, json: async () => ({ rooms: [{ id: "saved", protected: true }] }) });
});

test("实时编辑和快照只通知一次，自己的更新及历史编辑不弹窗", async (t) => {
  const { state, sockets, storage } = setup(t, async (url) => ({ ok: true, json: async () => url.endsWith("/rooms") ? { rooms: [] } : snapshot("初始") }));
  const initial = snapshot("初始");
  initial.topics[0].cellAuthors = { "2:0": "其他人" };
  initial.topics[0].cellEditedAt = { "2:0": 100 };
  state.activateRoom("room", "password", initial);
  const ws = sockets[0];
  ws.onmessage({ data: JSON.stringify({ type: "cell:updated", topicId: "topic-1", row: 2, column: 0, value: "修改", user: "其他人", clientId: "other", editedAt: 200, revision: 2 }) });
  assert.equal(state.officeMessage, "其他人：已完成编辑");
  const updated = snapshot("修改");
  updated.revision = 2;
  updated.topics[0].cellAuthors = { "2:0": "其他人" };
  updated.topics[0].cellEditedAt = { "2:0": 200 };
  state.applySnapshot(updated);
  assert.equal(state.officeMessage, "其他人：已完成编辑");
  ws.onmessage({ data: JSON.stringify({ type: "cell:updated", topicId: "topic-1", row: 2, column: 0, value: "自己", user: "自己", clientId: storage.get("office_client_id"), editedAt: 300, revision: 3 }) });
  assert.equal(state.officeMessage, "其他人：已完成编辑");
});

test("离线改名在连接后补发并等待确认", async (t) => {
  const { state, sockets, storage } = setup(t, async (url) => ({ ok: true, json: async () => url.endsWith("/rooms") ? { rooms: [] } : snapshot("初始") }), { office_guest_name: "原名" });
  window.prompt = () => "新名";
  state.activateRoom("room", "password", snapshot("初始"));
  state.renameGuest();
  assert.equal(storage.get("office_display_name"), "新名");
  assert.equal(JSON.parse(storage.get("office_pending_renames")).length, 1);
  const ws = sockets[0];
  ws.readyState = 1;
  ws.onmessage({ data: JSON.stringify({ type: "snapshot", ...snapshot("初始") }) });
  assert.deepEqual(ws.messages[0], { type: "user:rename", oldName: "原名", name: "新名" });
  ws.onmessage({ data: JSON.stringify({ type: "user:rename:ack", oldName: "原名", name: "新名" }) });
  assert.deepEqual(JSON.parse(storage.get("office_pending_renames")), []);
});

test("表头连续输入合并为一次最终值写入", async (t) => {
  const posts = [];
  const { state } = setup(t, async (url, options) => {
    if (options?.method === "POST") posts.push(JSON.parse(options.body));
    return { ok: true, json: async () => url.endsWith("/rooms") ? { rooms: [] } : snapshot("初始") };
  });
  state.activateRoom("room", "password", snapshot("初始"));
  state.updateHeader(0, "甲");
  state.updateHeader(0, "甲乙");
  state.updateHeader(0, "甲乙丙");
  state.flushFixedCellWrites();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].value, "甲乙丙");
});

test("点击单元格任意位置清除未读边框，重复更新不会重新标记", async (t) => {
  const { state, sockets } = setup(t, async (url) => ({ ok: true, json: async () => url.endsWith("/rooms") ? { rooms: [] } : snapshot("初始") }));
  state.activateRoom("room", "password", snapshot("初始"));
  const ws = sockets[0];
  const update = { type: "cell:updated", topicId: "topic-1", row: 2, column: 0, value: "更新", user: "其他人", clientId: "other", editedAt: 123, revision: 2 };
  const receive = (message) => ws.onmessage({ data: JSON.stringify(message) });
  const row = { parentElement: { children: [] } };
  row.parentElement.children.push(row);
  const cell = { cellIndex: 1, dataset: { unread: "true" }, closest: () => row };
  const click = () => state.handleCellClick({ target: { closest: () => cell } });

  receive(update);
  assert.equal(state.unreadCells["topic-1:2:0"], true);
  click();
  assert.equal(state.unreadCells["topic-1:2:0"], undefined);
  assert.equal(cell.dataset.unread, undefined);
  receive(update);
  assert.equal(state.unreadCells["topic-1:2:0"], undefined);
  receive({ ...update, value: "再次更新", editedAt: 124, revision: 3 });
  assert.equal(state.unreadCells["topic-1:2:0"], true);
  click();
  assert.equal(state.unreadCells["topic-1:2:0"], undefined);
});

test("点击时间文字立即清除未读并切换输入焦点，延迟失焦不结束新编辑", async (t) => {
  const firstSave = deferred();
  const posts = [];
  const { state, sockets } = setup(t, (url, options) => {
    if (url.endsWith("/cell")) {
      posts.push(JSON.parse(options.body));
      return firstSave.promise;
    }
    return Promise.resolve({ ok: true, json: async () => ({ rooms: [] }) });
  });
  state.activateRoom("room", "password", snapshot("原值"));
  const row = { parentElement: { children: [] } };
  row.parentElement.children.push(row);
  const oldInput = { tagName: "INPUT", dataset: { officeUnreadKey: "topic-1:2:0" }, closest: () => null };
  const newCell = { cellIndex: 2, dataset: { unread: "true" }, closest: () => row };
  const newInput = { tagName: "INPUT", dataset: {}, closest: (selector) => selector === "td" ? newCell : row };
  oldInput.blur = () => { document.activeElement = null; state.handleFocusOut({ target: oldInput }); };
  newInput.focus = () => { document.activeElement = newInput; state.handleFocusIn({ target: newInput }); };
  newCell.querySelector = () => newInput;
  const timeText = { tagName: "SPAN", closest: (selector) => selector === ".row-resize-handle" ? null : newCell };
  document.activeElement = oldInput;
  state.beginCellEdit(2, 0);
  state.updateCell(0, 0, "第一格");
  state.unreadCells["topic-1:2:1"] = true;
  state.handleOfficePointerDown({ button: 0, target: timeText });
  assert.equal(state.unreadCells["topic-1:2:1"], undefined);
  assert.equal(newCell.dataset.unread, undefined);
  assert.equal(state.editingCell, "topic-1:2:1");
  state.updateCell(0, 1, "第二格草稿");
  state.handleFocusOut({ target: oldInput });
  assert.equal(state.editingCell, "topic-1:2:1");
  assert.equal(state.drafts["topic-1:2:1"], "第二格草稿");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(posts[0].value, "第一格");
  firstSave.resolve({ ok: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.editingCell, "topic-1:2:1");
  sockets[0].close();
});

test("直接聚焦另一输入框也先提交原单元格", async (t) => {
  const posts = [];
  const { state } = setup(t, async (url, options) => {
    if (url.endsWith("/cell")) posts.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ rooms: [] }) };
  });
  state.activateRoom("room", "password", snapshot("原值"));
  state.beginCellEdit(2, 0);
  state.updateCell(0, 0, "已修改");
  const row = { parentElement: { children: [] } };
  row.parentElement.children.push(row);
  const cell = { cellIndex: 2 };
  const input = { tagName: "INPUT", dataset: {}, closest: (selector) => selector === "td" ? cell : row };
  state.handleFocusIn({ target: input });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(posts[0].value, "已修改");
  assert.equal(state.editingCell, "topic-1:2:1");
});

test("删除内容的重复更新使用版本号去重，后续更新仍显示未读", async (t) => {
  const { state, sockets } = setup(t, async (url) => ({ ok: true, json: async () => url.endsWith("/rooms") ? { rooms: [] } : snapshot("初始") }));
  state.activateRoom("room", "password", snapshot("初始"));
  const receive = (message) => sockets[0].onmessage({ data: JSON.stringify(message) });
  const update = { type: "cell:updated", topicId: "topic-1", row: 2, column: 0, value: "", user: "其他人", clientId: "other", editedAt: null, revision: 2 };
  receive(update);
  assert.equal(state.officeMessage, "其他人：已完成编辑");
  state.clearUnreadCell(2, 0);
  receive(update);
  assert.equal(state.officeMessage, "其他人：已完成编辑");
  assert.equal(state.unreadCells["topic-1:2:0"], undefined);
  receive({ ...update, revision: 3 });
  assert.equal(state.unreadCells["topic-1:2:0"], true);
  assert.equal(state.officeMessage, "其他人：已完成编辑");
});

test("切换单元格时立即提交草稿，旧请求完成不影响新编辑", async (t) => {
  const firstSave = deferred();
  const posts = [];
  const { state, sockets } = setup(t, (url, options) => {
    if (url.endsWith("/cell")) {
      posts.push(JSON.parse(options.body));
      return posts.length === 1 ? firstSave.promise : Promise.resolve({ ok: true });
    }
    return Promise.resolve({ ok: true, json: async () => ({ rooms: [] }) });
  });
  state.activateRoom("room", "password", snapshot("原值"));
  sockets[0].readyState = 1;
  state.beginCellEdit(2, 0);
  state.updateCell(0, 0, "第一格");
  state.handleOfficePointerDown({ target: {} });
  state.beginCellEdit(2, 1);
  state.updateCell(0, 1, "第二格");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(posts[0].value, "第一格");
  firstSave.resolve({ ok: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.editingCell, "topic-1:2:1");
  assert.equal(state.editingLockSent, true);
  assert.equal(state.drafts["topic-1:2:1"], "第二格");
  state.handleOfficeWindowBlur();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(posts[1].value, "第二格");
  assert.equal(state.editingCell, null);
});

test("同一单元格连续保存按顺序进行，旧请求不会删除新草稿或解锁", async (t) => {
  const firstSave = deferred();
  const posts = [];
  const { state, sockets } = setup(t, (url, options) => {
    if (url.endsWith("/cell")) {
      posts.push(JSON.parse(options.body));
      return posts.length === 1 ? firstSave.promise : Promise.resolve({ ok: true });
    }
    return Promise.resolve({ ok: true, json: async () => ({ rooms: [] }) });
  });
  state.activateRoom("room", "password", snapshot("原值"));
  sockets[0].readyState = 1;
  state.beginCellEdit(2, 0);
  state.updateCell(0, 0, "第一次");
  state.flushEditingCell();
  await new Promise((resolve) => setImmediate(resolve));
  state.beginCellEdit(2, 0);
  state.updateCell(0, 0, "第二次");
  state.flushEditingCell();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(posts.length, 1);
  firstSave.resolve({ ok: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(posts.map((post) => post.value), ["第一次", "第二次"]);
  assert.equal(state.activeTopic.cells[2][0], "第二次");
  assert.equal(sockets[0].messages.filter((message) => message.type === "cell:unlock").length, 1);
});

test("页面可见但窗口未聚焦时每条消息立即使用系统通知", async (t) => {
  const { state } = setup(t, async () => ({ ok: true, json: async () => ({ rooms: [] }) }));
  const notifications = [];
  globalThis.Notification = class {
    static permission = "granted";
    constructor(title, options) { notifications.push({ title, options }); }
  };
  window.Notification = globalThis.Notification;
  document.hasFocus = () => false;
  state.notifyOffice({ user: "其他人" }, "已完成编辑");
  state.notifyOffice({ user: "其他人" }, "已完成编辑");
  assert.equal(notifications.length, 2);
  assert.equal(notifications[0].options.tag, "office-update");
  assert.equal(state.officeMessage, "其他人：已完成编辑");
  assert.equal(notices.length, 0);
  assert.equal(notifications[0].title, "Office 协作");
  document.hasFocus = () => true;
  state.clearOfficeTitleNotice();
  assert.equal(document.title, "test");
});

test("页面处于前台时也发送桌面通知，并保留页面提示", (t) => {
  const { state } = setup(t, async () => ({ ok: true, json: async () => ({ rooms: [] }) }));
  const notifications = [];
  globalThis.Notification = class {
    static permission = "granted";
    constructor(title, options) { notifications.push({ title, options }); }
    close() {}
  };
  window.Notification = globalThis.Notification;
  state.notifyOffice({ user: "其他人", clientId: "other" }, "已完成编辑");
  assert.equal(state.officeMessage, "其他人：已完成编辑");
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].options.body, "其他人：已完成编辑");
});

test("主动开启通知后发送测试通知，拒绝授权时给出说明", async (t) => {
  const { state } = setup(t, async () => ({ ok: true, json: async () => ({ rooms: [] }) }));
  const notifications = [];
  globalThis.Notification = class {
    static permission = "default";
    static async requestPermission() { this.permission = "granted"; return "granted"; }
    constructor(title, options) { notifications.push({ title, options }); }
    close() {}
  };
  window.Notification = globalThis.Notification;
  await state.configureOfficeNotifications();
  assert.equal(state.notificationPermission, "granted");
  assert.equal(notifications[0].options.body, "桌面通知已开启");
  globalThis.Notification.permission = "denied";
  await state.configureOfficeNotifications();
  assert.match(warnings.at(-1), /浏览器已禁止通知/);
});

test("通知构造失败时给出提示，页面内提醒不受影响", (t) => {
  const { state } = setup(t, async () => ({ ok: true, json: async () => ({ rooms: [] }) }));
  globalThis.Notification = class {
    static permission = "granted";
    constructor() { throw new Error("不可用"); }
  };
  window.Notification = globalThis.Notification;
  state.notifyOffice({ user: "其他人", clientId: "other" }, "已完成编辑");
  assert.equal(state.officeMessage, "其他人：已完成编辑");
  assert.match(errors.at(-1), /系统通知发送失败/);
});

test("系统通知不可用时可见页面仍显示提示，同名其他设备也触发提醒", (t) => {
  const { state, sockets, storage } = setup(t, async () => ({ ok: true, json: async () => ({ rooms: [] }) }), { office_display_name: "同名" });
  state.activateRoom("room", "password", snapshot("原值"));
  document.hasFocus = () => false;
  sockets[0].onmessage({ data: JSON.stringify({ type: "cell:updated", topicId: "topic-1", row: 2, column: 0, value: "其他设备", user: "同名", clientId: "other-device", editedAt: 200, revision: 2 }) });
  assert.equal(state.officeMessage, "同名：已完成编辑");
  assert.equal(state.unreadCells["topic-1:2:0"], true);
  state.officeMessage = "";
  sockets[0].onmessage({ data: JSON.stringify({ type: "cell:updated", topicId: "topic-1", row: 2, column: 0, value: "自己", user: "同名", clientId: storage.get("office_client_id"), editedAt: 201, revision: 3 }) });
  assert.equal(state.officeMessage, "");
});

test("后台编辑未获系统通知时回到页面显示提醒并立即请求快照", async (t) => {
  let fetches = 0;
  const { state, sockets } = setup(t, async () => { fetches += 1; return { ok: true, json: async () => snapshot("初始") }; });
  state.activateRoom("room", "password", snapshot("初始"));
  document.visibilityState = "hidden";
  document.hasFocus = () => false;
  state.notifyOffice({ user: "其他人", clientId: "other" }, "已完成编辑");
  assert.equal(state.officeMessage, "");
  document.visibilityState = "visible";
  document.hasFocus = () => true;
  state.resumeOffice();
  assert.match(state.officeMessage, /后台有新的编辑/);
  assert.equal(fetches, 1);
  sockets[0].readyState = 3;
  await new Promise((resolve) => setImmediate(resolve));
  state.resumeOffice();
  assert.equal(sockets.length, 2);
});

test("快照恢复时同名其他设备的编辑仍显示提醒", (t) => {
  const { state } = setup(t, async () => ({ ok: true, json: async () => ({ rooms: [] }) }), { office_display_name: "同名" });
  state.activateRoom("room", "password", snapshot("初始"));
  const update = snapshot("新内容");
  update.revision = 2;
  update.topics[0].cellAuthors = { "2:0": "同名" };
  update.topics[0].cellAuthorIds = { "2:0": "other-device" };
  update.topics[0].cellEditedAt = { "2:0": 123 };
  state.applySnapshot(update);
  assert.equal(state.officeMessage, "同名：已完成编辑");
});

test("保存失败保留本地内容，重新聚焦并失焦可重试", async (t) => {
  let attempts = 0;
  const { state } = setup(t, async (url) => {
    if (url.endsWith("/cell")) return { ok: ++attempts > 1 };
    return { ok: true, json: async () => ({ rooms: [] }) };
  });
  state.activateRoom("room", "password", snapshot("原值"));
  state.beginCellEdit(2, 0);
  state.updateCell(0, 0, "保留内容");
  await state.flushEditingCell();
  assert.equal(state.saveState, "保存失败");
  assert.equal(state.displayCellValue(2, 0), "保留内容");
  state.beginCellEdit(2, 0);
  await state.flushEditingCell();
  assert.equal(attempts, 2);
  assert.equal(state.saveState, "已同步");
});

test("旧快照不能覆盖失焦后待确认的作者和新增行内容", async (t) => {
  const request = deferred();
  const { state, storage } = setup(t, (url) => url.endsWith("/cell") ? request.promise : Promise.resolve({ ok: true, json: async () => ({ rooms: [] }) }), { office_display_name: "测试用户" });
  state.activateRoom("room", "password", snapshot("原值"));
  state.beginCellEdit(3, 0);
  state.updateCell(1, 0, "新行内容");
  const saving = state.flushEditingCell();
  const old = snapshot("原值");
  old.revision = 2;
  state.applySnapshot(old);
  assert.equal(state.activeTopic.cells[3][0], "新行内容");
  assert.equal(state.activeTopic.cellAuthors["3:0"], "测试用户");
  assert.equal(state.activeTopic.cellAuthorIds["3:0"], storage.get("office_client_id"));
  assert.ok(state.activeTopic.cellEditedAt["3:0"]);
  request.resolve({ ok: true });
  await saving;
  const confirmed = snapshot("原值");
  confirmed.revision = 3;
  confirmed.topics[0].cells.push(["新行内容"]);
  confirmed.topics[0].cellAuthors = { "3:0": "测试用户" };
  confirmed.topics[0].cellAuthorIds = { "3:0": storage.get("office_client_id") };
  confirmed.topics[0].cellEditedAt = { "3:0": 1234 };
  state.applySnapshot(confirmed);
  assert.equal(state.activeTopic.cellAuthors["3:0"], "测试用户");
  assert.equal(state.activeTopic.cellEditedAt["3:0"], 1234);
});

test("晚到的旧实时更新不能覆盖同一单元格的新草稿和作者", async (t) => {
  const request = deferred();
  const { state, sockets, storage } = setup(t, (url) => url.endsWith("/cell") ? request.promise : Promise.resolve({ ok: true, json: async () => ({ rooms: [] }) }), { office_display_name: "测试用户" });
  state.activateRoom("room", "password", snapshot("原值"));
  state.beginCellEdit(2, 0);
  state.updateCell(0, 0, "第一次");
  const saving = state.flushEditingCell();
  state.beginCellEdit(2, 0);
  state.updateCell(0, 0, "第二次");
  sockets[0].onmessage({ data: JSON.stringify({ type: "cell:updated", topicId: "topic-1", row: 2, column: 0, value: "第一次", user: "测试用户", clientId: storage.get("office_client_id"), editedAt: 123, revision: 2 }) });
  assert.equal(state.displayCellValue(2, 0), "第二次");
  assert.equal(state.activeTopic.cellAuthors["2:0"], "测试用户");
  request.resolve({ ok: true });
  await saving;
});

test("关闭密码窗口后延迟连接错误不会再次打开，主动进入可重新打开", async (t) => {
  const { state, sockets } = setup(t, async () => ({ ok: true, json: async () => ({ rooms: [] }) }));
  state.activateRoom("room", "password", snapshot("初始"));
  state.pendingRoomId = "room";
  state.roomDialogVisible = true;
  state.roomDialogVisible = false;
  sockets[0].onclose({ code: 4003 });
  assert.equal(state.roomDialogVisible, false);
  localStorage.removeItem("office_room_password:room");
  await state.enterRoom({ id: "room", protected: true });
  assert.equal(state.roomDialogVisible, true);
});

test("密码验证失败后解除提交锁，允许再次尝试", async (t) => {
  let snapshots = 0;
  const { state } = setup(t, async (url) => {
    if (url.endsWith("/snapshot")) {
      snapshots += 1;
      return snapshots === 1 ? { ok: false, status: 403 } : { ok: true, json: async () => snapshot("已进入") };
    }
    return { ok: true, json: async () => ({ rooms: [] }) };
  });
  state.pendingRoomId = "room-3";
  state.roomPasswordInput = "错误密码";
  state.confirmEnterRoom();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.roomActionLoading, false);
  assert.equal(state.roomDialogVisible, true);
  assert.equal(state.activeRoomId, "");
  state.roomPasswordInput = "正确密码";
  state.confirmEnterRoom();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(snapshots, 2);
  assert.equal(state.activeTopic.cells[2][0], "已进入");
});

test("进入房间复用验证快照并阻止并发提交，后续实时快照保留本地草稿", async (t) => {
  const request = deferred();
  let snapshots = 0;
  const { state, sockets } = setup(t, (url) => {
    if (url.endsWith("/snapshot")) { snapshots += 1; return request.promise; }
    return Promise.resolve({ ok: true, json: async () => ({ rooms: [] }) });
  });
  state.pendingRoomId = "room-2";
  state.roomPasswordInput = "密码1234";
  state.confirmEnterRoom();
  state.confirmEnterRoom();
  assert.equal(snapshots, 1);
  request.resolve({ ok: true, json: async () => snapshot("验证快照") });
  await request.promise;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.activeRoomId, "room-2");
  assert.equal(state.activeTopic.cells[2][0], "验证快照");
  assert.equal(snapshots, 1);
  state.drafts["topic-1:2:0"] = "本地草稿";
  sockets[0].onmessage({ data: JSON.stringify({ type: "snapshot", ...snapshot("实时快照") }) });
  assert.equal(state.activeTopic.cells[2][0], "本地草稿");
  assert.equal(state.roomActionLoading, false);
});

test("房间搜索请求服务端并禁用缓存，不使用本地同名入口", async (t) => {
  const calls = [];
  const { state } = setup(t, async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ room: { id: "server-room", name: "测试房间", protected: true } }) };
  });
  state.rooms = [{ id: "old-room", name: "测试房间", protected: true }];
  state.roomName = " 测试房间 ";
  await state.searchRoom();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `/api/office/rooms?name=${encodeURIComponent("测试房间")}`);
  assert.equal(calls[0].options.cache, "no-store");
  assert.equal(state.pendingRoomId, "server-room");
  assert.equal(state.roomDialogMode, "enter");
});

test("搜索响应体无响应时超时，释放操作锁且保留本地房间", async (t) => {
  const { state, storage } = setup(t, async () => ({ ok: true, json: () => new Promise(() => {}) }));
  const originalSetTimeout = window.setTimeout;
  window.setTimeout = (callback, delay) => originalSetTimeout(callback, delay === 10000 ? 1 : delay);
  state.rooms = [{ id: "old-room", name: "测试房间", protected: true }];
  storage.set("office_joined_rooms", JSON.stringify(state.rooms));
  state.roomName = "测试房间";
  await state.searchRoom();
  assert.equal(state.roomActionLoading, false);
  assert.match(errors.at(-1), /超时/);
  assert.equal(JSON.parse(storage.get("office_joined_rooms"))[0].id, "old-room");
});

test("仅服务端确认房间不存在时清除本地入口，代理 404 不清除", async (t) => {
  let validResponse = false;
  const room = { id: "old-room", name: "测试房间", protected: true };
  const { state, storage } = setup(t, async () => ({
    ok: false, status: 404,
    json: async () => validResponse ? { message: "未找到该房间" } : { message: "Not Found" }
  }));
  state.rooms = [room];
  storage.set("office_room_password:old-room", "password");
  await state.reconcileSavedRooms();
  assert.equal(state.rooms.length, 1);
  assert.equal(storage.get("office_room_password:old-room"), "password");
  validResponse = true;
  await state.reconcileSavedRooms();
  assert.equal(state.rooms.length, 0);
  assert.equal(storage.has("office_room_password:old-room"), false);
});

test("房间在线详情随实时消息更新，切换房间不保留旧设备", async (t) => {
  const { state, sockets } = setup(t, async () => ({ ok: true, json: async () => ({ rooms: [] }) }));
  state.activateRoom("room", "password", snapshot("初始"));
  sockets[0].onmessage({ data: JSON.stringify({ type: "snapshot", ...snapshot("初始"), online: 2, members: [{ clientId: "one", name: "甲" }, { clientId: "two", name: "乙" }] }) });
  assert.equal(state.onlineCount, 2);
  assert.deepEqual(state.onlineMembers.map((member) => member.name), ["甲", "乙"]);
  sockets[0].onmessage({ data: JSON.stringify({ type: "presence", count: 1, members: [{ clientId: "one", name: "甲" }] }) });
  assert.equal(state.onlineCount, 1);
  state.activateRoom("another", "password", snapshot("其他房间"));
  assert.deepEqual(state.onlineMembers, []);
  sockets[0].onmessage({ data: JSON.stringify({ type: "presence", count: 2, members: [{ clientId: "old", name: "旧房间" }] }) });
  assert.deepEqual(state.onlineMembers, []);
});

test("多行文本编辑在失焦时保存完整内容", async (t) => {
  const posts = [];
  const { state } = setup(t, async (url, options) => {
    if (url.endsWith("/cell")) posts.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ rooms: [] }) };
  });
  state.activateRoom("room", "password", snapshot("原值"));
  const row = { parentElement: { children: [] } };
  row.parentElement.children.push(row);
  const cell = { cellIndex: 1 };
  const textarea = { tagName: "TEXTAREA", dataset: {}, closest: (selector) => selector === "td" ? cell : row };
  state.handleFocusIn({ target: textarea });
  state.updateCell(0, 0, "较长的第一行\n第二行");
  state.handleFocusOut({ target: textarea });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(posts[0].value, "较长的第一行\n第二行");
});

test("在线人员以昵称显示并区分同名设备和自己", (t) => {
  const { state, storage } = setup(t, async () => ({ ok: true, json: async () => ({ rooms: [] }) }));
  state.onlineMembers = [
    { clientId: storage.get("office_client_id"), name: "小明" },
    { clientId: "another", name: "小明" },
    { clientId: "third", name: "小李" }
  ];
  assert.deepEqual(state.displayedOnlineMembers.map((member) => member.label), ["小明（1）（我）", "小明（2）", "小李"]);
});

test("识别常见浏览器和手机、平板、电脑并兼容未知设备", (t) => {
  const { state } = setup(t, async () => ({ ok: true, json: async () => ({ rooms: [] }) }));
  const cases = [
    [{ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36 Edg/120.0" }, "Edge", "desktop"],
    [{ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1.15 CriOS/120.0 Mobile/15E148 Safari/604.1" }, "Chrome", "phone"],
    [{ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15", maxTouchPoints: 5 }, "Safari", "tablet"],
    [{ userAgent: "Mozilla/5.0 (Linux; Android 13; Tablet) Chrome/120.0 Safari/537.36" }, "Chrome", "tablet"],
    [{ userAgent: "Mozilla/5.0 (Linux; Android 13; Mobile) Chrome/120.0 SamsungBrowser/23.0 Safari/537.36" }, "Samsung Internet", "phone"],
    [{ userAgent: "未知" }, "未知浏览器", "unknown"]
  ];
  for (const [info, browser, deviceType] of cases) assert.deepEqual(state.identifyOfficeDevice(info), { browser, deviceType });
  assert.equal(state.officeDeviceLabel({ browser: "Edge", deviceType: "desktop" }), "Edge · 电脑");
  assert.equal(state.officeDeviceLabel({}), "未知浏览器 · 未知设备");
});

test("自动列宽忽略跨列标题并限制长内容的宽度", (t) => {
  const { state } = setup(t, async () => ({ ok: true, json: async () => ({ rooms: [] }) }));
  state.topics = [{ id: "topic", cells: [["标题".repeat(500)], ["名称"], ["内容"]], cellAuthors: {} }];
  state.columns = ["名称"];
  state.fitColumnWidth(0, false);
  assert.equal(state.columnWidths[0], 42);
  state.topics[0].cells[2][0] = "长".repeat(500);
  state.fitColumnWidth(0, false);
  assert.equal(state.columnWidths[0], 360);
});
