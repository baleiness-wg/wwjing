import test from "node:test";
import assert from "node:assert/strict";
import { createOfficeSession } from "../src/apps/office/composables/useOfficeSession.js";
import { useSheetVisibility } from "../src/apps/office/composables/useSheetVisibility.js";
import { useSheetActions } from "../src/apps/office/composables/useSheetActions.js";
import { useSheetLayout } from "../src/apps/office/composables/useSheetLayout.js";
import { useOfficeNotifications } from "../src/apps/office/composables/useOfficeNotifications.js";

const WS_OPEN = typeof WebSocket !== "undefined" ? WebSocket.OPEN : 1;

function connectSocket(session) {
  const messages = [];
  session.connection.socket.value = { readyState: WS_OPEN, send: (raw) => messages.push(JSON.parse(raw)) };
  return messages;
}

test("选择并隐藏单元格后可恢复，草稿优先显示", () => {
  const session = createOfficeSession();
  const topic = { id: "t1", cells: [[], [], ["原值"]], hiddenCells: {} };
  session.sheet.topics.value = [topic];
  session.sheet.activeTopicId.value = "t1";
  session.collab.drafts["t1:2:0"] = "草稿";
  const messages = connectSocket(session);
  const sheet = useSheetVisibility({ session });
  assert.equal(sheet.displayCellValue(2, 0), "草稿");
  sheet.toggleHideMode();
  sheet.toggleHiddenCell(2, 0);
  assert.equal(sheet.hideSelectionCount.value, 1);
  sheet.toggleEyeVisibility();
  assert.equal(sheet.displayCellValue(2, 0), "[已隐藏]");
  assert.equal(sheet.eyeActionLabel.value, "恢复已选择单元格");
  sheet.toggleEyeVisibility();
  assert.equal(sheet.displayCellValue(2, 0), "草稿");
  assert.deepEqual(messages.map((message) => message.type), ["cells:selection", "cells:hide", "cells:hide"]);
  assert.deepEqual(messages.slice(1).map((message) => message.hidden), [true, false]);
});

test("工作表重命名和初始化发送相应操作", async (t) => {
  const originalWindow = globalThis.window;
  t.after(() => { globalThis.window = originalWindow; });
  globalThis.window = { prompt: () => " 新名称 ", confirm: () => true };
  const topic = { id: "t1", name: "旧名称" };
  const session = createOfficeSession();
  session.sheet.topics.value = [topic];
  session.sheet.activeTopicId.value = "t1";
  const messages = connectSocket(session);
  const actions = useSheetActions({ session });
  actions.renameTopic(topic);
  await actions.clearCurrentSheet();
  assert.equal(topic.name, "新名称");
  assert.deepEqual(messages[0], { type: "topic:rename", topicId: "t1", name: "新名称" });
  assert.equal(messages[1].type, "sheet:initialize");
  assert.equal(messages[1].topicId, "t1");
  assert.equal(session.collab.saveState.value, "初始化中");
});

test("切换工作表同步页签、列、选区与导入样式", () => {
  const session = createOfficeSession();
  const first = { id: "t1", cells: [[], ["A"], []], rowHeights: { 2: 32 } };
  const second = { id: "t2", cells: [[], ["B", "C"], []], rowHeights: { 2: 40 } };
  session.sheet.topics.value = [first, second];
  session.sheet.roomAttributes.value = { office: { hideSelections: { t2: [{ row: 2, column: 0 }] } } };
  session.sheet.hideMode.value = true;
  let styled = 0;
  const { selectTopic } = useSheetActions({ session, applyImportedCellStyles: () => { styled += 1; } });
  selectTopic(second);
  assert.equal(session.sheet.activeTopicId.value, "t2");
  assert.equal(session.sheet.hideMode.value, false);
  assert.deepEqual(session.sheet.columns.value, ["B", "C"]);
  assert.deepEqual({ ...session.sheet.rowHeights.value }, { 2: 40 });
  assert.deepEqual({ ...session.sheet.hideSelection }, { "2:0": true });
  assert.equal(styled, 1);
  selectTopic({ id: "bad", cells: [] });
  assert.equal(session.sheet.activeTopicId.value, "t2");
});

test("调整列宽并在结束时广播，销毁时解除事件监听", (t) => {
  const originalWindow = globalThis.window;
  t.after(() => { globalThis.window = originalWindow; });
  const listeners = new Map();
  globalThis.window = {
    addEventListener: (type, handler) => listeners.set(type, handler),
    removeEventListener: (type) => listeners.delete(type),
    clearTimeout: () => {}
  };
  const session = createOfficeSession();
  const messages = connectSocket(session);
  const layout = useSheetLayout({ session });
  layout.beginResize(0, { preventDefault() {}, clientX: 100 });
  listeners.get("mousemove")({ clientX: 120 });
  listeners.get("mouseup")();
  assert.equal(session.sheet.columnWidths.value[0], 78);
  assert.deepEqual(messages, [{ type: "column:resize", index: 0, width: 78 }]);
  layout.disposeSheetLayout();
  assert.equal(listeners.size, 0);
});

test("当前用户编辑不通知，其他房间活动可清除提示", (t) => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  t.after(() => { globalThis.window = originalWindow; globalThis.document = originalDocument; });
  globalThis.window = { setTimeout: () => 1, clearTimeout() {}, clearInterval() {} };
  globalThis.document = { title: "Office", visibilityState: "visible", hasFocus: () => true };
  const session = createOfficeSession();
  session.room.activeRoomId.value = "r1";
  session.identity.officeClientId.value = "me";
  const notifications = useOfficeNotifications({ session, locateOfficeNotice() {} });
  notifications.notifyOffice({ clientId: "me", user: "自己" }, "编辑");
  assert.equal(notifications.officeMessage.value, "");
  notifications.notifyOtherRoom({ roomId: "r2", roomName: "房间二", user: "小王", topicId: "t1", row: 2, column: 0 });
  assert.equal(session.collab.roomUnreadCounts.r2, 1);
  assert.equal(session.collab.noticeTarget.value.roomId, "r2");
  assert.match(notifications.officeMessage.value, /房间二/);
  notifications.clearRoomNotifications();
  assert.equal(notifications.officeMessage.value, "");
  assert.equal(session.collab.noticeTarget.value, null);
  assert.equal(typeof notifications.disposeNotifications, "function");
  notifications.disposeNotifications();
});
