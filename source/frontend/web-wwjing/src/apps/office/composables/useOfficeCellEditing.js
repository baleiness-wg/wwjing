import { useOfficeSession } from "./useOfficeSession.js";

const CELL_SAVE_TIMEOUT_MS = 8000;
const CELL_SAVE_ATTEMPT_LIMIT = 200;
const SAVE_HTTP_FAILURE = { code: "cell.save-failed", message: "单元格保存失败，请检查房间连接后重试" };
const SAVE_TIMEOUT_FAILURE = { code: "cell.save-timeout", message: "单元格保存超时，请检查房间连接后重试" };

// 草稿和保存队列以房间连接序号隔离，避免旧房间的异步结果覆盖当前状态。
// 一次保存会同时发出 WebSocket 与 HTTP 两条通道，任意一条成功即视为成功，两条都失败才报失败。
export function useOfficeCellEditing({
  session = useOfficeSession(),
  fitColumnWidth,
  ackTimeoutMs = CELL_SAVE_TIMEOUT_MS
} = {}) {
  const { activeTopic, activeTopicId, cellKey } = session.sheet;
  const { activeRoomId, roomPassword } = session.room;
  const { currentDisplayName, officeClientId } = session.identity;
  const {
    editingCell, editingOriginalValue, editingLockSent, unreadCells,
    drafts, pendingLocalValues, pendingUpdates, pendingCellSaves, cellSaveVersions,
    cellSaveAttempts, failedCellSaves, saveState, notifiedEdits, rememberEdit,
    isLockedByOther, setLocalLock, clearLocalLock
  } = session.collab;
  const { seq, send, updateCellFallback, updateLockFallback } = session.connection;
  const { failures } = session;

  function applyCellSaveSuccess(attempt) {
    if (attempt.roomSeq !== seq.room || attempt.roomId !== activeRoomId.value) return;
    const currentVersion = cellSaveVersions.get(attempt.saveKey);
    if (currentVersion !== undefined && currentVersion !== attempt.version) return;
    failedCellSaves.delete(attempt.editingKey);
    if (!pendingCellSaves.size && !failedCellSaves.size && saveState.value === "保存失败") {
      saveState.value = "已同步";
    }
    if (editingCell.value !== attempt.editingKey || !editingLockSent.value) {
      clearLocalLock(attempt.editingKey);
      send({ type: "cell:unlock", topicId: attempt.topicId, row: attempt.row, column: attempt.column });
      updateLockFallback(attempt.row, attempt.column, false, attempt.topicId, attempt.roomId, attempt.password);
    }
    fitColumnWidth(attempt.column);
  }

  function applyCellSaveFailure(attempt, failure) {
    if (attempt.roomSeq !== seq.room || attempt.roomId !== activeRoomId.value) return;
    const currentVersion = cellSaveVersions.get(attempt.saveKey);
    if (currentVersion !== undefined && currentVersion !== attempt.version) return;
    failedCellSaves.add(attempt.editingKey);
    saveState.value = "保存失败";
    failures.report({ level: "error", code: failure.code, message: failure.message });
  }

  function finalizeCellSave(attempt, outcome) {
    if (attempt.timer) {
      globalThis.clearTimeout(attempt.timer);
      attempt.timer = null;
    }
    if (attempt.outcome === "ok") return;
    if (outcome === "ok") {
      attempt.outcome = "ok";
      applyCellSaveSuccess(attempt);
      attempt.resolve(true);
      return;
    }
    if (attempt.outcome === "failed") return;
    attempt.outcome = "failed";
    applyCellSaveFailure(attempt, attempt.wsFailure || attempt.httpFailure || SAVE_TIMEOUT_FAILURE);
    attempt.resolve(false);
  }

  // 单条通道（ws / http）回报结果；先成功者定结论，迟到的成功仍可纠正超时失败。
  function settleCellSave(requestId, channel, ok, failure = null) {
    const attempt = requestId ? cellSaveAttempts.get(requestId) : null;
    if (!attempt) return false;
    if (attempt.outcome === "ok") return true;
    if (attempt[channel] !== "pending") return true;
    attempt[channel] = ok ? "ok" : "failed";
    if (!ok) attempt[`${channel}Failure`] = failure;
    if (ok) finalizeCellSave(attempt, "ok");
    else if (attempt.ws === "failed" && attempt.http === "failed") finalizeCellSave(attempt, "failed");
    return true;
  }

  function beginCellEdit(row, column) {
    const key = cellKey(row, column);
    if (isLockedByOther(key)) return false;
    Object.keys(unreadCells.value).forEach((unreadKey) => delete unreadCells.value[unreadKey]);
    editingCell.value = key;
    editingOriginalValue.value = activeTopic.value?.cells?.[row]?.[column] || "";
    drafts[key] = editingOriginalValue.value;
    editingLockSent.value = false;
    return true;
  }

  function updateCell(rowIndex, cellIndex, value) {
    const key = `${activeTopicId.value}:${rowIndex + 2}:${cellIndex}`;
    if (editingCell.value !== key) beginCellEdit(rowIndex + 2, cellIndex);
    if (!editingLockSent.value) {
      if (isLockedByOther(key)) return;
      editingLockSent.value = true;
      setLocalLock(key);
      send({ type: "cell:lock", topicId: activeTopicId.value, row: rowIndex + 2, column: cellIndex });
    }
    drafts[key] = value;
    send({ type: "cell:draft", topicId: activeTopicId.value, row: rowIndex + 2, column: cellIndex, value });
  }

  async function flushEditingCell() {
    if (!editingCell.value || !activeTopic.value) return;
    const editingKey = editingCell.value;
    const topicId = activeTopicId.value;
    const roomId = activeRoomId.value;
    const password = roomPassword.value;
    const connectionSequence = seq.room;
    const [, rowText, columnText] = editingKey.split(":");
    const row = Number(rowText);
    const column = Number(columnText);
    const topic = activeTopic.value;
    const value = drafts[editingKey] ?? (topic.cells[row]?.[column] || "");
    if (!editingLockSent.value && value === editingOriginalValue.value && !failedCellSaves.has(editingKey)) {
      delete drafts[editingKey];
      editingCell.value = null;
      return;
    }
    editingCell.value = null;
    editingLockSent.value = false;
    delete drafts[editingKey];
    pendingLocalValues[editingKey] = value;
    topic.cells[row] ||= [];
    topic.cells[row][column] = value;
    topic.cellAuthors ||= {};
    topic.cellEditedAt ||= {};
    const authorKey = `${row}:${column}`;
    const hasImages = (topic.images || []).some((image) => image.row === row && image.column === column);
    if (String(value).trim()) {
      topic.cellAuthors[authorKey] = currentDisplayName.value;
      (topic.cellAuthorIds ||= {})[authorKey] = officeClientId.value;
      topic.cellEditedAt[authorKey] = Date.now();
      rememberEdit(topicId, authorKey, topic.cellEditedAt[authorKey]);
    } else if (!hasImages) {
      delete topic.cellAuthors[authorKey];
      if (topic.cellAuthorIds) delete topic.cellAuthorIds[authorKey];
      delete topic.cellEditedAt[authorKey];
      notifiedEdits.delete(`${topicId}:${authorKey}`);
    }
    saveState.value = "保存中";
    const saveKey = `${connectionSequence}:${editingKey}`;
    const version = (cellSaveVersions.get(saveKey) || 0) + 1;
    cellSaveVersions.set(saveKey, version);
    const previous = pendingCellSaves.get(saveKey) || Promise.resolve();
    const finish = () => {
      if (pendingCellSaves.get(saveKey) === save) {
        pendingCellSaves.delete(saveKey);
        cellSaveVersions.delete(saveKey);
        if (connectionSequence === seq.room && saveState.value === "保存中") {
          saveState.value = failedCellSaves.size ? "保存失败" : pendingCellSaves.size ? "保存中" : "已同步";
        }
      }
    };
    const save = previous.catch(() => {}).then(async () => {
      const sameRoom = connectionSequence === seq.room && roomId === activeRoomId.value;
      const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      if (cellSaveAttempts.size >= CELL_SAVE_ATTEMPT_LIMIT) {
        cellSaveAttempts.delete(cellSaveAttempts.keys().next().value);
      }
      let resolveOutcome;
      const outcome = new Promise((resolve) => { resolveOutcome = resolve; });
      const attempt = {
        requestId, roomSeq: connectionSequence, roomId, password, editingKey, topicId, row, column,
        saveKey, version, ws: "pending", http: "pending", outcome: null, timer: null,
        wsFailure: null, httpFailure: null, resolve: resolveOutcome
      };
      cellSaveAttempts.set(requestId, attempt);
      attempt.timer = globalThis.setTimeout(() => {
        attempt.timer = null;
        if (attempt.outcome !== "ok") finalizeCellSave(attempt, "failed");
      }, ackTimeoutMs);
      if (sameRoom) {
        pendingUpdates[requestId] = { key: editingKey, topicId, row, column, value };
        if (!send({ type: "cell:update", requestId, topicId, row, column, value })) {
          settleCellSave(requestId, "ws", false);
        }
      } else {
        settleCellSave(requestId, "ws", false);
      }
      updateCellFallback(topicId, row, column, value, roomId, password).then((saved) => {
        settleCellSave(requestId, "http", Boolean(saved), saved ? null : SAVE_HTTP_FAILURE);
      });
      await outcome;
    });
    pendingCellSaves.set(saveKey, save);
    try { await save; } finally { finish(); }
  }

  return { beginCellEdit, updateCell, flushEditingCell, settleCellSave };
}
