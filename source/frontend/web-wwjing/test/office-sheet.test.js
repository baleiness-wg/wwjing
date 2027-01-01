import test from "node:test";
import assert from "node:assert/strict";
import { reactive, ref } from "vue";
import { useSheetVisibility } from "../src/apps/office/composables/useSheetVisibility.js";
import { useSheetActions } from "../src/apps/office/composables/useSheetActions.js";
import { useSheetLayout } from "../src/apps/office/composables/useSheetLayout.js";
import { useOfficeNotifications } from "../src/apps/office/composables/useOfficeNotifications.js";

test("选择并隐藏单元格后可恢复，草稿优先显示", () => {
  const topic = ref({ cells: [[], [], ["原值"]], hiddenCells: {} });
  const hideMode = ref(false);
  const selection = reactive({});
  const messages = [];
  const sheet = useSheetVisibility({
    activeTopic: topic, activeTopicId: ref("t1"), hideMode, hideSelection: selection,
    drafts: { "t1:2:0": "草稿" }, send: (message) => messages.push(message),
    cellKey: (row, column) => `t1:${row}:${column}`
  });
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
  const state = ref("已同步");
  const messages = [];
  const actions = useSheetActions({ topics: ref([topic]), activeTopic: ref(topic), activeTopicId: ref("t1"), saveState: state, send: (message) => messages.push(message) });
  actions.renameTopic(topic);
  await actions.clearCurrentSheet();
  assert.equal(topic.name, "新名称");
  assert.deepEqual(messages[0], { type: "topic:rename", topicId: "t1", name: "新名称" });
  assert.equal(messages[1].type, "sheet:initialize");
  assert.equal(messages[1].topicId, "t1");
  assert.equal(state.value, "初始化中");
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
  const messages = [];
  const layout = useSheetLayout({ columns: ref([]), topics: ref([]), imagesByCell: ref({}), sheetColumns: ref(["A"]), visibleRowCount: ref(15), send: (message) => messages.push(message), formatEditedAt: () => "" });
  layout.beginResize(0, { preventDefault() {}, clientX: 100 });
  listeners.get("mousemove")({ clientX: 120 });
  listeners.get("mouseup")();
  assert.equal(layout.columnWidths.value[0], 78);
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
  const target = ref(null);
  const unread = {};
  const pending = {};
  const notifications = useOfficeNotifications({ activeRoomId: ref("r1"), noticeTarget: target, roomUnreadCounts: unread, pendingNoticeByRoom: pending, isOwnEdit: (id) => id === "me", locateOfficeNotice() {} });
  notifications.notifyOffice({ clientId: "me", user: "自己" }, "编辑");
  assert.equal(notifications.officeMessage.value, "");
  notifications.notifyOtherRoom({ roomId: "r2", roomName: "房间二", user: "小王", topicId: "t1", row: 2, column: 0 });
  assert.equal(unread.r2, 1);
  assert.equal(target.value.roomId, "r2");
  assert.match(notifications.officeMessage.value, /房间二/);
  notifications.clearRoomNotifications();
  assert.equal(notifications.officeMessage.value, "");
  assert.equal(target.value, null);
});
