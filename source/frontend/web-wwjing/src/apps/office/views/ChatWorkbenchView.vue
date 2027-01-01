<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import OfficeRoomSidebar from "../components/OfficeRoomSidebar.vue";
import OfficeSheetTabs from "../components/OfficeSheetTabs.vue";
import OfficeSheetToolbar from "../components/OfficeSheetToolbar.vue";
import OfficeDialogs from "../components/OfficeDialogs.vue";
import OfficeLoginDialog from "../components/OfficeLoginDialog.vue";
import OfficeHeader from "../components/OfficeHeader.vue";
import OfficeRibbon from "../components/OfficeRibbon.vue";
import OfficeEmptyRoom from "../components/OfficeEmptyRoom.vue";
import OfficeRoomDialog from "../components/OfficeRoomDialog.vue";
import OfficeSheet from "../components/OfficeSheet.vue";
import { identifyOfficeDevice, officeDeviceLabel } from "../utils/device.js";
import { mergeSnapshotDrafts } from "../utils/merge-snapshot-drafts.js";
import { useOfficeIdentity } from "../composables/useOfficeIdentity.js";
import { createOfficeRoomState, useOfficeRooms } from "../composables/useOfficeRooms.js";
import { useOfficeRoomManagement } from "../composables/useOfficeRoomManagement.js";
import { useOfficeRoomCatalog } from "../composables/useOfficeRoomCatalog.js";
import { useSheetLayout } from "../composables/useSheetLayout.js";
import { useSheetActions } from "../composables/useSheetActions.js";
import { useSheetVisibility } from "../composables/useSheetVisibility.js";
import { useOfficeNotifications } from "../composables/useOfficeNotifications.js";
import { useOfficeImages } from "../composables/useOfficeImages.js";
import { useOfficeCellEditing } from "../composables/useOfficeCellEditing.js";
import { useOfficeSocket } from "../composables/useOfficeSocket.js";
import { useFixedCellWrites } from "../composables/useFixedCellWrites.js";
import { useSheetInteraction } from "../composables/useSheetInteraction.js";
import { useOfficeRealtimeSheets } from "../composables/useOfficeRealtimeSheets.js";
import { useSheetDom } from "../composables/useSheetDom.js";
import { useRoomActivity } from "../composables/useRoomActivity.js";
import { useRealtimeCellUpdates } from "../composables/useRealtimeCellUpdates.js";
import { officeUrl } from "../../../shared/api/services.js";

const columns = ref([]);
const topics = ref([]);
const {
  rooms, activeRoomId, pendingRoomId, roomListCollapsed, roomPassword,
  roomPasswordInput, roomDialogVisible, roomDialogMode, roomName,
  pendingRoom, roomActionLoading, roomEntrySequence
} = createOfficeRoomState();
const importFileInput = ref(null);

const officeHeaderName = () => encodeURIComponent(currentDisplayName.value);
const activeTopicId = ref("");
const roomAttributes = ref({});
const hideMode = ref(false);
const hideSelection = reactive({});
const lastOtherEdit = ref(null);
const latestOtherEditByRoom = reactive({});
const pendingNoticeByRoom = reactive({});
const noticeTarget = ref(null);
const user = ref({ name: "用户" });
const guestName = ref(localStorage.getItem("office_guest_name") || `游客${Math.floor(100000 + Math.random() * 900000)}`);
localStorage.setItem("office_guest_name", guestName.value);
let officeClientId = "";
const officeIdentityReady = ref(false);
const officeIdentityError = ref("");
let officeGuestIdentity = null;
const officeAccount = ref(null);
let officeSessionToken = "";
let officeDisposed = false;
const officeCredentialKey = "office_guest_identity_v1";
const officeSessionKey = "office_account_session_v1";
const officeResetKey = "office_guest_identity_reset_v1";
const displayName = ref(localStorage.getItem("office_display_name") || "");
const currentDisplayName = computed(() => officeAccount.value?.username || displayName.value || guestName.value);
const identityState = {
  guestName,
  officeIdentityReady,
  officeIdentityError,
  officeAccount,
  officeCredentialKey,
  officeSessionKey,
  officeResetKey
};
for (const key of ["officeGuestIdentity", "officeSessionToken", "officeClientId"]) {
  Object.defineProperty(identityState, key, {
    get: () => ({ officeGuestIdentity, officeSessionToken, officeClientId }[key]),
    set: (value) => {
      if (key === "officeGuestIdentity") officeGuestIdentity = value;
      if (key === "officeSessionToken") officeSessionToken = value;
      if (key === "officeClientId") officeClientId = value;
    }
  });
}
const { officeIdentityHeaders, initializeOfficeIdentity } = useOfficeIdentity({
  state: identityState,
  displayName,
  roomDialogVisible,
  callback: () => loadRooms(),
  onResetConnection: () => {
    roomConnectionSequence += 1;
    snapshotSequence += 1;
    cancelReconnect();
    socket.value?.close();
    socket.value = null;
  },
  isDisposed: () => officeDisposed
});

const selectedCell = ref("A1");
const locatedLatestCell = ref("");
const socket = ref(null);
const activeTopic = computed(() => topics.value.find((topic) => topic.id === activeTopicId.value));
const imagesByCell = computed(() => {
  const map = {};
  for (const topic of topics.value) {
    for (const image of topic.images || []) {
      const key = `${topic.id}:${image.row}:${image.column}`;
      (map[key] ||= []).push(image);
    }
  }
  return map;
});
const importedSheet = computed(() => Boolean(activeTopic.value?.imported));
const activeRoomName = computed(() => {
  const roomId = pendingRoomId.value || activeRoomId.value;
  return rooms.value.find((room) => room.id === roomId)?.name || "未进入房间";
});
const title = computed(() => activeTopic.value?.cells[0]?.[0] || "Book1");
const dataRows = computed(() => activeTopic.value?.cells?.slice(2) || []);
const visibleRowCount = ref(15);
const rows = computed(() => {
  const data = dataRows.value.slice(0, visibleRowCount.value);
  return [...data, ...Array.from({ length: Math.max(0, visibleRowCount.value - data.length) }, () => [])];
});
const sheetColumns = computed(() => Array.from(
  { length: Math.max(26, columns.value.length) },
  (_, index) => columns.value[index] || `列${String.fromCharCode(65 + index)}`
));
const editedTimeFormatter = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" });
const {
  columnWidths, rowHeights, beginResize, beginRowResize,
  fitColumnWidth, applyLocalImageWidths, scheduleFitAllColumnWidths, flushFitColumns,
  fillVisibleSheet, handleOfficeScroll, disposeSheetLayout
} = useSheetLayout({ columns, topics, imagesByCell, sheetColumns, visibleRowCount, send, formatEditedAt });
const sheetWidth = computed(() => 34 + sheetColumns.value.reduce((sum, _, index) => sum + (Number(columnWidths.value[index]) || 58), 0));
const statusText = computed(() => `${dataRows.value.length} 行 · ${columns.value.length} 列 · 实时协作`);
const displayConnectionText = computed(() => activeRoomId.value ? connectionText.value : "空闲");

const connectionText = ref("空闲");
const onlineCount = ref(null);
const onlineMembers = ref([]);
const officeDevice = identifyOfficeDevice(typeof navigator === "undefined" ? null : navigator);
const displayedOnlineMembers = computed(() => {
  const counts = new Map();
  const indices = new Map();
  onlineMembers.value.forEach((member) => counts.set(member.name, (counts.get(member.name) || 0) + 1));
  return onlineMembers.value.map((member) => {
    const index = (indices.get(member.name) || 0) + 1;
    indices.set(member.name, index);
    return { ...member, label: `${member.name}${counts.get(member.name) > 1 ? `（${index}）` : ""}${member.clientId && member.clientId === officeClientId ? "（我）" : ""}`, deviceLabel: officeDeviceLabel(member) };
  });
});
const editingCell = ref(null);
const editingOriginalValue = ref("");
const editingLockSent = ref(false);
const cellLocks = ref({});
const unreadCells = ref({});
const unreadCount = computed(() => Object.keys(unreadCells.value).length);
const roomUnreadCounts = reactive({});
const lastCellUpdateRevisions = new Map();
const drafts = reactive({});
const pendingLocalValues = reactive({});
const pendingUpdates = reactive({});
const pendingCellSaves = new Map();
const cellSaveVersions = new Map();
const failedCellSaves = new Set();
const saveState = ref("已同步");
let snapshotTimer;
let snapshotSequence = 0;
let lastSnapshotRevision = null;
let appliedTopicsRevision = null;
let roomConnectionSequence = 0;
const cancelledRoomEntries = new Set();
let snapshotInFlight = null;
let snapshotFallbackTimer = null;
let previousRoomRef = null;
let roomSnapshotReady = false;
let renameInFlight = false;

function send(message) {
  if (socket.value?.readyState === WebSocket.OPEN) socket.value.send(JSON.stringify(message));
}

function clearSnapshotFallbackTimer() {
  if (snapshotFallbackTimer !== null) window.clearTimeout(snapshotFallbackTimer);
  snapshotFallbackTimer = null;
}

function resetRoomState() {
  resetImageState();
  onlineCount.value = null;
  onlineMembers.value = [];
  Object.keys(drafts).forEach((key) => delete drafts[key]);
  Object.keys(pendingLocalValues).forEach((key) => delete pendingLocalValues[key]);
  Object.keys(pendingUpdates).forEach((key) => delete pendingUpdates[key]);
  Object.keys(unreadCells.value).forEach((key) => delete unreadCells.value[key]);
  lastCellUpdateRevisions.clear();
  failedCellSaves.clear();
  editingCell.value = null;
  editingOriginalValue.value = "";
  editingLockSent.value = false;
  cellLocks.value = {};
  topics.value = [];
  roomAttributes.value = {};
  activeTopicId.value = "";
  columns.value = [];
  visibleRowCount.value = 15;
  hideMode.value = false;
  Object.keys(hideSelection).forEach((key) => delete hideSelection[key]);
  lastOtherEdit.value = null;
}

function isOwnAuthor(author) {
  if (!author) return true;
  return author === currentDisplayName.value;
}

function isOwnEdit(clientId, author) {
  return clientId ? clientId === officeClientId : isOwnAuthor(author);
}

function roomHeaders(roomId, password) {
  return {
    Authorization: "",
    ...officeIdentityHeaders(),
    "X-Office-Room": roomId,
    "X-Office-Password": encodeURIComponent(password),
    "X-Office-Password-Encoding": "uri"
  };
}

const {
  officeMessage, notificationButtonText, configureOfficeNotifications,
  notifyOffice, notifyOtherRoom, showOfficeMessage, clearRoomNotifications, resumeNotifications
} = useOfficeNotifications({ activeRoomId, noticeTarget, roomUnreadCounts, pendingNoticeByRoom, isOwnEdit, locateOfficeNotice });

const { pollOtherRoomActivity, invalidateRoomActivity } = useRoomActivity({
  officeIdentityReady, rooms, activeRoomId, roomHeaders, notifyOtherRoom
});
const { applyImportedCellStyles, syncCellLockBadges } = useSheetDom({
  activeTopic, activeTopicId, cellLocks, unreadCells, currentDisplayName, isOwnAuthor
});

function locateOfficeNotice() {
  const target = noticeTarget.value;
  if (!target) return;
  if (target.roomId !== activeRoomId.value) {
    const room = rooms.value.find((item) => item.id === target.roomId);
    if (!room) return ElMessage.info("该房间不在当前列表中，请先搜索并进入");
    const password = localStorage.getItem(`office_room_password:${room.id}`) || "";
    pendingNoticeByRoom[room.id] = target;
    enterRoom(room);
    return;
  }
  lastOtherEdit.value = target;
  latestOtherEditByRoom[activeRoomId.value] = target;
  locateLatestOtherEdit();
  roomUnreadCounts[activeRoomId.value] = 0;
  delete pendingNoticeByRoom[activeRoomId.value];
  officeMessage.value = "";
}

function resumeOffice() {
  if (document.visibilityState !== "visible") return;
  resumeNotifications();
  if (!officeIdentityReady.value || !activeRoomId.value) return;
  loadSnapshotForCurrentRoom();
  if (!socket.value || socket.value.readyState === WebSocket.CLOSED || socket.value.readyState === WebSocket.CLOSING) {
    cancelReconnect();
    connect();
  }
}

const notifiedEdits = new Map();
function rememberEdit(topicId, key, editedAt) {
  if (editedAt) notifiedEdits.set(`${topicId}:${key}`, editedAt);
}

function notifySnapshotUpdate(snapshot, suppress = false) {
  const baseline = lastSnapshotRevision === null || suppress;
  if (!baseline && Number.isFinite(snapshot.revision) && snapshot.revision <= lastSnapshotRevision) return;
  if (suppress) notifiedEdits.clear();
  let latest = null;
  for (const topic of snapshot.topics || []) {
    for (const [key, editedAt] of Object.entries(topic.cellEditedAt || {})) {
      const eventKey = `${topic.id}:${key}`;
      const previous = notifiedEdits.get(eventKey);
      const author = topic.cellAuthors?.[key];
      const clientId = topic.cellAuthorIds?.[key];
      if (!baseline && previous !== editedAt && !isOwnEdit(clientId, author) && (!latest || Number(editedAt) > Number(latest.editedAt))) latest = { author, clientId, editedAt, topicId: topic.id, row: Number(key.split(":")[0]), column: Number(key.split(":")[1]) };
      rememberEdit(topic.id, key, editedAt);
    }
  }
  lastSnapshotRevision = snapshot.revision ?? 0;
  if (latest) {
    lastOtherEdit.value = { ...latest, roomId: activeRoomId.value };
    latestOtherEditByRoom[activeRoomId.value] = lastOtherEdit.value;
    notifyOffice({ user: latest.author, clientId: latest.clientId }, "已完成编辑");
  }
}

function updateLockFallback(row, column, locked, topicId = activeTopicId.value, roomId = activeRoomId.value, password = roomPassword.value) {
  return fetch(officeUrl("/api/office/lock"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...roomHeaders(roomId, password),
      "X-Office-Display-Name": officeHeaderName(),
    },
    body: JSON.stringify({ topicId, row, column, locked })
  }).catch(() => {});
}

function cellKey(row, column) {
  return `${activeTopicId.value}:${row}:${column}`;
}

async function updateCellFallback(topicId, row, column, value, roomId = activeRoomId.value, password = roomPassword.value) {
  const response = await fetch(officeUrl("/api/office/cell"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...roomHeaders(roomId, password),
      "X-Office-Display-Name": officeHeaderName()
    },
    body: JSON.stringify({ topicId, row, column, value })
  }).catch(() => null);
  return Boolean(response?.ok);
}

function selectTopic(topic) {
  if (!topic || !Array.isArray(topic.cells) || topic.cells.length < 3) return;
  activeTopicId.value = topic.id;
  hideMode.value = false;
  Object.keys(hideSelection).forEach((key) => delete hideSelection[key]);
  const savedSelection = roomAttributes.value?.office?.hideSelections?.[topic.id] || [];
  savedSelection.forEach((cell) => { hideSelection[`${cell.row}:${cell.column}`] = true; });
  columns.value = topic.cells[1] || [];
  if (topic.rowHeights) rowHeights.value = topic.rowHeights;
  applyImportedCellStyles();
}

async function loadSnapshotForCurrentRoom() {
  if (!activeRoomId.value) return;
  if (snapshotInFlight?.roomId === activeRoomId.value && snapshotInFlight.sequence === snapshotSequence) return snapshotInFlight.promise;
  const sequence = ++snapshotSequence;
  const connectionSequence = roomConnectionSequence;
  const snapshotWasReady = roomSnapshotReady;
  const roomId = activeRoomId.value;
  const promise = (async () => {
    const response = await fetch(officeUrl("/api/office/snapshot"), {
      cache: "no-store",
      headers: roomHeaders(roomId, roomPassword.value)
    }).catch(() => null);
    if (response?.status === 403 && !roomSnapshotReady && roomId === activeRoomId.value) {
      resolveRoomConnectionFailure(roomId, connectionSequence);
      return;
    }
    if (!response?.ok || sequence !== snapshotSequence || roomId !== activeRoomId.value || connectionSequence !== roomConnectionSequence) return;
    const snapshot = await response.json().catch(() => null);
    if (!snapshot || sequence !== snapshotSequence || roomId !== activeRoomId.value || connectionSequence !== roomConnectionSequence || (!snapshotWasReady && roomSnapshotReady)) return;
    applySnapshot(snapshot);
  })();
  snapshotInFlight = { roomId, sequence, promise };
  try { await promise; } finally {
    if (snapshotInFlight?.promise === promise) snapshotInFlight = null;
  }
}

function applySnapshot(snapshot) {
  if (Number.isFinite(snapshot.revision) && lastSnapshotRevision !== null && snapshot.revision < lastSnapshotRevision) return;
  clearSnapshotFallbackTimer();
  if (snapshot.room?.id === activeRoomId.value) rememberRoom(snapshot.room);
  notifySnapshotUpdate(snapshot);
  mergeSnapshotDrafts({ snapshot, topics: topics.value, drafts, pendingLocalValues, failedCellSaves, clientId: officeClientId });
  if (!snapshot.topics?.[0]?.cells?.length) {
    ElMessage.error("房间没有可用表格数据");
    return;
  }
  for (const [key, pending] of fixedCellWriteTimers) {
    const topic = snapshot.topics.find((item) => item.id === pending.topicId);
    if (topic) {
      (topic.cellAuthors ||= {})[`${pending.row}:${pending.column}`] = currentDisplayName.value;
      (topic.cellAuthorIds ||= {})[`${pending.row}:${pending.column}`] = officeClientId;
    }
  }
  const initialSnapshot = !roomSnapshotReady;
  roomSnapshotReady = true;
  user.value = { ...snapshot.user, name: currentDisplayName.value };
  if (snapshot.type === "snapshot" && socket.value?.readyState === WebSocket.OPEN) connectionText.value = "已连接";
  const revision = Number.isFinite(snapshot.revision) ? snapshot.revision : null;
  // 用 revision 判断是否需要替换工作表，避免对大体积单元格和图片数据做 JSON 字符串比较。
  const topicsChanged = initialSnapshot || revision === null || revision !== appliedTopicsRevision;
  if (topicsChanged) {
    topics.value = snapshot.topics;
    appliedTopicsRevision = revision;
    hydrateImageAuthors();
  }
  roomAttributes.value = snapshot.attributes || {};
  const persistedLatestEdit = roomAttributes.value?.office?.latestEdit;
  if (persistedLatestEdit?.topicId && Number.isInteger(persistedLatestEdit.row) && Number.isInteger(persistedLatestEdit.column)) {
    lastOtherEdit.value = { ...persistedLatestEdit, roomId: activeRoomId.value };
    latestOtherEditByRoom[activeRoomId.value] = lastOtherEdit.value;
  }
  const savedSelection = roomAttributes.value?.office?.hideSelections?.[activeTopicId.value] || [];
  Object.keys(hideSelection).forEach((key) => delete hideSelection[key]);
  savedSelection.forEach((cell) => { hideSelection[`${cell.row}:${cell.column}`] = true; });
  const locks = snapshot.locks || {};
  if (JSON.stringify(cellLocks.value) !== JSON.stringify(locks)) cellLocks.value = locks;
  if (editingCell.value) cellLocks.value[editingCell.value] = currentDisplayName.value;
  if (snapshot.columnWidths && JSON.stringify(columnWidths.value) !== JSON.stringify(snapshot.columnWidths)) columnWidths.value = snapshot.columnWidths;
  applyLocalImageWidths();
  const selectedTopic = topics.value.find((topic) => topic.id === activeTopicId.value);
  const pendingNotice = pendingNoticeByRoom[activeRoomId.value];
  const noticeTopic = pendingNotice && topics.value.find((topic) => topic.id === pendingNotice.topicId);
  const defaultTopic = topics.value[topics.value.length - 1];
  const topicToSelect = noticeTopic || (initialSnapshot ? defaultTopic : selectedTopic) || defaultTopic;
  if (topicsChanged && topicToSelect) selectTopic(topicToSelect);
  if (initialSnapshot && pendingNotice?.roomId === activeRoomId.value) {
    lastOtherEdit.value = pendingNotice;
    latestOtherEditByRoom[activeRoomId.value] = pendingNotice;
    nextTick(() => {
      locateLatestOtherEdit();
      delete pendingNoticeByRoom[activeRoomId.value];
      roomUnreadCounts[activeRoomId.value] = 0;
    });
  }
  if (initialSnapshot && selectedTopic && !selectedTopic.imported) scheduleFitAllColumnWidths(false);
  if (initialSnapshot) {
    clearSnapshotFallbackTimer();
    previousRoomRef = null;
    perfMark("snapshot");
    fillVisibleSheet();
  }
}

function handleSocketMessage(message) {
    if (message.type === "snapshot" || message.type === "presence") {
      const count = message.type === "snapshot" ? message.online : message.count;
      if (Number.isInteger(count) && count >= 0) onlineCount.value = Math.max(1, count);
      else if (message.type === "snapshot" && onlineCount.value === null) onlineCount.value = 1;
      onlineMembers.value = Array.isArray(message.members) ? message.members.filter((member) => typeof member?.name === "string" && typeof member?.clientId === "string") : [];
    }
    if (message.type === "room:activity") {
      notifyOtherRoom(message);
      return;
    }
    if (["cell:updated", "cell:draft", "sheet:initialized", "sheet:replaced", "topic:created", "topic:renamed", "topic:deleted", "cells:hidden", "user:renamed", "image:added", "image:removed"].includes(message.type)) snapshotSequence += 1;
    if (message.type === "snapshot") {
      if (renameInFlight) return;
      syncPendingRename();
      if (roomSnapshotReady && Number.isFinite(message.revision) && Number.isFinite(lastSnapshotRevision) && message.revision < lastSnapshotRevision) return;
      if (roomSnapshotReady) snapshotSequence += 1;
      applySnapshot(message);
    } else if (message.type === "cell:unlock") {
      delete cellLocks.value[message.key];
    } else if (message.type === "column:resized") {
      columnWidths.value[message.index] = Math.max(Number(columnWidths.value[message.index]) || 58, Number(message.width) || 58);
      applyLocalImageWidths();
    } else if (message.type === "cell:editing" || message.type === "cell:editing-end") {
      if (message.type === "cell:editing") cellLocks.value[message.key] = message.user;
      else delete cellLocks.value[message.key];
    } else if (message.type === "cell:lock-rejected") {
      if (editingCell.value === message.key) editingCell.value = null;
      ElMessage.warning(`${message.user || "其他用户"}正在编辑此单元格`);
    } else if (message.type === "cell:update:ack") {
      if (message.latestEdit?.topicId) {
        lastOtherEdit.value = { ...message.latestEdit, roomId: activeRoomId.value };
        latestOtherEditByRoom[activeRoomId.value] = lastOtherEdit.value;
      }
      if (pendingUpdates[message.requestId]) delete pendingUpdates[message.requestId];
      if (!pendingCellSaves.size && !failedCellSaves.size) saveState.value = "已同步";
    } else if (message.type === "user:rename:ack") {
      const pending = JSON.parse(localStorage.getItem("office_pending_renames") || "[]");
      if (pending[0]?.oldName === message.oldName && pending[0]?.name === message.name) pending.shift();
      localStorage.setItem("office_pending_renames", JSON.stringify(pending));
      renameInFlight = false;
    } else if (message.type === "cell:update:rejected") {
      if (pendingUpdates[message.requestId]) delete pendingUpdates[message.requestId];
      saveState.value = "保存失败";
      ElMessage.error(`${message.user || "其他用户"}已占用此单元格，内容未覆盖`);
    } else if (message.type === "write:rate-limited") {
      saveState.value = "操作过于频繁";
      ElMessage.warning(message.msg || "操作过于频繁，请稍后重试");
    } else if (message.type === "office:save-error") {
      saveState.value = "保存失败";
      renameInFlight = false;
      if (message.requestId) delete pendingUpdates[message.requestId];
      ElMessage.error(message.msg || "房间保存失败，请稍后重试");
    } else if (message.type === "cell:draft") {
      const topic = topics.value.find((item) => item.id === message.topicId);
      if (!topic || editingCell.value === `${message.topicId}:${message.row}:${message.column}`) return;
      topic.cells[message.row] ||= [];
      topic.cells[message.row][message.column] = message.value;
    } else if (message.type === "cell:updated") {
      handleCellUpdated(message);
    } else handleRealtimeSheetMessage(message);
}

const { connect, cancelReconnect, scheduleReconnect } = useOfficeSocket({
  socket, activeRoomId, roomPassword, currentDisplayName, officeDevice,
  connectionText, onlineCount, onlineMembers, officeIdentityReady, officeIdentityError,
  rooms, pendingRoom, cancelledRoomEntries,
  getIdentity: () => ({ guest: officeGuestIdentity, sessionToken: officeSessionToken }),
  getConnectionSequence: () => roomConnectionSequence,
  isIdentityTransition: () => officeIdentityTransition,
  resetRename: () => { renameInFlight = false; },
  resolveRoomConnectionFailure, clearSnapshotFallbackTimer, loadSnapshotForCurrentRoom,
  onMessage: handleSocketMessage
});

const { beginCellEdit, updateCell, flushEditingCell } = useOfficeCellEditing({
  activeTopic, activeTopicId, activeRoomId, roomPassword, currentDisplayName,
  editingCell, editingOriginalValue, editingLockSent, cellLocks, unreadCells,
  drafts, pendingLocalValues, pendingUpdates, pendingCellSaves, cellSaveVersions,
  failedCellSaves, saveState, notifiedEdits, cellKey, send, rememberEdit,
  getClientId: () => officeClientId, getConnectionSequence: () => roomConnectionSequence,
  updateCellFallback, updateLockFallback, fitColumnWidth
});
const {
  imagePreviewUrl, resetImageState, applyCellAuthor, clearCellAuthor, hydrateImageAuthors,
  vCellEditor, scheduleImageCellHide, handleCellEditorInput, handleCellEditorKeydown,
  handleCellEditorPaste, handleCellEditorDblClick, handleCellEditorTouchEnd
} = useOfficeImages({
  topics, activeTopic, activeTopicId, activeRoomId, roomPassword, imagesByCell,
  cellLocks, currentDisplayName, hideSelection, roomHeaders, officeHeaderName,
  cellKey, send, fitColumnWidth, updateCell, flushEditingCell
});
const { handleRealtimeSheetMessage } = useOfficeRealtimeSheets({
  topics, activeTopicId, currentDisplayName, columnWidths, rowHeights, drafts,
  pendingLocalValues, unreadCells, hideSelection, saveState, isOwnEdit,
  selectTopic, notifyOffice, applyCellAuthor, clearCellAuthor,
  applyLocalImageWidths, notifySnapshotUpdate
});
const { handleCellUpdated } = useRealtimeCellUpdates({
  activeRoomId, activeTopicId, topics, editingCell, unreadCells, drafts, pendingLocalValues,
  lastOtherEdit, latestOtherEditByRoom, notifiedEdits, lastCellUpdateRevisions,
  getClientId: () => officeClientId, getSnapshotRevision: () => lastSnapshotRevision,
  setSnapshotRevision: (revision) => { lastSnapshotRevision = revision; },
  isOwnEdit, rememberEdit, notifyOffice, fitColumnWidth, loadSnapshotForCurrentRoom, selectTopic
});

const {
  isCellHidden, toggleHideMode, hideSelectionCount, eyeActionIcon, eyeActionLabel,
  toggleHiddenCell, toggleEyeVisibility, displayCellValue
} = useSheetVisibility({ activeTopic, activeTopicId, hideMode, hideSelection, drafts, send, cellKey });

const { fixedCellWriteTimers, fixedCellSaves, flushFixedCellWrites, discardFixedCellWrites, updateTitle, updateHeader } = useFixedCellWrites({
  activeRoomId, activeTopicId, activeTopic, columns, currentDisplayName, pendingLocalValues,
  getClientId: () => officeClientId, send, updateCellFallback, scheduleFitAllColumnWidths
});
const {
  locateLatestOtherEdit, handleCellClick, selectCell, handleOfficePointerDown,
  handleOfficeWindowBlur, handleFocusIn, handleFocusOut
} = useSheetInteraction({
  activeTopic, activeTopicId, topics, activeRoomId, lastOtherEdit, latestOtherEditByRoom,
  visibleRowCount, locatedLatestCell, selectedCell, editingCell, cellLocks, unreadCells,
  currentDisplayName, hideMode, officeIdentityReady, cellKey, selectTopic, fitColumnWidth,
  scheduleImageCellHide, flushEditingCell, flushFixedCellWrites, syncCellLockBadges, beginCellEdit
});

function cellAuthor(rowIndex, cellIndex) {
  const key = `${rowIndex + 2}:${cellIndex}`;
  return activeTopic.value?.cellAuthors?.[key] || "";
}

function cellEditedAt(rowIndex, cellIndex) {
  return activeTopic.value?.cellEditedAt?.[`${rowIndex + 2}:${cellIndex}`] || null;
}

function formatEditedAt(value) {
  return value ? editedTimeFormatter.format(new Date(value)) : "";
}

function fixedCellAuthor(rowIndex, cellIndex) {
  const key = `${rowIndex}:${cellIndex}`;
  return activeTopic.value?.cellAuthors?.[key] || "";
}

function cellEditor(row, column) {
  const editor = cellLocks.value[cellKey(row, column)];
  return editor && editor !== currentDisplayName.value ? editor : "";
}

const { addTopic, renameTopic, deleteTopic, importExcel, clearCurrentSheet } = useSheetActions({
  topics, activeTopic, activeTopicId, saveState, send
});

const { fetchRoomByName, lookupRoomStatus, removeExpiredRoom, saveRooms, rememberRoom, loadRooms } = useOfficeRoomCatalog({
  rooms, activeRoomId, roomPassword, pendingRoomId, pendingRoom,
  roomDialogMode, roomDialogVisible, roomPasswordInput, roomEntrySequence,
  officeAccount, officeIdentityReady, connectionText, officeIdentityHeaders,
  activateRoom, forgetRoom
});

async function resolveRoomConnectionFailure(roomId, sequence) {
  const room = rooms.value.find((item) => item.id === roomId) || (pendingRoom.value?.id === roomId ? pendingRoom.value : null);
  const status = await lookupRoomStatus(room);
  if (sequence !== roomConnectionSequence || roomId !== activeRoomId.value || cancelledRoomEntries.has(roomId)) return;
  if (status === "missing") {
    removeExpiredRoom(room);
    ElMessage.warning("房间已失效，已从本地列表移除");
    return;
  }
  if (status === "unknown") {
    connectionText.value = "连接失败";
    ElMessage.error("无法确认房间状态，请检查网络后重试");
    scheduleReconnect();
    return;
  }
  localStorage.removeItem(`office_room_password:${roomId}`);
  const previous = previousRoomRef;
  previousRoomRef = null;
  if (previous?.id && previous.id !== roomId) {
    ElMessage.error("房间密码错误，已返回原房间");
    activateRoom(previous.id, previous.password);
    return;
  }
  pendingRoomId.value = roomId;
  pendingRoom.value = room;
  roomPasswordInput.value = "";
  roomDialogMode.value = "enter";
  roomDialogVisible.value = true;
  ElMessage.error("房间密码错误，无法进入");
}

function forgetRoom(room, { discardChanges = false } = {}) {
  rooms.value = rooms.value.filter((item) => item.id !== room.id);
  saveRooms();
  localStorage.removeItem(`office_room_password:${room.id}`);
  if (activeRoomId.value !== room.id) return;
  if (!discardChanges) {
    flushEditingCell();
    flushFixedCellWrites();
  } else {
    discardFixedCellWrites();
  }
  roomConnectionSequence += 1;
  snapshotSequence += 1;
  cancelReconnect();
  clearSnapshotFallbackTimer();
  socket.value?.close();
  socket.value = null;
  localStorage.removeItem("office_active_room");
  activeRoomId.value = "";
  roomPassword.value = "";
  resetRoomState();
}

const {
  roomPasswordDialogVisible, roomPasswordLoading, roomPasswordForm,
  changeRoomPassword, submitRoomPasswordChange, changeRoomName, deleteRoom
} = useOfficeRoomManagement({
  rooms, activeRoomId, roomPassword, pendingRoom, roomActionLoading,
  officeIdentityHeaders, saveRooms, forgetRoom, lookupRoomStatus,
  removeExpiredRoom, showOfficeMessage
});

function perfMark(name) {
  if (typeof performance !== "undefined" && performance.mark) performance.mark(`office:${name}`);
}

function activateRoom(roomId, password, snapshot = null) {
  flushEditingCell();
  flushFixedCellWrites();
  roomConnectionSequence += 1;
  invalidateRoomActivity();
  cancelledRoomEntries.delete(roomId);
  renameInFlight = false;
  cancelReconnect();
  clearSnapshotFallbackTimer();
  flushFitColumns();
  lastSnapshotRevision = null;
  appliedTopicsRevision = null;
  notifiedEdits.clear();
  roomSnapshotReady = false;
  connectionText.value = "连接中";
  activeRoomId.value = roomId;
  pendingRoomId.value = "";
  pendingRoom.value = null;
  roomPassword.value = password;
  clearRoomNotifications();
  localStorage.setItem("office_active_room", roomId);
  localStorage.setItem(`office_room_password:${roomId}`, password);
  snapshotSequence += 1;
  resetRoomState();
  socket.value?.close();
  socket.value = null;
  perfMark("enter");
  if (snapshot) {
    applySnapshot(snapshot);
  } else {
    // WS 快照优先；2 秒内未收到再用 HTTP 快照兜底。
    snapshotFallbackTimer = window.setTimeout(() => {
      snapshotFallbackTimer = null;
      if (!roomSnapshotReady && activeRoomId.value === roomId) loadSnapshotForCurrentRoom();
    }, 2000);
  }
  connect();
}

function startRoomSwitch(roomId, password) {
  previousRoomRef = activeRoomId.value && activeRoomId.value !== roomId
    ? { id: activeRoomId.value, password: roomPassword.value }
    : null;
  rememberRoom(pendingRoom.value?.id === roomId ? pendingRoom.value : rooms.value.find((room) => room.id === roomId));
  roomDialogVisible.value = false;
  activateRoom(roomId, password);
}

async function enterRoom(room) {
  if (!room?.id) return;
  if (room.id === activeRoomId.value && !pendingRoomId.value) return;
  cancelledRoomEntries.delete(room.id);
  roomEntrySequence.value += 1;
  // 立即标记为选中/进入中，不等待网络；可随时改点其他房间。
  pendingRoomId.value = room.id;
  pendingRoom.value = room;
  const password = localStorage.getItem(`office_room_password:${room.id}`) || "";
  if (password || !room.protected) {
    startRoomSwitch(room.id, password);
    return;
  }
  roomPasswordInput.value = "";
  roomDialogMode.value = "enter";
  roomDialogVisible.value = true;
}

const { beginCreateRoom, openRoomSearch, searchRoom, createRoom, confirmEnterRoom, handleRoomDialogClosed } = useOfficeRooms({
  officeIdentityReady, pendingRoom, pendingRoomId, activeRoomId,
  roomDialogMode, roomDialogVisible, roomName, roomPasswordInput,
  roomActionLoading, roomEntrySequence, fetchRoomByName,
  officeIdentityHeaders, startRoomSwitch
});

function logout() {
  onlineCount.value = null;
  onlineMembers.value = [];
  socket.value?.close();
  window.clearInterval(snapshotTimer);
  connectionText.value = "空闲";
}

function renameGuest() {
  if (officeAccount.value) return;
  const next = window.prompt("修改昵称", currentDisplayName.value)?.trim();
  if (!next || next.slice(0, 40) === currentDisplayName.value) return;
  const oldName = currentDisplayName.value;
  displayName.value = next.slice(0, 40);
  localStorage.setItem("office_display_name", displayName.value);
  const pending = JSON.parse(localStorage.getItem("office_pending_renames") || "[]");
  pending.push({ oldName, name: displayName.value });
  localStorage.setItem("office_pending_renames", JSON.stringify(pending));
  syncPendingRename();
  user.value = { ...user.value, name: displayName.value };
}

const officeLoginLoading = ref(false);
const officeLoginDialogVisible = ref(false);
let officeIdentityTransition = false;
function beginOfficeLogin() {
  officeLoginDialogVisible.value = true;
}

function handleOfficeLoggedIn({ user: account, accessToken, sessionToken }) {
  officeAccount.value = {
    id: `user:${account.id}`,
    username: account.username,
    type: 'user'
  };
  officeSessionToken = sessionToken;
  officeGuestIdentity = null;
  officeClientId = `user:${account.id}`;
  localStorage.setItem('wwjing_token', accessToken);
  localStorage.setItem('wwjing_user', JSON.stringify(account));
  localStorage.setItem(officeSessionKey, JSON.stringify({ token: sessionToken }));
  localStorage.setItem('office_room_list_owner_v1', `user:${account.id}`);
  localStorage.removeItem(officeCredentialKey);
  roomConnectionSequence += 1;
  snapshotSequence += 1;
  socket.value?.close();
  socket.value = null;
  initializeOfficeIdentity();
}

async function logoutOfficeAccount() {
  if (!officeSessionToken || officeLoginLoading.value) return;
  officeLoginLoading.value = true;
  try {
    await flushEditingCell();
    const fixedSaves = flushFixedCellWrites();
    await Promise.all([...pendingCellSaves.values()]);
    if ((await Promise.all([...fixedCellSaves, ...fixedSaves])).some((saved) => !saved)) return ElMessage.error("表头保存失败，请重试后退出");
    if (failedCellSaves.size) return ElMessage.error("请先重试保存失败的单元格");
    officeIdentityTransition = true;
  const response = await fetch(officeUrl("/api/office/logout"), { method: "POST", headers: officeIdentityHeaders() });
    const identity = await response.json().catch(() => ({}));
    if (!response.ok || !identity.id || !identity.credential) return ElMessage.error(identity.msg || "退出失败");
    localStorage.setItem(officeCredentialKey, JSON.stringify(identity));
    localStorage.removeItem(officeSessionKey);
    officeSessionToken = "";
    officeAccount.value = null;
    officeGuestIdentity = identity;
    officeClientId = identity.id;
    guestName.value = `游客${identity.id.slice(0, 8)}`;
    localStorage.setItem("office_guest_name", guestName.value);
    localStorage.removeItem("office_pending_renames");
    localStorage.removeItem("office_display_name");
    localStorage.setItem("office_room_list_owner_v1", identity.id);
    displayName.value = "";
    if (activeRoomId.value) activateRoom(activeRoomId.value, roomPassword.value);
    showOfficeMessage("", "已退出登录，已创建新游客身份");
  } catch { ElMessage.error("退出失败，请检查网络后重试"); }
  finally { officeIdentityTransition = false; officeLoginLoading.value = false; }
}

function syncPendingRename() {
  if (officeAccount.value) return;
  if (socket.value?.readyState !== WebSocket.OPEN || renameInFlight) return;
  const pending = JSON.parse(localStorage.getItem("office_pending_renames") || "[]");
  if (pending.length) {
    renameInFlight = true;
    send({ type: "user:rename", ...pending[0] });
  }
}

onMounted(() => {
  document.addEventListener("scroll", handleOfficeScroll, true);
  document.addEventListener("visibilitychange", resumeOffice);
  window.addEventListener("focus", resumeOffice);
  window.addEventListener("blur", handleOfficeWindowBlur);
  document.addEventListener("focusout", handleFocusOut, true);
  document.addEventListener("focusin", handleFocusIn, true);
  document.addEventListener("click", handleCellClick, true);
  document.addEventListener("pointerdown", handleOfficePointerDown, true);
  initializeOfficeIdentity();
  snapshotTimer = window.setInterval(() => {
    if (officeIdentityReady.value && socket.value?.readyState !== WebSocket.OPEN) loadSnapshotForCurrentRoom();
    pollOtherRoomActivity();
  }, 5000);
});

onUnmounted(() => {
  resetImageState();
  officeDisposed = true;
  clearRoomNotifications();
  if (officeIdentityReady.value) {
    flushEditingCell();
    flushFixedCellWrites();
  }
  roomEntrySequence.value += 1;
  roomConnectionSequence += 1;
  snapshotSequence += 1;
  clearSnapshotFallbackTimer();
  disposeSheetLayout();
  document.removeEventListener("scroll", handleOfficeScroll, true);
  document.removeEventListener("visibilitychange", resumeOffice);
  window.removeEventListener("focus", resumeOffice);
  window.removeEventListener("blur", handleOfficeWindowBlur);
  socket.value?.close();
  cancelReconnect();
  window.clearInterval(snapshotTimer);
  cancelReconnect();
  document.removeEventListener("focusout", handleFocusOut, true);
  document.removeEventListener("focusin", handleFocusIn, true);
  document.removeEventListener("click", handleCellClick, true);
  document.removeEventListener("pointerdown", handleOfficePointerDown, true);
});

watch(cellLocks, syncCellLockBadges, { deep: true });
watch(unreadCells, syncCellLockBadges, { deep: true });
watch(unreadCells, () => {
  if (activeRoomId.value) roomUnreadCounts[activeRoomId.value] = unreadCount.value;
}, { deep: true });
watch(activeTopicId, syncCellLockBadges);
watch(() => activeTopic.value?.cellAuthors, syncCellLockBadges, { deep: true });
watch(currentDisplayName, syncCellLockBadges);
watch(visibleRowCount, syncCellLockBadges);

</script>

<template>
  <div class="office-page">
    <OfficeLoginDialog v-model="officeLoginDialogVisible" @logged-in="handleOfficeLoggedIn" />
    <button v-if="officeMessage" type="button" class="office-notice" role="status" @click="locateOfficeNotice">{{ officeMessage }}</button>
    <OfficeHeader
      :room-name="activeRoomName"
      :title="title"
      :connection-text="pendingRoomId && pendingRoomId !== activeRoomId ? '进入中…' : roomActionLoading && roomDialogMode === 'create' ? '创建中…' : displayConnectionText"
      :display-name="currentDisplayName"
      :logged-in="Boolean(officeAccount)"
      :loading="officeLoginLoading"
      @rename-guest="renameGuest"
      @login="beginOfficeLogin"
      @logout="logoutOfficeAccount"
    />
    <OfficeRibbon />
    <section class="workbench-shell">
      <OfficeRoomSidebar
        :room-list-collapsed="roomListCollapsed"
        :rooms="rooms"
        :active-room-id="activeRoomId"
        :pending-room-id="pendingRoomId"
        :room-unread-counts="roomUnreadCounts"
        :room-action-loading="roomActionLoading"
        @update:room-list-collapsed="roomListCollapsed = $event"
        @search="openRoomSearch"
        @create="beginCreateRoom"
        @enter="enterRoom"
        @forget="forgetRoom"
        @rename="changeRoomName"
        @change-password="changeRoomPassword"
        @delete="deleteRoom"
      />
      <OfficeEmptyRoom v-if="!officeIdentityReady || !activeRoomId" :identity-ready="officeIdentityReady" :identity-error="officeIdentityError" :loading="roomActionLoading" @retry="initializeOfficeIdentity" @search="openRoomSearch" @create="beginCreateRoom" />
      <div v-else class="sheet-panel" :class="{ 'is-imported-sheet': importedSheet }">
        <OfficeSheetToolbar
          :save-state="saveState"
          :hide-mode="hideMode"
          :hide-selection-count="hideSelectionCount"
          :eye-action-label="eyeActionLabel"
          :eye-action-icon="eyeActionIcon"
          :notification-button-text="notificationButtonText"
          :online-count="onlineCount"
          :displayed-online-members="displayedOnlineMembers"
          :room-list-collapsed="roomListCollapsed"
          @clear-sheet="clearCurrentSheet"
          @import-file="importFileInput?.click()"
          @toggle-hide-mode="toggleHideMode"
          @toggle-eye-visibility="toggleEyeVisibility"
          @locate-latest="locateLatestOtherEdit"
          @configure-notifications="configureOfficeNotifications"
          @toggle-room-list="roomListCollapsed = !roomListCollapsed"
        />
        <input ref="importFileInput" class="office-hidden-file-input" type="file" accept=".xlsx,.xlsm" @change="importExcel">
        <OfficeSheet
          :selected-cell="selectedCell" :sheet-width="sheetWidth" :sheet-columns="sheetColumns"
          :column-widths="columnWidths" :row-heights="rowHeights" :active-topic="activeTopic"
          :title="title" :columns="columns" :rows="rows" :located-latest-cell="locatedLatestCell"
          :active-topic-id="activeTopicId" :hide-mode="hideMode" :hide-selection="hideSelection"
          :images-by-cell="imagesByCell" :status-text="statusText" :user="user"
          :editor-directive="vCellEditor" :fixed-cell-author="fixedCellAuthor" :cell-author="cellAuthor"
          :cell-edited-at="cellEditedAt" :format-edited-at="formatEditedAt" :is-cell-hidden="isCellHidden"
          :display-cell-value="displayCellValue" :cell-key="cellKey"
          @resize-column="beginResize" @resize-row="beginRowResize" @update-title="updateTitle"
          @update-header="updateHeader" @select-cell="(row, column) => { selectCell(row, column); toggleHiddenCell(row, column); }"
          @paste="handleCellEditorPaste" @keydown="handleCellEditorKeydown" @input="handleCellEditorInput"
          @dblclick="handleCellEditorDblClick" @touchend="handleCellEditorTouchEnd"
        />
        <OfficeSheetTabs
          :topics="topics"
          :active-topic-id="activeTopicId"
          @select="selectTopic"
          @rename="renameTopic"
          @delete="deleteTopic"
          @add="addTopic"
        />
      </div>
    </section>
    <OfficeRoomDialog
      :visible="roomDialogVisible"
      :mode="roomDialogMode"
      :loading="roomActionLoading"
      :name="roomName"
      :pending-room="pendingRoom"
      :password="roomPasswordInput"
      @update:visible="roomDialogVisible = $event"
      @update:name="roomName = $event"
      @update:password="roomPasswordInput = $event"
      @closed="handleRoomDialogClosed"
      @cancel="roomDialogVisible = false; roomEntrySequence++"
      @submit="roomDialogMode === 'create' ? createRoom() : roomDialogMode === 'search' ? searchRoom() : confirmEnterRoom()"
    />
    <OfficeDialogs
      :image-preview-url="imagePreviewUrl"
      :room-password-dialog-visible="roomPasswordDialogVisible"
      :room-password-loading="roomPasswordLoading"
      :room-password-form="roomPasswordForm"
      @update:image-preview-url="imagePreviewUrl = $event"
      @update:room-password-dialog-visible="roomPasswordDialogVisible = $event"
      @submit-room-password-change="submitRoomPasswordChange"
    />
  </div>
</template>
