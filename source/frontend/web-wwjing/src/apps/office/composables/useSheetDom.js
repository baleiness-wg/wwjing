import { nextTick } from "vue";
import { useOfficeSession } from "./useOfficeSession.js";

// 表格 DOM 同步：导入样式、作者标记、锁与未读徽标，以及模板使用的作者读取器。
export function useSheetDom({ session = useOfficeSession() } = {}) {
  const { activeTopic, activeTopicId } = session.sheet;
  const { cellLocks, unreadCells, isLockedByOther } = session.collab;
  const { isOwnAuthor } = session.identity;
  let badgeSyncPending = false;

  function cellAuthor(rowIndex, cellIndex) {
    return activeTopic.value?.cellAuthors?.[`${rowIndex + 2}:${cellIndex}`] || "";
  }

  function cellEditedAt(rowIndex, cellIndex) {
    return activeTopic.value?.cellEditedAt?.[`${rowIndex + 2}:${cellIndex}`] || null;
  }

  function fixedCellAuthor(rowIndex, cellIndex) {
    return activeTopic.value?.cellAuthors?.[`${rowIndex}:${cellIndex}`] || "";
  }

  function cellInlineStyle(row, column) {
    const style = activeTopic.value?.cellStyles?.[`${row}:${column}`];
    if (!style) return undefined;
    return {
      backgroundColor: style.fill, color: style.color, fontFamily: style.fontFamily,
      fontSize: style.fontSize ? `${style.fontSize}px` : undefined,
      fontWeight: style.bold ? "700" : undefined, fontStyle: style.italic ? "italic" : undefined,
      textDecoration: style.underline ? "underline" : undefined, textAlign: style.horizontal,
      verticalAlign: style.vertical, whiteSpace: style.wrapText ? "normal" : "nowrap",
      borderTop: style.borderTop, borderRight: style.borderRight,
      borderBottom: style.borderBottom, borderLeft: style.borderLeft
    };
  }

  function applyImportedCellStyles() {
    const topic = activeTopic.value;
    if (!topic?.cellStyles) return;
    const run = () => nextTick(() => {
      if (activeTopic.value !== topic) return;
      document.querySelectorAll(".workbench-sheet tr").forEach((rowElement, rowIndex) => {
        rowElement.querySelectorAll("th, td").forEach((cellElement, columnIndex) => {
          const style = topic.cellStyles[`${rowIndex - 1}:${columnIndex - 1}`];
          if (style) Object.assign(cellElement.style, cellInlineStyle(rowIndex - 1, columnIndex - 1));
        });
      });
    });
    if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 500 });
    else window.setTimeout(run, 100);
  }

  function syncCellLockBadges() {
    if (badgeSyncPending) return;
    badgeSyncPending = true;
    nextTick(() => {
      badgeSyncPending = false;
      const topic = activeTopic.value;
      const setAuthorColor = (element, author) => {
        element?.classList.toggle("is-other-author", Boolean(author) && !isOwnAuthor(author));
      };
      setAuthorColor(document.querySelector(".workbench-sheet .sheet-title-cell .cell-author"), topic?.cellAuthors?.["0:0"]);
      document.querySelectorAll(".workbench-sheet .sheet-header th:not(.row-number)").forEach((cell, index) => {
        setAuthorColor(cell.querySelector(".cell-author"), topic?.cellAuthors?.[`1:${index}`]);
      });
      document.querySelectorAll(".workbench-sheet tbody tr").forEach((rowElement, rowIndex) => {
        rowElement.querySelectorAll("td:not(.row-number)").forEach((cellElement, columnIndex) => {
          setAuthorColor(cellElement.querySelector(".cell-author"), topic?.cellAuthors?.[`${rowIndex + 2}:${columnIndex}`]);
          const key = `${activeTopicId.value}:${rowIndex + 2}:${columnIndex}`;
          const editor = cellLocks.value[key];
          if (isLockedByOther(key)) cellElement.dataset.editor = editor;
          else delete cellElement.dataset.editor;
          if (unreadCells.value[key]) cellElement.dataset.unread = "true";
          else delete cellElement.dataset.unread;
        });
      });
    });
  }

  return { cellAuthor, cellEditedAt, fixedCellAuthor, applyImportedCellStyles, syncCellLockBadges };
}
