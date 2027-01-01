import test from "node:test";
import assert from "node:assert/strict";
import { reactive, ref } from "vue";
import { useOfficeCellEditing } from "../src/apps/office/composables/useOfficeCellEditing.js";
import { useOfficeSocket } from "../src/apps/office/composables/useOfficeSocket.js";
import { useFixedCellWrites } from "../src/apps/office/composables/useFixedCellWrites.js";
import { useOfficeImages } from "../src/apps/office/composables/useOfficeImages.js";
import { mergeSnapshotDrafts } from "../src/apps/office/utils/merge-snapshot-drafts.js";
import { useSheetInteraction } from "../src/apps/office/composables/useSheetInteraction.js";
import { useOfficeRealtimeSheets } from "../src/apps/office/composables/useOfficeRealtimeSheets.js";
import { useRoomActivity } from "../src/apps/office/composables/useRoomActivity.js";
import { useRealtimeCellUpdates } from "../src/apps/office/composables/useRealtimeCellUpdates.js";

function editingFixture(save) {
  let sequence = 1;
  const topic = { id: "t1", cells: [[], [], ["原值"]], images: [] };
  const state = {
    activeTopic: ref(topic), activeTopicId: ref("t1"), activeRoomId: ref("r1"),
    roomPassword: ref("password"), currentDisplayName: ref("小王"), editingCell: ref(null),
    editingOriginalValue: ref(""), editingLockSent: ref(false), cellLocks: ref({}),
    unreadCells: ref({}), drafts: reactive({}), pendingLocalValues: reactive({}),
    pendingUpdates: reactive({}), pendingCellSaves: new Map(), cellSaveVersions: new Map(),
    failedCellSaves: new Set(), saveState: ref("已同步"), notifiedEdits: new Map()
  };
  const messages = [];
  const actions = useOfficeCellEditing({
    ...state, cellKey: (row, column) => `t1:${row}:${column}`,
    send: (message) => messages.push(message), rememberEdit() {}, getClientId: () => "user:1",
    getConnectionSequence: () => sequence, updateCellFallback: save,
    updateLockFallback() {}, fitColumnWidth() {}
  });
  return { state, topic, messages, actions, changeRoom() { sequence += 1; state.activeRoomId.value = "r2"; } };
}

test("编辑单元格后按顺序发送锁、草稿、保存和解锁", async () => {
  const fixture = editingFixture(async () => true);
  fixture.actions.updateCell(0, 0, "新值");
  await fixture.actions.flushEditingCell();
  assert.deepEqual(fixture.messages.map((item) => item.type), ["cell:lock", "cell:draft", "cell:update", "cell:unlock"]);
  assert.equal(fixture.topic.cells[2][0], "新值");
  assert.equal(fixture.state.pendingLocalValues["t1:2:0"], "新值");
  assert.equal(fixture.state.saveState.value, "已同步");
});

test("切换房间后旧保存结果不解锁新房间或改变其保存状态", async () => {
  let finishSave;
  const fixture = editingFixture(() => new Promise((resolve) => { finishSave = resolve; }));
  fixture.actions.updateCell(0, 0, "旧房间内容");
  const saving = fixture.actions.flushEditingCell();
  await new Promise((resolve) => setImmediate(resolve));
  fixture.changeRoom();
  fixture.state.saveState.value = "新房间状态";
  finishSave(true);
  await saving;
  assert.equal(fixture.state.saveState.value, "新房间状态");
  assert.equal(fixture.messages.some((item) => item.type === "cell:unlock"), false);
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
  const socket = ref(null);
  const room = ref("r1");
  const received = [];
  let sequence = 1;
  let snapshots = 0;
  const service = useOfficeSocket({
    socket, activeRoomId: room, roomPassword: ref("pw"), currentDisplayName: ref("user"),
    officeDevice: { browser: "test", deviceType: "pc" }, connectionText: ref("空闲"),
    onlineCount: ref(null), onlineMembers: ref([]), officeIdentityReady: ref(true), officeIdentityError: ref(""),
    rooms: ref([]), pendingRoom: ref(null), cancelledRoomEntries: new Set(),
    getIdentity: () => ({ sessionToken: "token" }), getConnectionSequence: () => sequence,
    isIdentityTransition: () => false, resetRename() {}, resolveRoomConnectionFailure() {},
    clearSnapshotFallbackTimer() {}, loadSnapshotForCurrentRoom() { snapshots += 1; },
    onMessage: (message) => received.push(message)
  });
  service.connect();
  const first = socket.value;
  assert.deepEqual(first.protocols, ["office", "office-session.token"]);
  first.onmessage({ data: JSON.stringify({ type: "snapshot" }) });
  room.value = "r2";
  sequence += 1;
  first.onmessage({ data: JSON.stringify({ type: "old" }) });
  first.onclose({ code: 1006 });
  assert.deepEqual(received, [{ type: "snapshot" }]);
  assert.equal(timers.size, 0);
  socket.value = null;
  service.connect();
  socket.value.onclose({ code: 1006 });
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
  const topic = { cells: [[""], ["标题"]] };
  const messages = [];
  const writes = [];
  const fixed = useFixedCellWrites({
    activeRoomId: ref("r1"), activeTopicId: ref("t1"), activeTopic: ref(topic), columns: ref(["标题"]),
    currentDisplayName: ref("小王"), pendingLocalValues: {}, getClientId: () => "user:1",
    send: (message) => messages.push(message),
    updateCellFallback: async (...args) => { writes.push(args); return true; },
    scheduleFitAllColumnWidths() {}
  });
  fixed.updateTitle("第一次");
  fixed.updateTitle("最后一次");
  assert.equal(timers.size, 1);
  await Promise.all(fixed.flushFixedCellWrites());
  assert.deepEqual(writes, [["t1", 0, 0, "最后一次"]]);
  assert.equal(messages.length, 1);
  fixed.updateHeader(0, "新的表头");
  fixed.discardFixedCellWrites();
  assert.equal(timers.size, 0);
  assert.equal(fixed.fixedCellWriteTimers.size, 0);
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
  const messages = [];
  const images = useOfficeImages({
    topics: ref([topic]), activeTopic: ref(topic), activeTopicId: ref("t1"), activeRoomId: ref("r1"),
    roomPassword: ref("pw"), imagesByCell: ref({ "t1:2:0": topic.images }), cellLocks: ref({}),
    currentDisplayName: ref("小王"), hideSelection: {}, roomHeaders: () => ({}), officeHeaderName: () => "",
    cellKey: (row, column) => `t1:${row}:${column}`, send: (message) => messages.push(message),
    fitColumnWidth() {}, updateCell() {}, flushEditingCell() {}
  });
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

test("离开正在编辑的单元格时保存草稿并清除未读", () => {
  let saved = 0;
  let updated = 0;
  const unreadCells = ref({ "t1:2:0": true });
  const selectedCell = ref("A1");
  const interaction = useSheetInteraction({
    activeTopic: ref({}), activeTopicId: ref("t1"), topics: ref([]), activeRoomId: ref("r1"),
    lastOtherEdit: ref(null), latestOtherEditByRoom: {}, visibleRowCount: ref(15),
    locatedLatestCell: ref(""), selectedCell, editingCell: ref("t1:2:0"),
    cellLocks: ref({}), unreadCells, currentDisplayName: ref("小王"), hideMode: ref(false),
    officeIdentityReady: ref(true), cellKey: (row, column) => `t1:${row}:${column}`,
    selectTopic() {}, fitColumnWidth() {}, scheduleImageCellHide() {},
    flushEditingCell() { saved += 1; }, flushFixedCellWrites() {},
    syncCellLockBadges() { updated += 1; }, beginCellEdit() {}
  });
  const input = { tagName: "DIV", classList: { contains: () => true }, dataset: { officeUnreadKey: "t1:2:0" }, closest: () => null };
  interaction.handleFocusOut({ target: input });
  assert.equal(saved, 1);
  assert.equal(updated, 1);
  assert.deepEqual(unreadCells.value, {});
  assert.equal(input.dataset.officeUnreadKey, undefined);
  interaction.selectCell(2, 0);
  assert.equal(selectedCell.value, "A3");
});

test("工作表重置消息仅清理目标工作表草稿及未读", () => {
  const topic = { id: "t1", cells: [[], [], []], imported: true, cellStyles: { "0:0": {} } };
  const topics = ref([topic]);
  const drafts = { "t1:2:0": "a", "t2:2:0": "b" };
  const pending = { "t1:2:0": "a", "t2:2:0": "b" };
  const unread = ref({ "t1:2:0": true, "t2:2:0": true });
  const state = ref("保存中");
  const snapshots = [];
  const handler = useOfficeRealtimeSheets({
    topics, activeTopicId: ref("t1"), currentDisplayName: ref("小王"),
    columnWidths: ref([]), rowHeights: ref({}), drafts, pendingLocalValues: pending,
    unreadCells: unread, hideSelection: {}, saveState: state, isOwnEdit: () => false,
    selectTopic() {}, notifyOffice() {}, applyCellAuthor() {}, clearCellAuthor() {},
    applyLocalImageWidths() {}, notifySnapshotUpdate: (...args) => snapshots.push(args)
  });
  const replacement = { ...topic, rowHeights: { 2: 40 } };
  assert.equal(handler.handleRealtimeSheetMessage({ type: "sheet:initialized", topic: replacement, revision: 2 }), true);
  assert.equal(replacement.imported, undefined);
  assert.deepEqual(drafts, { "t2:2:0": "b" });
  assert.deepEqual(pending, { "t2:2:0": "b" });
  assert.deepEqual(unread.value, { "t2:2:0": true });
  assert.equal(state.value, "已同步");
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
  const notifications = [];
  const activity = useRoomActivity({
    officeIdentityReady: ref(true), rooms: ref([{ id: "r2", name: "另一房间" }]),
    activeRoomId: ref("r1"), roomHeaders: () => ({}), notifyOtherRoom: (item) => notifications.push(item)
  });
  const polling = activity.pollOtherRoomActivity();
  activity.invalidateRoomActivity();
  resolveResponse({ ok: true, json: async () => ({ attributes: { office: { latestEdit: { at: 1, topicId: "t1" } } } }) });
  await polling;
  assert.deepEqual(notifications, []);
});

test("实时单元格更新去重并保护本人未确认草稿", () => {
  const topic = { id: "t1", cells: [[], [], ["原值"]] };
  const unread = ref({});
  const pending = { "t1:2:0": "新草稿" };
  const drafts = { "t1:2:0": "新草稿" };
  const notified = new Map();
  const notices = [];
  let revision = 1;
  const handler = useRealtimeCellUpdates({
    activeRoomId: ref("r1"), activeTopicId: ref("t1"), topics: ref([topic]), editingCell: ref(null),
    unreadCells: unread, drafts, pendingLocalValues: pending, lastOtherEdit: ref(null), latestOtherEditByRoom: {},
    notifiedEdits: notified, lastCellUpdateRevisions: new Map(), getClientId: () => "user:1",
    getSnapshotRevision: () => revision, setSnapshotRevision: (value) => { revision = value; },
    isOwnEdit: (id) => id === "user:1", rememberEdit: (topicId, key, time) => notified.set(`${topicId}:${key}`, time),
    notifyOffice: (message) => notices.push(message), fitColumnWidth() {}, loadSnapshotForCurrentRoom() {}, selectTopic() {}
  });
  handler.handleCellUpdated({ topicId: "t1", row: 2, column: 0, value: "旧确认", clientId: "user:1", user: "自己", revision: 2 });
  assert.equal(topic.cells[2][0], "原值");
  assert.equal(pending["t1:2:0"], "新草稿");
  const incoming = { topicId: "t1", row: 2, column: 0, value: "他人编辑", clientId: "user:2", user: "其他人", revision: 3, editedAt: 100 };
  handler.handleCellUpdated(incoming);
  handler.handleCellUpdated(incoming);
  assert.equal(topic.cells[2][0], "他人编辑");
  assert.equal(notices.length, 1);
  assert.equal(unread.value["t1:2:0"], true);
});
