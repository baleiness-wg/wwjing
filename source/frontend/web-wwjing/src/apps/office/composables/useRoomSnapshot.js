import { nextTick } from "vue";
import { officeUrl } from "../../../shared/api/services.js";
import { mergeSnapshotDrafts } from "../utils/merge-snapshot-drafts.js";
import { useOfficeSession } from "./useOfficeSession.js";

const WS_OPEN = typeof WebSocket !== "undefined" ? WebSocket.OPEN : 1;

// 房间快照器：负责“拉”状态——HTTP/WS 快照的请求、修订号裁决、合并与通知。
// 三层序号统一在此把关：seq.room（连接代际）、seq.snapshot（快照请求代际）、seq.revision（快照修订号）。
// 依赖方向（单向）：消息路由 useOfficeSync → 本模块；本模块不感知任何消息分发，也不 import 路由。
export function useRoomSnapshot({
  session = useOfficeSession(),
  notifyOffice,
  selectTopic,
  hydrateImageAuthors,
  applyLocalImageWidths,
  scheduleFitAllColumnWidths,
  fillVisibleSheet,
  rememberRoom,
  locateLatestOtherEdit,
  resolveRoomConnectionFailure
} = {}) {
  const { activeRoomId, roomPassword, roomHeaders } = session.room;
  const { topics, columnWidths, hideSelection, roomAttributes, activeTopicId } = session.sheet;
  const {
    cellLocks, lockOwners, drafts, pendingLocalValues, failedCellSaves,
    lastOtherEdit, latestOtherEditByRoom, pendingNoticeByRoom, roomUnreadCounts,
    fixedCellWriteTimers, user, notifiedEdits, rememberEdit
  } = session.collab;
  const { currentDisplayName, officeClientId, isOwnEdit, syncPendingRename } = session.identity;
  const { socket, connectionText, onlineCount, onlineMembers, seq, runtime, perfMark } = session.connection;
  const { failures } = session;

  let snapshotInFlight = null;
  let snapshotFallbackTimer = null;

  function clearSnapshotFallbackTimer() {
    if (snapshotFallbackTimer !== null) window.clearTimeout(snapshotFallbackTimer);
    snapshotFallbackTimer = null;
  }

  // 进入房间后最多等 2 秒 WS 快照，超时才走 HTTP 兜底。
  function armSnapshotFallbackTimer(roomId) {
    clearSnapshotFallbackTimer();
    snapshotFallbackTimer = window.setTimeout(() => {
      snapshotFallbackTimer = null;
      if (!runtime.roomSnapshotReady && activeRoomId.value === roomId) loadSnapshotForCurrentRoom();
    }, 2000);
  }

  function notifySnapshotUpdate(snapshot, suppress = false) {
    const baseline = seq.revision === null || suppress;
    if (!baseline && Number.isFinite(snapshot.revision) && snapshot.revision <= seq.revision) return;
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
    seq.revision = snapshot.revision ?? 0;
    if (latest) {
      lastOtherEdit.value = { ...latest, roomId: activeRoomId.value };
      latestOtherEditByRoom[activeRoomId.value] = lastOtherEdit.value;
      notifyOffice({ user: latest.author, clientId: latest.clientId }, "已完成编辑");
    }
  }

  async function loadSnapshotForCurrentRoom() {
    if (!activeRoomId.value) return;
    if (snapshotInFlight?.roomId === activeRoomId.value && snapshotInFlight.sequence === seq.snapshot) return snapshotInFlight.promise;
    const sequence = ++seq.snapshot;
    const connectionSequence = seq.room;
    const snapshotWasReady = runtime.roomSnapshotReady;
    const roomId = activeRoomId.value;
    const promise = (async () => {
      const response = await fetch(officeUrl("/api/office/snapshot"), {
        cache: "no-store",
        headers: roomHeaders(roomId, roomPassword.value)
      }).catch(() => null);
      if (response?.status === 403 && !runtime.roomSnapshotReady && roomId === activeRoomId.value) {
        resolveRoomConnectionFailure(roomId, connectionSequence);
        return;
      }
      if (!response?.ok || sequence !== seq.snapshot || roomId !== activeRoomId.value || connectionSequence !== seq.room) return;
      const snapshot = await response.json().catch(() => null);
      if (!snapshot || sequence !== seq.snapshot || roomId !== activeRoomId.value || connectionSequence !== seq.room || (!snapshotWasReady && runtime.roomSnapshotReady)) return;
      applySnapshot(snapshot);
    })();
    snapshotInFlight = { roomId, sequence, promise };
    try { await promise; } finally {
      if (snapshotInFlight?.promise === promise) snapshotInFlight = null;
    }
  }

  function applySnapshot(snapshot) {
    if (Number.isFinite(snapshot.revision) && seq.revision !== null && snapshot.revision < seq.revision) return;
    clearSnapshotFallbackTimer();
    if (snapshot.room?.id === activeRoomId.value) rememberRoom(snapshot.room);
    notifySnapshotUpdate(snapshot);
    mergeSnapshotDrafts({ snapshot, topics: topics.value, drafts, pendingLocalValues, failedCellSaves, clientId: officeClientId.value });
    if (!snapshot.topics?.[0]?.cells?.length) {
      failures.report({ level: "error", code: "sync.snapshot-empty", message: "房间没有可用表格数据" });
      return;
    }
    for (const [key, pending] of fixedCellWriteTimers) {
      const topic = snapshot.topics.find((item) => item.id === pending.topicId);
      if (topic) {
        (topic.cellAuthors ||= {})[`${pending.row}:${pending.column}`] = currentDisplayName.value;
        (topic.cellAuthorIds ||= {})[`${pending.row}:${pending.column}`] = officeClientId.value;
      }
    }
    const initialSnapshot = !runtime.roomSnapshotReady;
    runtime.roomSnapshotReady = true;
    user.value = { ...snapshot.user, name: currentDisplayName.value };
    if (snapshot.type === "snapshot" && socket.value?.readyState === WS_OPEN) connectionText.value = "已连接";
    const revision = Number.isFinite(snapshot.revision) ? snapshot.revision : null;
    // 用 revision 判断是否需要替换工作表，避免对大体积单元格和图片数据做 JSON 字符串比较。
    const topicsChanged = initialSnapshot || revision === null || revision !== seq.appliedTopicsRevision;
    if (topicsChanged) {
      topics.value = snapshot.topics;
      seq.appliedTopicsRevision = revision;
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
    const owners = snapshot.lockOwners || {};
    if (JSON.stringify(lockOwners.value) !== JSON.stringify(owners)) lockOwners.value = owners;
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
      runtime.previousRoomRef = null;
      perfMark("snapshot");
      fillVisibleSheet();
    }
  }

  // 在线人数与成员列表：snapshot 用 online 字段，presence 用 count 字段。
  function applyPresence(message, isSnapshot) {
    const count = isSnapshot ? message.online : message.count;
    if (Number.isInteger(count) && count >= 0) onlineCount.value = Math.max(1, count);
    else if (isSnapshot && onlineCount.value === null) onlineCount.value = 1;
    onlineMembers.value = Array.isArray(message.members)
      ? message.members.filter((member) => typeof member?.name === "string" && typeof member?.clientId === "string")
      : [];
  }

  // snapshot 消息：先处理待确认的改名，旧修订号直接忽略。
  function applySocketSnapshot(message) {
    if (runtime.renameInFlight) return;
    syncPendingRename();
    if (runtime.roomSnapshotReady && Number.isFinite(message.revision) && Number.isFinite(seq.revision) && message.revision < seq.revision) return;
    if (runtime.roomSnapshotReady) seq.snapshot += 1;
    applySnapshot(message);
  }

  return {
    clearSnapshotFallbackTimer, armSnapshotFallbackTimer, loadSnapshotForCurrentRoom,
    applySnapshot, notifySnapshotUpdate, applyPresence, applySocketSnapshot
  };
}
