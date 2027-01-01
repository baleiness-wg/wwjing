import test from "node:test";
import assert from "node:assert/strict";
import { createOfficeSession } from "../src/apps/office/composables/useOfficeSession.js";
import { useRoomLifecycle } from "../src/apps/office/composables/useRoomLifecycle.js";
import { createFailureChannel } from "../src/apps/office/utils/failure-channel.js";

function stubLocalStorage(t) {
  const store = new Map();
  const original = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key) => store.has(key) ? store.get(key) : null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key)
  };
  t.after(() => { globalThis.localStorage = original; });
  return store;
}

function lifecycleFixture(t, overrides = {}) {
  const store = stubLocalStorage(t);
  const session = createOfficeSession();
  const calls = {
    connect: 0, cancel: 0, arm: [], clear: 0, invalidate: 0,
    flushEdit: 0, flushFixed: 0, clearNotices: 0, notices: []
  };
  const deps = {
    session,
    flushEditingCell: () => { calls.flushEdit += 1; },
    flushFixedCellWrites: () => { calls.flushFixed += 1; return []; },
    discardFixedCellWrites: () => {},
    resetImageState: () => {},
    flushFitColumns: () => {},
    locateLatestOtherEdit: () => {},
    notifications: {
      clearRoomNotifications: () => { calls.clearNotices += 1; },
      showOfficeMessage: (...args) => calls.notices.push(args),
      clearOfficeMessage: () => {},
      resumeNotifications: () => {}
    },
    sync: {
      applySnapshot: () => {},
      armSnapshotFallbackTimer: (roomId) => calls.arm.push(roomId),
      clearSnapshotFallbackTimer: () => { calls.clear += 1; },
      loadSnapshotForCurrentRoom: () => {}
    },
    socket: {
      connect: () => { calls.connect += 1; },
      cancelReconnect: () => { calls.cancel += 1; },
      scheduleReconnect: () => {}
    },
    catalog: {
      lookupRoomStatus: async () => "exists",
      removeExpiredRoom: () => {},
      saveRooms: () => {},
      rememberRoom: () => {}
    },
    identity: { initializeOfficeIdentity: () => {} },
    activity: { invalidateRoomActivity: () => { calls.invalidate += 1; } }
  };
  const lifecycle = useRoomLifecycle({ ...deps, ...overrides });
  return { session, lifecycle, calls, store };
}

test("activateRoom 递增连接代际、重置房间状态并开始连接", (t) => {
  const { session, lifecycle, calls, store } = lifecycleFixture(t);
  session.room.activeRoomId.value = "r1";
  session.connection.seq.room = 3;
  session.connection.seq.snapshot = 7;
  session.connection.seq.revision = 10;
  session.connection.seq.appliedTopicsRevision = 10;
  session.connection.runtime.roomSnapshotReady = true;
  session.connection.onlineCount.value = 5;
  session.collab.drafts["t1:2:0"] = "草稿";
  session.collab.pendingLocalValues["t1:2:0"] = "待确认";
  session.collab.editingCell.value = "t1:2:0";
  session.collab.cellLocks.value = { "t1:2:0": "小王" };
  session.sheet.topics.value = [{ id: "t1", cells: [[], [], ["x"]] }];
  session.sheet.activeTopicId.value = "t1";

  lifecycle.activateRoom("r2", "pw");

  assert.equal(session.connection.seq.room, 4);
  assert.equal(session.connection.seq.snapshot, 8);
  assert.equal(session.connection.seq.revision, null);
  assert.equal(session.connection.seq.appliedTopicsRevision, null);
  assert.equal(session.connection.runtime.roomSnapshotReady, false);
  assert.equal(session.room.activeRoomId.value, "r2");
  assert.equal(session.room.roomPassword.value, "pw");
  assert.deepEqual({ ...session.collab.drafts }, {});
  assert.equal(session.collab.editingCell.value, null);
  assert.deepEqual(session.collab.cellLocks.value, {});
  assert.deepEqual(session.sheet.topics.value, []);
  assert.equal(session.sheet.activeTopicId.value, "");
  assert.equal(session.collab.lastOtherEdit.value, null);
  assert.equal(session.connection.onlineCount.value, null);
  assert.equal(store.get("office_active_room"), "r2");
  assert.equal(store.get("office_room_password:r2"), "pw");
  assert.deepEqual(calls.arm, ["r2"]);
  assert.equal(calls.connect, 1);
  assert.equal(calls.invalidate, 1);
  assert.equal(calls.flushEdit, 1);
  assert.equal(calls.flushFixed, 1);
  assert.ok(calls.clear >= 1);
});

test("房间密码错误时恢复原房间并上报失败", async (t) => {
  const { session, lifecycle } = lifecycleFixture(t);
  session.room.activeRoomId.value = "r2";
  session.connection.runtime.previousRoomRef = { id: "r1", password: "old" };
  session.connection.seq.room = 2;
  const reported = [];
  session.failures.subscribe((failure) => reported.push(failure));

  await lifecycle.resolveRoomConnectionFailure("r2", 2);

  assert.equal(reported.length, 1);
  assert.deepEqual(
    { level: reported[0].level, code: reported[0].code },
    { level: "error", code: "room.password-wrong-back" }
  );
  assert.equal(session.room.activeRoomId.value, "r1");
  assert.equal(session.room.roomPassword.value, "old");
  assert.equal(session.connection.seq.room, 3);
});

test("过期的连接失败回调不会改变当前房间", async (t) => {
  const { session, lifecycle } = lifecycleFixture(t);
  session.room.activeRoomId.value = "r2";
  session.connection.seq.room = 5;
  const reported = [];
  session.failures.subscribe((failure) => reported.push(failure));

  await lifecycle.resolveRoomConnectionFailure("r2", 4);

  assert.equal(reported.length, 0);
  assert.equal(session.room.activeRoomId.value, "r2");
});

test("通知目标房间不在本地列表时通过失败通道提示", (t) => {
  const { session, lifecycle } = lifecycleFixture(t);
  session.collab.noticeTarget.value = { roomId: "r9", topicId: "t1", row: 2, column: 0 };
  const reported = [];
  session.failures.subscribe((failure) => reported.push(failure));

  lifecycle.locateOfficeNotice();

  assert.equal(reported.length, 1);
  assert.deepEqual(
    { level: reported[0].level, code: reported[0].code, message: reported[0].message },
    { level: "info", code: "notice.room-missing", message: "该房间不在当前列表中，请先搜索并进入" }
  );
});

test("enterRoom 对需要密码的房间先弹窗，已保存密码则直接进入", (t) => {
  const { session, lifecycle, calls, store } = lifecycleFixture(t);

  lifecycle.enterRoom({ id: "r1", name: "加密房间", protected: true });
  assert.equal(session.room.roomDialogVisible.value, true);
  assert.equal(session.room.pendingRoomId.value, "r1");
  assert.equal(calls.connect, 0);

  store.set("office_room_password:r2", "pw");
  lifecycle.enterRoom({ id: "r2", name: "已授权房间", protected: true });
  assert.equal(session.room.activeRoomId.value, "r2");
  assert.equal(calls.connect, 1);
});

test("forgetRoom 移除本地房间并在离开当前房间时重置状态", (t) => {
  const { session, lifecycle, calls } = lifecycleFixture(t);
  session.room.rooms.value = [{ id: "r1", name: "房间" }, { id: "r2", name: "二" }];
  session.room.activeRoomId.value = "r1";
  session.connection.seq.room = 1;
  session.sheet.topics.value = [{ id: "t1", cells: [[], [], ["x"]] }];

  lifecycle.forgetRoom(session.room.rooms.value[0]);

  assert.deepEqual(session.room.rooms.value.map((room) => room.id), ["r2"]);
  assert.equal(session.room.activeRoomId.value, "");
  assert.equal(session.connection.seq.room, 2);
  assert.deepEqual(session.sheet.topics.value, []);
  assert.equal(calls.flushEdit, 1);
  assert.equal(calls.flushFixed, 1);
});

test("失败通道只向订阅者转发并补齐默认级别", () => {
  const channel = createFailureChannel();
  const events = [];
  const off = channel.subscribe((event) => events.push(event));
  channel.report({ code: "x.y", message: "失败了" });
  channel.report({ level: "warning", code: "x.z", message: "注意" });
  off();
  channel.report({ code: "x.q", message: "不应收到" });
  assert.deepEqual(events, [
    { level: "error", code: "x.y", message: "失败了" },
    { level: "warning", code: "x.z", message: "注意" }
  ]);
});
