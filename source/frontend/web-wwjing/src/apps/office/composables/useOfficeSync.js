import { useOfficeSession } from "./useOfficeSession.js";
import { useRoomSnapshot } from "./useRoomSnapshot.js";

// WebSocket 消息路由：负责“推”状态——按 type 分发，未登记的交给实时工作表处理器。
// 依赖方向（单向）：本模块 → useRoomSnapshot；快照器不 import 本模块。
// 快照相关能力（loadSnapshotForCurrentRoom / applySnapshot / notifySnapshotUpdate 等）由本模块统一透出。
export function useOfficeSync({
  session = useOfficeSession(),
  notifyOffice,
  notifyOtherRoom,
  selectTopic,
  handleCellUpdated,
  handleRealtimeSheetMessage,
  hydrateImageAuthors,
  applyLocalImageWidths,
  scheduleFitAllColumnWidths,
  fillVisibleSheet,
  rememberRoom,
  locateLatestOtherEdit,
  resolveRoomConnectionFailure,
  settleCellSave = () => false
} = {}) {
  const { activeRoomId } = session.room;
  const { topics, columnWidths } = session.sheet;
  const {
    editingCell, pendingUpdates, pendingCellSaves, failedCellSaves, saveState,
    lastOtherEdit, latestOtherEditByRoom, clearLocalLock, applyRemoteLock
  } = session.collab;
  const { seq, runtime } = session.connection;
  const { failures } = session;

  const snapshot = useRoomSnapshot({
    session,
    notifyOffice,
    selectTopic,
    hydrateImageAuthors,
    applyLocalImageWidths,
    scheduleFitAllColumnWidths,
    fillVisibleSheet,
    rememberRoom,
    locateLatestOtherEdit,
    resolveRoomConnectionFailure
  });
  const { applySnapshot, applyPresence, applySocketSnapshot } = snapshot;

  // ── WebSocket 消息路由 ──
  const socketMessageHandlers = {
    snapshot: (message) => { applyPresence(message, true); applySocketSnapshot(message); },
    presence: (message) => applyPresence(message, false),
    "room:activity": (message) => notifyOtherRoom(message),
    "cell:unlock": (message) => clearLocalLock(message.key),
    // 手动调整列宽是对所有端生效的绝对值（服务端已持久化并限制在 42~800）；只有自动列宽才“只撑宽”。
    "column:resized": (message) => {
      columnWidths.value[message.index] = Math.min(800, Math.max(42, Number(message.width) || 58));
      applyLocalImageWidths();
    },
    "cell:editing": (message) => applyRemoteLock(message.key, message.user, message.clientId),
    "cell:editing-end": (message) => clearLocalLock(message.key),
    "cell:lock-rejected": (message) => {
      if (editingCell.value === message.key) editingCell.value = null;
      // 服务端拒绝时附带真正持锁人；同步覆盖本地乐观锁，避免继续误判自己可编辑。
      applyRemoteLock(message.key, message.user, message.clientId);
      failures.report({ level: "warning", code: "cell.lock-rejected", message: `${message.user || "其他用户"}正在编辑此单元格` });
    },
    "cell:update:ack": (message) => {
      if (message.latestEdit?.topicId) {
        lastOtherEdit.value = { ...message.latestEdit, roomId: activeRoomId.value };
        latestOtherEditByRoom[activeRoomId.value] = lastOtherEdit.value;
      }
      if (pendingUpdates[message.requestId]) delete pendingUpdates[message.requestId];
      settleCellSave(message.requestId, "ws", true);
      if (!pendingCellSaves.size && !failedCellSaves.size) saveState.value = "已同步";
    },
    "user:rename:ack": (message) => {
      const pending = JSON.parse(localStorage.getItem("office_pending_renames") || "[]");
      if (pending[0]?.oldName === message.oldName && pending[0]?.name === message.name) pending.shift();
      localStorage.setItem("office_pending_renames", JSON.stringify(pending));
      runtime.renameInFlight = false;
    },
    "cell:update:rejected": (message) => {
      if (pendingUpdates[message.requestId]) delete pendingUpdates[message.requestId];
      if (message.key) applyRemoteLock(message.key, message.user, message.clientId);
      const failure = { code: "cell.update-rejected", message: `${message.user || "其他用户"}已占用此单元格，内容未覆盖` };
      if (settleCellSave(message.requestId, "ws", false, failure)) return;
      saveState.value = "保存失败";
      failures.report({ level: "error", ...failure });
    },
    "write:rate-limited": (message) => {
      saveState.value = "操作过于频繁";
      failures.report({ level: "warning", code: "write.rate-limited", message: message.msg || "操作过于频繁，请稍后重试" });
    },
    "office:save-error": (message) => {
      runtime.renameInFlight = false;
      const failure = { code: "office.save-error", message: message.msg || "房间保存失败，请稍后重试" };
      if (message.requestId && settleCellSave(message.requestId, "ws", false, failure)) {
        delete pendingUpdates[message.requestId];
        return;
      }
      saveState.value = "保存失败";
      if (message.requestId) delete pendingUpdates[message.requestId];
      failures.report({ level: "error", ...failure });
    },
    "cell:draft": (message) => {
      const topic = topics.value.find((item) => item.id === message.topicId);
      if (!topic || editingCell.value === `${message.topicId}:${message.row}:${message.column}`) return;
      topic.cells[message.row] ||= [];
      topic.cells[message.row][message.column] = message.value;
    },
    "cell:updated": (message) => handleCellUpdated(message)
  };

  // 房间内容变化类消息需要递增快照序号，让在途的 HTTP 快照作废。
  const SOCKET_SEQUENCE_TYPES = new Set([
    "cell:updated", "cell:draft", "sheet:initialized", "sheet:replaced",
    "topic:created", "topic:renamed", "topic:deleted", "cells:hidden",
    "user:renamed", "image:added", "image:removed"
  ]);

  function handleSocketMessage(message) {
    if (SOCKET_SEQUENCE_TYPES.has(message.type)) seq.snapshot += 1;
    const handler = socketMessageHandlers[message.type];
    if (handler) handler(message);
    else handleRealtimeSheetMessage(message);
  }

  return {
    clearSnapshotFallbackTimer: snapshot.clearSnapshotFallbackTimer,
    armSnapshotFallbackTimer: snapshot.armSnapshotFallbackTimer,
    loadSnapshotForCurrentRoom: snapshot.loadSnapshotForCurrentRoom,
    applySnapshot: snapshot.applySnapshot,
    handleSocketMessage,
    notifySnapshotUpdate: snapshot.notifySnapshotUpdate
  };
}
