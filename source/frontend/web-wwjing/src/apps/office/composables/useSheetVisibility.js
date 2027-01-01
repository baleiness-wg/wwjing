import { computed } from "vue";
import { useOfficeSession } from "./useOfficeSession.js";

export function useSheetVisibility({ session = useOfficeSession() } = {}) {
  const { activeTopic, activeTopicId, hideMode, hideSelection, cellKey } = session.sheet;
  const { drafts } = session.collab;
  const { send } = session.connection;
  const { failures } = session;

  function isCellHidden(row, column) {
    return Boolean(activeTopic.value?.hiddenCells?.[`${row}:${column}`]);
  }

  function toggleHideMode() {
    hideMode.value = !hideMode.value;
  }

  const hideSelectionCount = computed(() => Object.keys(hideSelection).length);
  const hideSelectionHidden = computed(() => {
    const cells = Object.keys(hideSelection);
    return cells.length > 0 && cells.every((key) => {
      const [row, column] = key.split(":").map(Number);
      return isCellHidden(row, column);
    });
  });
  const eyeActionIcon = computed(() => hideSelectionHidden.value ? "◉" : "⊘");
  const eyeActionLabel = computed(() => hideSelectionHidden.value ? "恢复已选择单元格" : "隐藏已选择单元格");

  function toggleHiddenCell(row, column) {
    if (!hideMode.value) return;
    const key = `${row}:${column}`;
    if (hideSelection[key]) delete hideSelection[key];
    else hideSelection[key] = true;
    send({
      type: "cells:selection",
      topicId: activeTopicId.value,
      cells: Object.keys(hideSelection).map((item) => {
        const [savedRow, savedColumn] = item.split(":").map(Number);
        return { row: savedRow, column: savedColumn };
      })
    });
  }

  function toggleEyeVisibility() {
    const cells = Object.keys(hideSelection).map((key) => {
      const [row, column] = key.split(":").map(Number);
      return { row, column };
    });
    if (!cells.length) {
      failures.report({ level: "info", code: "sheet.hide-selection-empty", message: "请先选择要隐藏或恢复的单元格" });
      return;
    }
    const hidden = cells.some(({ row, column }) => !isCellHidden(row, column));
    activeTopic.value.hiddenCells ||= {};
    cells.forEach(({ row, column }) => {
      const key = `${row}:${column}`;
      if (hidden) activeTopic.value.hiddenCells[key] = true;
      else delete activeTopic.value.hiddenCells[key];
    });
    send({ type: "cells:hide", topicId: activeTopicId.value, cells, hidden });
  }

  function displayCellValue(row, column) {
    const key = cellKey(row, column);
    if (isCellHidden(row, column)) return "[已隐藏]";
    return Object.prototype.hasOwnProperty.call(drafts, key) ? drafts[key] : activeTopic.value?.cells?.[row]?.[column] || "";
  }

  return { isCellHidden, toggleHideMode, hideSelectionCount, eyeActionIcon, eyeActionLabel, toggleHiddenCell, toggleEyeVisibility, displayCellValue };
}
