import test from "node:test";
import assert from "node:assert/strict";
import { createOfficeSession } from "../src/apps/office/composables/useOfficeSession.js";
import { useOfficeSync } from "../src/apps/office/composables/useOfficeSync.js";

function syncFixture(overrides = {}) {
  const session = createOfficeSession();
  session.room.activeRoomId.value = "r1";
  const calls = { notify: [], rooms: [], selected: [], hydrate: 0 };
  const sync = useOfficeSync({
    session,
    notifyOffice: (...args) => calls.notify.push(args),
    notifyOtherRoom: () => {},
    selectTopic: (topic) => { calls.selected.push(topic.id); session.sheet.activeTopicId.value = topic.id; },
    handleCellUpdated: () => {},
    handleRealtimeSheetMessage: () => {},
    hydrateImageAuthors: () => { calls.hydrate += 1; },
    applyLocalImageWidths: () => {},
    scheduleFitAllColumnWidths: () => {},
    fillVisibleSheet: () => {},
    rememberRoom: (room) => calls.rooms.push(room.id),
    locateLatestOtherEdit: () => {},
    resolveRoomConnectionFailure: () => {},
    ...overrides
  });
  return { session, sync, calls };
}

// 挂起 fetch，由测试主动决定快照响应何时返回。
function mockFetchPending(t) {
  const oldFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = oldFetch; });
  let resolveFetch;
  globalThis.fetch = () => new Promise((resolve) => { resolveFetch = resolve; });
  return (response) => resolveFetch(response);
}

test("远端手动调整列宽按绝对值生效，可以变宽也可以变窄", () => {
  const { session, sync } = syncFixture();
  session.sheet.columnWidths.value = [58, 58, 300, 58];
  sync.handleSocketMessage({ type: "column:resized", index: 2, width: 120 });
  assert.equal(session.sheet.columnWidths.value[2], 120);
  sync.handleSocketMessage({ type: "column:resized", index: 2, width: 240 });
  assert.equal(session.sheet.columnWidths.value[2], 240);
  sync.handleSocketMessage({ type: "column:resized", index: 2, width: 5 });
  assert.equal(session.sheet.columnWidths.value[2], 42);
});

test("连接代际：切换房间后旧房间的在途快照响应被丢弃", async (t) => {
  const resolveSnapshot = mockFetchPending(t);
  const { session, sync, calls } = syncFixture();
  session.sheet.topics.value = [{ id: "t1", cells: [[], [], ["原值"]] }];
  const loading = sync.loadSnapshotForCurrentRoom();
  session.connection.seq.room += 1;
  session.room.activeRoomId.value = "r2";
  resolveSnapshot({ ok: true, json: async () => ({ revision: 5, topics: [{ id: "t2", cells: [[], [], ["新房间"]] }], user: { id: "u" } }) });
  await loading;
  assert.equal(session.sheet.topics.value[0].cells[2][0], "原值");
  assert.deepEqual(calls.selected, []);
});

test("快照代际：内容变化消息使在途 HTTP 快照作废", async (t) => {
  const resolveSnapshot = mockFetchPending(t);
  const updates = [];
  const { session, sync } = syncFixture({ handleCellUpdated: (message) => updates.push(message) });
  session.sheet.topics.value = [{ id: "t1", cells: [[], [], ["原值"]] }];
  const before = session.connection.seq.snapshot;
  const loading = sync.loadSnapshotForCurrentRoom();
  assert.equal(session.connection.seq.snapshot, before + 1);
  sync.handleSocketMessage({ type: "cell:updated", topicId: "t1", row: 2, column: 0, value: "推送", revision: 3 });
  assert.equal(session.connection.seq.snapshot, before + 2);
  assert.equal(updates.length, 1);
  resolveSnapshot({ ok: true, json: async () => ({ revision: 4, topics: [{ id: "t1", cells: [[], [], ["旧快照"]] }], user: { id: "u" } }) });
  await loading;
  assert.equal(session.sheet.topics.value[0].cells[2][0], "原值");
});

test("修订号：旧修订号快照不会覆盖已应用状态", () => {
  const { session, sync } = syncFixture();
  sync.applySnapshot({ revision: 10, topics: [{ id: "t1", cells: [[], [], ["v10"]] }], user: { id: "u" } });
  assert.equal(session.sheet.topics.value[0].cells[2][0], "v10");
  assert.equal(session.connection.seq.revision, 10);
  sync.applySnapshot({ revision: 9, topics: [{ id: "t1", cells: [[], [], ["v9"]] }], user: { id: "u" } });
  assert.equal(session.sheet.topics.value[0].cells[2][0], "v10");
  assert.equal(session.connection.seq.revision, 10);
});

test("修订号：同一修订号的快照不重复替换工作表数据", () => {
  const { session, sync, calls } = syncFixture();
  sync.applySnapshot({ revision: 3, topics: [{ id: "t1", cells: [[], [], ["v3"]] }], user: { id: "u" } });
  const firstTopics = session.sheet.topics.value;
  const firstHydrate = calls.hydrate;
  sync.applySnapshot({ revision: 3, topics: [{ id: "t1", cells: [[], [], ["v3-重复"]] }], user: { id: "u" } });
  assert.equal(session.sheet.topics.value, firstTopics);
  assert.equal(calls.hydrate, firstHydrate);
});

test("WebSocket 快照消息忽略旧修订号并应用新修订号", () => {
  const { session, sync } = syncFixture();
  sync.applySnapshot({ revision: 5, topics: [{ id: "t1", cells: [[], [], ["v5"]] }], user: { id: "u" } });
  assert.equal(session.connection.runtime.roomSnapshotReady, true);
  const snapshotBefore = session.connection.seq.snapshot;
  sync.handleSocketMessage({ type: "snapshot", revision: 4, online: 2, members: [], topics: [{ id: "t1", cells: [[], [], ["v4"]] }], user: { id: "u" } });
  assert.equal(session.sheet.topics.value[0].cells[2][0], "v5");
  assert.equal(session.connection.onlineCount.value, 2);
  assert.equal(session.connection.seq.snapshot, snapshotBefore);
  sync.handleSocketMessage({ type: "snapshot", revision: 6, online: 3, members: [], topics: [{ id: "t1", cells: [[], [], ["v6"]] }], user: { id: "u" } });
  assert.equal(session.sheet.topics.value[0].cells[2][0], "v6");
  assert.equal(session.connection.seq.revision, 6);
  assert.equal(session.connection.seq.snapshot, snapshotBefore + 1);
});

test("应用快照时保留本地未确认草稿，服务端确认后清理待确认值", () => {
  const { session, sync } = syncFixture();
  session.identity.officeClientId.value = "user:1";
  session.collab.drafts["t1:2:0"] = "输入中";
  session.collab.pendingLocalValues["t1:2:1"] = "待确认";
  sync.applySnapshot({ revision: 2, topics: [{ id: "t1", cells: [[], [], ["旧值", "旧值"]] }], user: { id: "u" } });
  assert.deepEqual(session.sheet.topics.value[0].cells[2], ["输入中", "待确认"]);
  assert.equal(session.collab.pendingLocalValues["t1:2:1"], "待确认");
  sync.applySnapshot({
    revision: 3,
    topics: [{ id: "t1", cells: [[], [], ["服务端值", "待确认"]], cellAuthors: { "2:1": "小王" }, cellAuthorIds: { "2:1": "user:1" } }],
    user: { id: "u" }
  });
  assert.deepEqual(session.sheet.topics.value[0].cells[2], ["输入中", "待确认"]);
  assert.equal(session.collab.pendingLocalValues["t1:2:1"], undefined);
});

test("快照中其他用户的更新产生一次通知并把未读记到对应房间", () => {
  const { session, sync, calls } = syncFixture();
  sync.applySnapshot({
    revision: 1,
    topics: [{ id: "t1", cells: [[], [], ["旧值"]], cellAuthors: { "2:0": "小王" }, cellAuthorIds: { "2:0": "user:2" }, cellEditedAt: { "2:0": 100 } }],
    user: { id: "u" }
  });
  // 首次快照只建立基线，不产生通知
  assert.equal(calls.notify.length, 0);
  sync.applySnapshot({
    revision: 2,
    topics: [{ id: "t1", cells: [[], [], ["新值"]], cellAuthors: { "2:0": "小王" }, cellAuthorIds: { "2:0": "user:2" }, cellEditedAt: { "2:0": 200 } }],
    user: { id: "u" }
  });
  assert.equal(calls.notify.length, 1);
  assert.equal(calls.notify[0][0].user, "小王");
  assert.equal(calls.notify[0][1], "已完成编辑");
  assert.equal(session.collab.lastOtherEdit.value.roomId, "r1");
});

test("room:activity 消息交给跨房间通知，不进入实时工作表处理器", () => {
  const otherRooms = [];
  const sheetMessages = [];
  const { sync } = syncFixture({
    notifyOtherRoom: (message) => otherRooms.push(message),
    handleRealtimeSheetMessage: (message) => sheetMessages.push(message)
  });
  sync.handleSocketMessage({ type: "room:activity", roomId: "r9", kind: "chat", text: "你好" });
  assert.equal(otherRooms.length, 1);
  assert.equal(sheetMessages.length, 0);
  sync.handleSocketMessage({ type: "topic:created", topic: { id: "t2" } });
  assert.equal(sheetMessages.length, 1);
});

test("协议层失败通过失败通道上报，不直接触碰 UI", () => {
  const { session, sync } = syncFixture();
  const reported = [];
  session.failures.subscribe((failure) => reported.push(failure));
  sync.handleSocketMessage({ type: "cell:lock-rejected", key: "t1:2:0", user: "小王" });
  sync.handleSocketMessage({ type: "write:rate-limited", msg: "太快了" });
  assert.deepEqual(reported.map((item) => item.code), ["cell.lock-rejected", "write.rate-limited"]);
  assert.equal(reported[0].level, "warning");
  assert.equal(reported[0].message, "小王正在编辑此单元格");
  assert.equal(reported[1].message, "太快了");
});

test("快照恢复锁的显示名与归属身份，自己的锁不误判为他人", () => {
  const { session, sync } = syncFixture();
  session.identity.displayName.value = "新名字";
  session.identity.officeClientId.value = "user:1";
  session.collab.editingCell.value = "t1:2:0";
  sync.applySnapshot({
    revision: 1,
    topics: [{ id: "t1", cells: [[], [], ["值"]] }],
    locks: { "t1:2:0": "旧名字" },
    lockOwners: { "t1:2:0": "user:1" },
    user: { id: "u" }
  });
  assert.equal(session.collab.cellLocks.value["t1:2:0"], "旧名字");
  assert.equal(session.collab.lockOwners.value["t1:2:0"], "user:1");
  assert.equal(session.collab.isLockedByOther("t1:2:0"), false);
});

test("锁广播与拒绝消息携带身份 ID，同名他人持锁能被识别", () => {
  const { session, sync } = syncFixture();
  session.identity.displayName.value = "小明";
  session.identity.officeClientId.value = "user:1";
  sync.handleSocketMessage({ type: "cell:editing", key: "t1:2:0", user: "小明", clientId: "user:2" });
  assert.equal(session.collab.cellLocks.value["t1:2:0"], "小明");
  assert.equal(session.collab.lockOwners.value["t1:2:0"], "user:2");
  assert.equal(session.collab.isLockedByOther("t1:2:0"), true);

  session.collab.setLocalLock("t1:3:0");
  assert.equal(session.collab.isLockedByOther("t1:3:0"), false);
  sync.handleSocketMessage({ type: "cell:lock-rejected", key: "t1:3:0", user: "小李", clientId: "user:3" });
  assert.equal(session.collab.lockOwners.value["t1:3:0"], "user:3");
  assert.equal(session.collab.isLockedByOther("t1:3:0"), true);

  sync.handleSocketMessage({ type: "cell:unlock", key: "t1:3:0" });
  assert.equal(session.collab.cellLocks.value["t1:3:0"], undefined);
  assert.equal(session.collab.lockOwners.value["t1:3:0"], undefined);
  assert.equal(session.collab.isLockedByOther("t1:3:0"), false);
});
