import { nextTick } from "vue";
import { placeCaretAtEnd } from "../utils/cell-editor.js";
import { useOfficeSession } from "./useOfficeSession.js";

export function useSheetInteraction({
  session = useOfficeSession(),
  selectTopic, fitColumnWidth, scheduleImageCellHide, flushEditingCell,
  flushFixedCellWrites, syncCellLockBadges, beginCellEdit
} = {}) {
  const {
    activeTopic, activeTopicId, topics, visibleRowCount, locatedLatestCell, selectedCell, hideMode, cellKey
  } = session.sheet;
  const { activeRoomId } = session.room;
  const { lastOtherEdit, latestOtherEditByRoom, editingCell, cellLocks, unreadCells, isLockedByOther } = session.collab;
  const { officeIdentityReady } = session.identity;
  const { failures } = session;

  function locateLatestOtherEdit() {
    const target = latestOtherEditByRoom[activeRoomId.value] || lastOtherEdit.value;
    if (!target || target.topicId !== activeTopicId.value) {
      if (target) selectTopic(topics.value.find((topic) => topic.id === target.topicId));
      else {
        failures.report({ level: "info", code: "edit.latest-none", message: "暂无最新编辑" });
        return;
      }
    }
    nextTick(() => nextTick(() => {
      visibleRowCount.value = Math.max(visibleRowCount.value, target.row - 1);
      nextTick(() => {
        locatedLatestCell.value = `${target.topicId}:${target.row}:${target.column}`;
        fitColumnWidth(target.column, false);
        const cell = document.querySelector(`.workbench-sheet td[data-office-row="${target.row}"][data-office-column="${target.column}"]`);
        cell?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
        if (cell) selectedCell.value = `${String.fromCharCode(65 + target.column)}${target.row + 1}`;
      });
    }));
  }

  function getOfficeCellPosition(target) {
    const cell = target?.closest?.(".workbench-sheet tbody td:not(.row-number)");
    const row = cell?.closest("tr");
    if (!row || !activeTopic.value) return null;
    const rowIndex = [...row.parentElement.children].indexOf(row);
    const column = cell.cellIndex - 1;
    if (rowIndex < 0 || column < 0) return null;
    return { cell, row: rowIndex + 2, column, key: cellKey(rowIndex + 2, column) };
  }

  function markOfficeCellRead(position) {
    delete unreadCells.value[cellKey(position.row, position.column)];
    delete position.cell.dataset.unread;
  }

  function handleCellClick(event) {
    const position = getOfficeCellPosition(event.target);
    if (position) {
      markOfficeCellRead(position);
      scheduleImageCellHide(position.row, position.column);
    }
  }

  function selectCell(row, column) {
    const name = `${String.fromCharCode(65 + column)}${row + 1}`;
    locatedLatestCell.value = "";
    selectedCell.value = selectedCell.value === name ? "" : name;
  }

  function handleOfficePointerDown(event) {
    if (event.isPrimary === false || (event.button !== undefined && event.button !== 0)) return;
    const position = getOfficeCellPosition(event.target);
    if (!position) {
      if (editingCell.value && event.target !== document.activeElement) flushEditingCell();
      return;
    }
    if (hideMode.value) {
      markOfficeCellRead(position);
      return;
    }
    markOfficeCellRead(position);
    if (event.target.closest?.(".row-resize-handle")) return;
    const editor = position.cell.querySelector(".cell-editor");
    if (!editor || editor.contains(event.target)) return;
    const previousInput = document.activeElement;
    if (editingCell.value && editingCell.value !== position.key && previousInput?.dataset?.officeUnreadKey === editingCell.value) previousInput.blur?.();
    editor.focus();
    placeCaretAtEnd(editor);
  }

  function handleOfficeWindowBlur() {
    if (!officeIdentityReady.value) return;
    flushEditingCell();
    flushFixedCellWrites();
    if (document.activeElement?.dataset?.officeUnreadKey) document.activeElement.blur();
  }

  function handleFocusIn(event) {
    const input = event.target;
    const isEditor = input.classList?.contains("cell-editor");
    if ((!['INPUT', 'TEXTAREA'].includes(input.tagName) && !isEditor) || !activeTopic.value) return;
    const row = input.closest("tbody tr");
    const cell = input.closest("td");
    if (!row || !cell) return;
    const rowIndex = [...row.parentElement.children].indexOf(row);
    const column = cell.cellIndex - 1;
    const key = cellKey(rowIndex + 2, column);
    if (editingCell.value && editingCell.value !== key) {
      delete unreadCells.value[editingCell.value];
      flushEditingCell();
    }
    delete unreadCells.value[key];
    syncCellLockBadges();
    input.dataset.officeUnreadKey = key;
    if (isLockedByOther(key)) {
      input.blur();
      failures.report({ level: "warning", code: "cell.lock-held", message: `${cellLocks.value[key]}正在编辑此单元格` });
      return;
    }
    selectedCell.value = `${String.fromCharCode(65 + column)}${rowIndex + 3}`;
    if (editingCell.value !== key) beginCellEdit(rowIndex + 2, column);
  }

  function handleFocusOut(event) {
    const target = event.target;
    const isEditor = target?.classList?.contains("cell-editor");
    if (["INPUT", "TEXTAREA"].includes(target?.tagName) || isEditor) {
      const key = target.dataset.officeUnreadKey;
      if (key && key === editingCell.value) flushEditingCell();
      if (target.closest(".sheet-title-cell, .sheet-header")) flushFixedCellWrites();
      if (key) {
        delete unreadCells.value[key];
        delete target.dataset.officeUnreadKey;
        syncCellLockBadges();
      }
    }
  }

  return { locateLatestOtherEdit, handleCellClick, selectCell, handleOfficePointerDown, handleOfficeWindowBlur, handleFocusIn, handleFocusOut };
}
