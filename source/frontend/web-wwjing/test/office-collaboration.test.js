import test from "node:test";
import assert from "node:assert/strict";
import { createOfficeSession } from "../src/apps/office/composables/useOfficeSession.js";
import { useOfficeCellEditing } from "../src/apps/office/composables/useOfficeCellEditing.js";
import { useOfficeSocket } from "../src/apps/office/composables/useOfficeSocket.js";
import { useFixedCellWrites } from "../src/apps/office/composables/useFixedCellWrites.js";
import { useOfficeImages } from "../src/apps/office/composables/useOfficeImages.js";
import { mergeSnapshotDrafts } from "../src/apps/office/utils/merge-snapshot-drafts.js";
import { useSheetInteraction } from "../src/apps/office/composables/useSheetInteraction.js";
import { useOfficeRealtimeSheets } from "../src/apps/office/composables/useOfficeRealtimeSheets.js";
import { useRoomActivity } from "../src/apps/office/composables/useRoomActivity.js";
import { useRealtimeCellUpdates } from "../src/apps/office/composables/useRealtimeCellUpdates.js";

const WS_OPEN = typeof WebSocket !== "undefined" ? WebSocket.OPEN : 1;

// 给会话接上可捕获发送内容的假连接，便于断言客户端发出的协议消息。
function connectSocket(session) {
  const messages = [];
  session.connection.socket.value = { readyState: WS_OPEN, send: (raw) => messages.push(JSON.parse(raw)) };
  return messages;
}

function editingFixture(save, { ackTimeoutMs = 500 } = {}) {
  const session = createOfficeSession();
  const topic = { id: "t1", cells: [[], [], ["原值"]], images: [] };
  session.room.activeRoomId.value = "r1";
  session.room.roomPassword.value = "password";
  session.identity.displayName.value = "小王";
  session.identity.officeClientId.value = "user:1";
  session.sheet.topics.value = [topic];
  session.sheet.activeTopicId.value = "t1";
  session.connection.updateCellFallback = save;
  session.connection.updateLockFallback = () => {};
  const messages = connectSocket(session);
  const actions = useOfficeCellEditing({ session, fitColumnWidth() {}, ackTimeoutMs });
  return {
    session, topic, messages, actions,
    changeRoom() { session.connection.seq.room += 1; session.room.activeRoomId.value = "r2"; }
  };
}

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

test("编辑单元格后按顺序发送锁、草稿、保存和解锁", async () => {
  const fixture = editingFixture(async () => true);
  fixture.actions.updateCell(0, 0, "新值");
  await fixture.actions.flushEditingCell();
  assert.deepEqual(fixture.messages.map((item) => item.type), ["cell:lock", "cell:draft", "cell:update", "cell:unlock"]);
  assert.equal(fixture.topic.cells[2][0], "新值");
  assert.equal(fixture.session.collab.pendingLocalValues["t1:2:0"], "新值");
  assert.equal(fixture.session.collab.saveState.value, "已同步");
});

test("切换房间后旧保存结果不解锁新房间或改变其保存状态", async () => {
  let finishSave;
  const fixture = editingFixture(() => new Promise((resolve) => { finishSave = resolve; }));
  fixture.actions.updateCell(0, 0, "旧房间内容");
  const saving = fixture.actions.flushEditingCell();
  await new Promise((resolve) => setImmediate(resolve));
  fixture.changeRoom();
  fixture.session.collab.saveState.value = "新房间状态";
  finishSave(true);
  await saving;
  assert.equal(fixture.session.collab.saveState.value, "新房间状态");
  assert.equal(fixture.messages.some((item) => item.type === "cell:unlock"), false);
});

test("保存失败时通过失败通道上报并标记保存状态", async () => {
  const fixture = editingFixture(async () => false);
  const reported = [];
  fixture.session.failures.subscribe((failure) => reported.push(failure));
  fixture.actions.updateCell(0, 0, "新值");
  const saving = fixture.actions.flushEditingCell();
  await nextTurn();
  const update = fixture.messages.find((item) => item.type === "cell:update");
  fixture.actions.settleCellSave(update.requestId, "ws", false, { code: "cell.update-rejected", message: "对方已占用此单元格" });
  await saving;
  assert.equal(fixture.session.collab.saveState.value, "保存失败");
  assert.equal(fixture.session.collab.failedCellSaves.has("t1:2:0"), true);
  assert.equal(reported.length, 1);
  assert.equal(reported[0].code, "cell.update-rejected");
  assert.equal(reported[0].level, "error");
});

test("WebSocket 确认成功时 HTTP 兜底失败不算保存失败", async () => {
  const fixture = editingFixture(async () => false);
  const reported = [];
  fixture.session.failures.subscribe((failure) => reported.push(failure));
  fixture.actions.updateCell(0, 0, "新值");
  const saving = fixture.actions.flushEditingCell();
  await nextTurn();
  const update = fixture.messages.find((item) => item.type === "cell:update");
  fixture.actions.settleCellSave(update.requestId, "ws", true);
  await saving;
  assert.equal(fixture.session.collab.saveState.value, "已同步");
  assert.equal(fixture.session.collab.failedCellSaves.size, 0);
  assert.equal(reported.length, 0);
  assert.equal(fixture.messages.some((item) => item.type === "cell:unlock"), true);
});

test("HTTP 兜底成功时 WebSocket 迟迟未确认也按成功处理", async () => {
  const fixture = editingFixture(async () => true);
  fixture.actions.updateCell(0, 0, "新值");
  await fixture.actions.flushEditingCell();
  assert.equal(fixture.session.collab.saveState.value, "已同步");
  assert.equal(fixture.session.collab.failedCellSaves.size, 0);
  assert.equal(fixture.messages.some((item) => item.type === "cell:unlock"), true);
});

test("两条通道都无响应时保存超时失败，迟到的确认仍可纠正为成功", async () => {
  const fixture = editingFixture(() => new Promise(() => {}), { ackTimeoutMs: 10 });
  const reported = [];
  fixture.session.failures.subscribe((failure) => reported.push(failure));
  fixture.actions.updateCell(0, 0, "新值");
  await fixture.actions.flushEditingCell();
  assert.equal(fixture.session.collab.saveState.value, "保存失败");
  assert.equal(reported[0].code, "cell.save-timeout");
  const update = fixture.messages.find((item) => item.type === "cell:update");
  fixture.actions.settleCellSave(update.requestId, "ws", true);
  assert.equal(fixture.session.collab.saveState.value, "已同步");
  assert.equal(fixture.session.collab.failedCellSaves.size, 0);
});

test("同名不同身份仍视为他人持锁，不能进入编辑", () => {
  const fixture = editingFixture(async () => true);
  fixture.session.collab.cellLocks.value["t1:2:0"] = "小王";
  fixture.session.collab.lockOwners.value["t1:2:0"] = "user:2";
  assert.equal(fixture.actions.beginCellEdit(2, 0), false);
  assert.equal(fixture.session.collab.editingCell.value, null);
  fixture.actions.updateCell(0, 0, "不能写入");
  assert.equal(fixture.messages.length, 0);
  assert.equal(fixture.session.collab.drafts["t1:2:0"], undefined);
});

test("改名后锁仍属于同一身份，进入编辑时写回身份 ID", () => {
  const fixture = editingFixture(async () => true);
  fixture.session.identity.displayName.value = "新名字";
  fixture.session.collab.cellLocks.value["t1:2:0"] = "旧名字";
  fixture.session.collab.lockOwners.value["t1:2:0"] = "user:1";
  assert.equal(fixture.actions.beginCellEdit(2, 0), true);
  fixture.actions.updateCell(0, 0, "新值");
  assert.equal(fixture.session.collab.lockOwners.value["t1:2:0"], "user:1");
  assert.equal(fixture.session.collab.cellLocks.value["t1:2:0"], "新名字");
  assert.equal(fixture.messages[0].type, "cell:lock");
});

test("旧服务端缺少 lockOwners 时退回显示名判断锁归属", () => {
  const fixture = editingFixture(async () => true);
  fixture.session.collab.cellLocks.value["t1:2:0"] = "小李";
  assert.equal(fixture.actions.beginCellEdit(2, 0), false);
  fixture.session.collab.cellLocks.value["t1:2:0"] = "小王";
  assert.equal(fixture.actions.beginCellEdit(2, 0), true);
});

test("改名广播更新锁的展示名但保留归属身份", () => {
  const session = createOfficeSession();
  session.identity.officeClientId.value = "user:1";
  session.collab.cellLocks.value["t1:2:0"] = "小王";
  session.collab.lockOwners.value["t1:2:0"] = "user:1";
  const handler = useOfficeRealtimeSheets({
    session,
    selectTopic() {}, notifyOffice() {}, applyCellAuthor() {}, clearCellAuthor() {},
    applyLocalImageWidths() {}, notifySnapshotUpdate() {}
  });
  handler.handleRealtimeSheetMessage({ type: "user:renamed", oldName: "小王", name: "王小明", clientId: "user:1" });
  assert.equal(session.collab.cellLocks.value["t1:2:0"], "王小明");
  assert.equal(session.collab.lockOwners.value["t1:2:0"], "user:1");
  assert.equal(session.collab.isLockedByOther("t1:2:0"), false);
});

test("实时连接忽略旧房间消息并在断线时安排重连", (t) => {
  const oldWindow = globalThis.window;
  const oldWebSocket = globalThis.WebSocket;
  t.after(() => { globalThis.window = oldWindow; globalThis.WebSocket = oldWebSocket; });
  const timers = new Map();
  let nextTimer = 0;
  globalThis.window = {
    location: { origin: "https://example.test" },
    setTimeout: (callback, delay) => { const id = ++nextTimer; timers.set(id, { callback, delay }); return id; },
    clearTimeout: (id) => timers.delete(id)
  };
  class MockSocket {
    static OPEN = 1;
    static CONNECTING = 0;
    constructor(url, protocols) { this.url = url; this.protocols = protocols; this.readyState = 0; }
  }
  globalThis.WebSocket = MockSocket;
  const session = createOfficeSession();
  session.room.activeRoomId.value = "r1";
  session.room.roomPassword.value = "pw";
  session.identity.displayName.value = "user";
  session.identity.officeSessionToken.value = "token";
  session.identity.officeIdentityReady.value = true;
  let snapshots = 0;
  const received = [];
  const service = useOfficeSocket({
    session,
    resolveRoomConnectionFailure() {},
    clearSnapshotFallbackTimer() {},
    loadSnapshotForCurrentRoom() { snapshots += 1; },
    onMessage: (message) => received.push(message)
  });
  service.connect();
  const first = session.connection.socket.value;
  assert.deepEqual(first.protocols, ["office", "office-session.token"]);
  first.onmessage({ data: JSON.stringify({ type: "snapshot" }) });
  session.room.activeRoomId.value = "r2";
  session.connection.seq.room += 1;
  first.onmessage({ data: JSON.stringify({ type: "old" }) });
  first.onclose({ code: 1006 });
  assert.deepEqual(received, [{ type: "snapshot" }]);
  assert.equal(timers.size, 0);
  session.connection.socket.value = null;
  service.connect();
  session.connection.socket.value.onclose({ code: 1006 });
  assert.equal(snapshots, 1);
  assert.equal([...timers.values()][0].delay, 1000);
  service.cancelReconnect();
  assert.equal(timers.size, 0);
});

test("标题连续输入合并为一次保存，丢弃时取消待写入内容", async (t) => {
  const oldWindow = globalThis.window;
  t.after(() => { globalThis.window = oldWindow; });
  const timers = new Map();
  let nextTimer = 0;
  globalThis.window = {
    setTimeout: (callback) => { const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout: (id) => timers.delete(id)
  };
  const session = createOfficeSession();
  const topic = { id: "t1", cells: [[""], ["标题"]] };
  session.room.activeRoomId.value = "r1";
  session.sheet.activeTopicId.value = "t1";
  session.sheet.topics.value = [topic];
  session.sheet.columns.value = ["标题"];
  session.identity.displayName.value = "小王";
  session.identity.officeClientId.value = "user:1";
  const messages = connectSocket(session);
  const writes = [];
  session.connection.updateCellFallback = async (...args) => { writes.push(args); return true; };
  const fixed = useFixedCellWrites({ session, scheduleFitAllColumnWidths() {} });
  fixed.updateTitle("第一次");
  fixed.updateTitle("最后一次");
  assert.equal(timers.size, 1);
  await Promise.all(fixed.flushFixedCellWrites());
  assert.deepEqual(writes, [["t1", 0, 0, "最后一次"]]);
  assert.equal(messages.length, 1);
  fixed.updateHeader(0, "新的表头");
  fixed.discardFixedCellWrites();
  assert.equal(timers.size, 0);
  assert.equal(session.collab.fixedCellWriteTimers.size, 0);
});

test("图片预览及自动隐藏计时器能在房间重置时清理", (t) => {
  const oldWindow = globalThis.window;
  t.after(() => { globalThis.window = oldWindow; });
  const timers = new Map();
  let nextTimer = 0;
  globalThis.window = {
    setTimeout: (callback) => { const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout: (id) => timers.delete(id)
  };
  const topic = { id: "t1", images: [{ id: "img1", row: 2, column: 0, data: "image-data" }] };
  const session = createOfficeSession();
  session.room.activeRoomId.value = "r1";
  session.room.roomPassword.value = "pw";
  session.identity.displayName.value = "小王";
  session.sheet.topics.value = [topic];
  session.sheet.activeTopicId.value = "t1";
  const messages = connectSocket(session);
  const images = useOfficeImages({ session, fitColumnWidth() {}, updateCell() {}, flushEditingCell() {} });
  images.handleCellEditorDblClick({ target: { closest: () => ({ dataset: { imageId: "img1" } }) } });
  assert.equal(images.imagePreviewUrl.value, "image-data");
  assert.equal(timers.size, 1);
  images.resetImageState();
  assert.equal(images.imagePreviewUrl.value, "");
  assert.equal(timers.size, 0);
  assert.deepEqual(messages, []);
});

test("旧快照不会覆盖本地草稿及待确认作者信息", () => {
  const topic = { id: "t1", cells: [[], [], ["旧值", "旧值"]], cellAuthors: { "2:1": "旧作者" } };
  const local = { id: "t1", cellAuthors: { "2:1": "小王" }, cellAuthorIds: { "2:1": "user:1" }, cellEditedAt: { "2:1": 100 } };
  const pending = { "t1:2:1": "待确认" };
  mergeSnapshotDrafts({ snapshot: { topics: [topic] }, topics: [local], drafts: { "t1:2:0": "输入中" }, pendingLocalValues: pending, failedCellSaves: new Set(), clientId: "user:1" });
  assert.deepEqual(topic.cells[2], ["输入中", "待确认"]);
  assert.equal(topic.cellAuthors["2:1"], "小王");
  assert.equal(topic.cellAuthorIds["2:1"], "user:1");
  assert.equal(pending["t1:2:1"], "待确认");
  topic.cellAuthors["2:1"] = "小王";
  topic.cellAuthorIds["2:1"] = "user:1";
  mergeSnapshotDrafts({ snapshot: { topics: [topic] }, topics: [local], drafts: {}, pendingLocalValues: pending, failedCellSaves: new Set(), clientId: "user:1" });
  assert.equal(pending["t1:2:1"], undefined);
});

test("合并快照时草稿优先于待确认值，保存失败的待确认值保留", () => {
  const topic = { id: "t1", cells: [[], [], ["服务端", "服务端"]] };
  const drafts = { "t1:2:0": "输入中" };
  const pending = { "t1:2:0": "已提交", "t1:2:1": "保存失败待重试" };
  mergeSnapshotDrafts({
    snapshot: { topics: [topic] }, topics: [], drafts, pendingLocalValues: pending,
    failedCellSaves: new Set(["t1:2:1"]), clientId: "user:1"
  });
  assert.equal(topic.cells[2][0], "输入中");
  assert.equal(topic.cells[2][1], "保存失败待重试");
  assert.equal(pending["t1:2:0"], "已提交");
  assert.equal(pending["t1:2:1"], "保存失败待重试");
  const confirmed = { id: "t1", cells: [[], [], ["服务端", "保存失败待重试"]], cellAuthors: { "2:1": "小王" }, cellAuthorIds: { "2:1": "user:1" } };
  mergeSnapshotDrafts({
    snapshot: { topics: [confirmed] }, topics: [], drafts: {}, pendingLocalValues: { "t1:2:1": "保存失败待重试" },
    failedCellSaves: new Set(["t1:2:1"]), clientId: "user:1"
  });
  assert.equal(confirmed.cells[2][1], "保存失败待重试");
});

test("离开正在编辑的单元格时保存草稿并清除未读", () => {
  let saved = 0;
  let updated = 0;
  const session = createOfficeSession();
  session.room.activeRoomId.value = "r1";
  session.sheet.activeTopicId.value = "t1";
  session.sheet.topics.value = [{ id: "t1" }];
  session.collab.editingCell.value = "t1:2:0";
  session.collab.unreadCells.value = { "t1:2:0": true };
  session.identity.displayName.value = "小王";
  const interaction = useSheetInteraction({
    session,
    selectTopic() {}, fitColumnWidth() {}, scheduleImageCellHide() {},
    flushEditingCell() { saved += 1; }, flushFixedCellWrites() {},
    syncCellLockBadges() { updated += 1; }, beginCellEdit() {}
  });
  const input = { tagName: "DIV", classList: { contains: () => true }, dataset: { officeUnreadKey: "t1:2:0" }, closest: () => null };
  interaction.handleFocusOut({ target: input });
  assert.equal(saved, 1);
  assert.equal(updated, 1);
  assert.deepEqual(session.collab.unreadCells.value, {});
  assert.equal(input.dataset.officeUnreadKey, undefined);
  interaction.selectCell(2, 0);
  assert.equal(session.sheet.selectedCell.value, "A3");
});

test("工作表重置消息仅清理目标工作表草稿及未读", () => {
  const topic = { id: "t1", cells: [[], [], []], imported: true, cellStyles: { "0:0": {} } };
  const session = createOfficeSession();
  session.sheet.topics.value = [topic];
  session.sheet.activeTopicId.value = "t1";
  session.identity.displayName.value = "小王";
  session.collab.drafts["t1:2:0"] = "a";
  session.collab.drafts["t2:2:0"] = "b";
  session.collab.pendingLocalValues["t1:2:0"] = "a";
  session.collab.pendingLocalValues["t2:2:0"] = "b";
  session.collab.unreadCells.value = { "t1:2:0": true, "t2:2:0": true };
  session.collab.saveState.value = "保存中";
  const snapshots = [];
  const handler = useOfficeRealtimeSheets({
    session,
    selectTopic() {}, notifyOffice() {}, applyCellAuthor() {}, clearCellAuthor() {},
    applyLocalImageWidths() {}, notifySnapshotUpdate: (...args) => snapshots.push(args)
  });
  const replacement = { ...topic, rowHeights: { 2: 40 } };
  assert.equal(handler.handleRealtimeSheetMessage({ type: "sheet:initialized", topic: replacement, revision: 2 }), true);
  assert.equal(replacement.imported, undefined);
  assert.deepEqual({ ...session.collab.drafts }, { "t2:2:0": "b" });
  assert.deepEqual({ ...session.collab.pendingLocalValues }, { "t2:2:0": "b" });
  assert.deepEqual(session.collab.unreadCells.value, { "t2:2:0": true });
  assert.equal(session.collab.saveState.value, "已同步");
  assert.equal(snapshots[0][1], true);
  assert.equal(handler.handleRealtimeSheetMessage({ type: "unhandled" }), false);
});

test("切换房间后旧的跨房间轮询结果不产生通知", async (t) => {
  const oldFetch = globalThis.fetch;
  const oldStorage = globalThis.localStorage;
  t.after(() => { globalThis.fetch = oldFetch; globalThis.localStorage = oldStorage; });
  globalThis.localStorage = { getItem: () => "pw" };
  let resolveResponse;
  globalThis.fetch = () => new Promise((resolve) => { resolveResponse = resolve; });
  const session = createOfficeSession();
  session.identity.officeIdentityReady.value = true;
  session.room.rooms.value = [{ id: "r2", name: "另一房间" }];
  session.room.activeRoomId.value = "r1";
  const notifications = [];
  const activity = useRoomActivity({ session, notifyOtherRoom: (item) => notifications.push(item) });
  const polling = activity.pollOtherRoomActivity();
  activity.invalidateRoomActivity();
  resolveResponse({ ok: true, json: async () => ({ attributes: { office: { latestEdit: { at: 1, topicId: "t1" } } } }) });
  await polling;
  assert.deepEqual(notifications, []);
});

test("实时单元格更新去重并保护本人未确认草稿", () => {
  const topic = { id: "t1", cells: [[], [], ["原值"]] };
  const session = createOfficeSession();
  session.room.activeRoomId.value = "r1";
  session.sheet.topics.value = [topic];
  session.sheet.activeTopicId.value = "t1";
  session.collab.drafts["t1:2:0"] = "新草稿";
  session.collab.pendingLocalValues["t1:2:0"] = "新草稿";
  session.identity.officeClientId.value = "user:1";
  session.connection.seq.revision = 1;
  const notices = [];
  const handler = useRealtimeCellUpdates({
    session,
    notifyOffice: (message) => notices.push(message), fitColumnWidth() {}, loadSnapshotForCurrentRoom() {}, selectTopic() {}
  });
  handler.handleCellUpdated({ topicId: "t1", row: 2, column: 0, value: "旧确认", clientId: "user:1", user: "自己", revision: 2 });
  assert.equal(topic.cells[2][0], "原值");
  assert.equal(session.collab.pendingLocalValues["t1:2:0"], "新草稿");
  const incoming = { topicId: "t1", row: 2, column: 0, value: "他人编辑", clientId: "user:2", user: "其他人", revision: 3, editedAt: 100 };
  handler.handleCellUpdated(incoming);
  handler.handleCellUpdated(incoming);
  assert.equal(topic.cells[2][0], "他人编辑");
  assert.equal(notices.length, 1);
  assert.equal(session.collab.unreadCells.value["t1:2:0"], true);
});
