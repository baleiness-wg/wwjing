import { useOfficeSession } from "./useOfficeSession.js";

// 标题和表头采用短暂合并写入，切换房间前由工作台主动刷新。
export function useFixedCellWrites({ session = useOfficeSession(), scheduleFitAllColumnWidths } = {}) {
  const { activeTopicId, activeTopic, columns } = session.sheet;
  const { activeRoomId } = session.room;
  const { currentDisplayName, officeClientId } = session.identity;
  const { pendingLocalValues, fixedCellWriteTimers, fixedCellSaves } = session.collab;
  const { send, updateCellFallback } = session.connection;

  function flushFixedCellWrites() {
    let changed = false;
    const saves = [];
    for (const [key, pending] of fixedCellWriteTimers) {
      window.clearTimeout(pending.timer);
      fixedCellWriteTimers.delete(key);
      if (pending.roomId !== activeRoomId.value) continue;
      changed = true;
      send({ type: "cell:update", topicId: pending.topicId, row: pending.row, column: pending.column, value: pending.value });
      const save = updateCellFallback(pending.topicId, pending.row, pending.column, pending.value);
      fixedCellSaves.add(save);
      save.finally(() => fixedCellSaves.delete(save));
      saves.push(save);
    }
    if (changed) scheduleFitAllColumnWidths(true);
    return saves;
  }

  function scheduleFixedCellWrite(row, column, value) {
    const key = `${activeTopicId.value}:${row}:${column}`;
    window.clearTimeout(fixedCellWriteTimers.get(key)?.timer);
    const pending = { roomId: activeRoomId.value, topicId: activeTopicId.value, row, column, value };
    pendingLocalValues[key] = value;
    pending.timer = window.setTimeout(flushFixedCellWrites, 300);
    fixedCellWriteTimers.set(key, pending);
  }

  function updateTitle(value) {
    if (activeTopic.value) {
      activeTopic.value.cells[0][0] = value;
      activeTopic.value.cellAuthors ||= {};
      activeTopic.value.cellAuthors["0:0"] = currentDisplayName.value;
      (activeTopic.value.cellAuthorIds ||= {})["0:0"] = officeClientId.value;
      activeTopic.value.cellEditedAt ||= {};
      activeTopic.value.cellEditedAt["0:0"] = Date.now();
    }
    scheduleFixedCellWrite(0, 0, value);
  }

  function updateHeader(cellIndex, value) {
    if (activeTopic.value) {
      activeTopic.value.cells[1][cellIndex] = value;
      activeTopic.value.cellAuthors ||= {};
      activeTopic.value.cellAuthors[`1:${cellIndex}`] = currentDisplayName.value;
      (activeTopic.value.cellAuthorIds ||= {})[`1:${cellIndex}`] = officeClientId.value;
      activeTopic.value.cellEditedAt ||= {};
      activeTopic.value.cellEditedAt[`1:${cellIndex}`] = Date.now();
    }
    columns.value[cellIndex] = value;
    scheduleFixedCellWrite(1, cellIndex, value);
  }

  function discardFixedCellWrites() {
    for (const pending of fixedCellWriteTimers.values()) window.clearTimeout(pending.timer);
    fixedCellWriteTimers.clear();
  }

  return { flushFixedCellWrites, discardFixedCellWrites, updateTitle, updateHeader };
}
