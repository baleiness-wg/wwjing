import { ElMessage } from "element-plus";

// 草稿和保存队列以房间连接序号隔离，避免旧房间的异步结果覆盖当前状态。
export function useOfficeCellEditing({
  activeTopic, activeTopicId, activeRoomId, roomPassword, currentDisplayName,
  editingCell, editingOriginalValue, editingLockSent, cellLocks, unreadCells,
  drafts, pendingLocalValues, pendingUpdates, pendingCellSaves, cellSaveVersions,
  failedCellSaves, saveState, notifiedEdits, cellKey, send, rememberEdit,
  getClientId, getConnectionSequence, updateCellFallback, updateLockFallback, fitColumnWidth
}) {
  function beginCellEdit(row, column) {
    const key = cellKey(row, column);
    if (cellLocks.value[key] && cellLocks.value[key] !== currentDisplayName.value) return false;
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
      if (cellLocks.value[key] && cellLocks.value[key] !== currentDisplayName.value) return;
      editingLockSent.value = true;
      cellLocks.value[key] = currentDisplayName.value;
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
    const connectionSequence = getConnectionSequence();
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
      (topic.cellAuthorIds ||= {})[authorKey] = getClientId();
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
        if (connectionSequence === getConnectionSequence() && saveState.value === "保存中") {
          saveState.value = failedCellSaves.size ? "保存失败" : pendingCellSaves.size ? "保存中" : "已同步";
        }
      }
    };
    const save = previous.catch(() => {}).then(async () => {
      const sameRoom = connectionSequence === getConnectionSequence() && roomId === activeRoomId.value;
      const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      if (sameRoom) {
        pendingUpdates[requestId] = { key: editingKey, topicId, row, column, value };
        send({ type: "cell:update", requestId, topicId, row, column, value });
      }
      const saved = await updateCellFallback(topicId, row, column, value, roomId, password);
      const currentRoom = connectionSequence === getConnectionSequence() && roomId === activeRoomId.value;
      const latest = cellSaveVersions.get(saveKey) === version;
      if (!currentRoom || !latest) return;
      if (!saved) {
        failedCellSaves.add(editingKey);
        saveState.value = "保存失败";
        ElMessage.error("单元格保存失败，请检查房间连接后重试");
        return;
      }
      failedCellSaves.delete(editingKey);
      if (editingCell.value !== editingKey || !editingLockSent.value) {
        delete cellLocks.value[editingKey];
        send({ type: "cell:unlock", topicId, row, column });
        updateLockFallback(row, column, false, topicId, roomId, password);
      }
      fitColumnWidth(column);
    });
    pendingCellSaves.set(saveKey, save);
    try { await save; } finally { finish(); }
  }

  return { beginCellEdit, updateCell, flushEditingCell };
}
