import { nextTick } from "vue";
import { useOfficeSession } from "./useOfficeSession.js";

// 管理表格尺寸、列宽测量与滚动加载。
export function useSheetLayout({ session = useOfficeSession() } = {}) {
  const { columns, topics, imagesByCell, sheetColumns, visibleRowCount, columnWidths, rowHeights, formatEditedAt } = session.sheet;
  const { send } = session.connection;
  let resizingColumn = null;
  let resizeStartX = 0;
  let resizeStartWidth = 0;
  let resizingRow = null;
  let resizeStartY = 0;
  let resizeStartHeight = 28;
  let fitColumnsTimer = null;
  let scrollFrame = null;

  function beginResize(index, event) {
    event.preventDefault();
    resizingColumn = index;
    resizeStartX = event.clientX;
    resizeStartWidth = columnWidths.value[index] || 58;
    window.addEventListener("mousemove", resizeColumn);
    window.addEventListener("mouseup", endResize);
  }

  function resizeColumn(event) {
    if (resizingColumn === null) return;
    columnWidths.value[resizingColumn] = Math.max(42, resizeStartWidth + event.clientX - resizeStartX);
  }

  function endResize() {
    if (resizingColumn !== null) send({ type: "column:resize", index: resizingColumn, width: columnWidths.value[resizingColumn] });
    resizingColumn = null;
    window.removeEventListener("mousemove", resizeColumn);
    window.removeEventListener("mouseup", endResize);
  }

  function imageWidthForColumn(index) {
    let total = 0;
    for (const [key, images] of Object.entries(imagesByCell.value)) {
      if (!images?.length || Number(key.split(":")[2]) !== index) continue;
      total = Math.max(total, images.reduce((sum) => sum + 28 + 4, 0));
    }
    return total ? Math.min(800, Math.ceil(total + 28)) : 0;
  }

  function fitColumnWidth(index, broadcast = true) {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    context.font = "12px Arial, Microsoft YaHei, sans-serif";
    const values = [columns.value[index] || ""];
    topics.value.forEach((topic) => topic.cells?.forEach((row, rowIndex) => {
      if (rowIndex === 0) return;
      const value = row?.[index] == null ? "" : String(row[index]);
      const author = topic.cellAuthors?.[`${rowIndex}:${index}`];
      const editedAt = topic.cellEditedAt?.[`${rowIndex}:${index}`];
      const time = editedAt ? formatEditedAt(editedAt) : "";
      const lines = value.split("\n");
      values.push(`${author || ""} ${time} ${lines[0]}`, ...lines.slice(1));
    }));
    let longest = 0;
    new Set(values).forEach((value) => { longest = Math.max(longest, context.measureText(value).width); });
    const textWidth = Math.min(260, Math.max(42, Math.ceil(longest + 16)));
    const width = Math.max(textWidth, imageWidthForColumn(index));
    columnWidths.value[index] = Math.max(Number(columnWidths.value[index]) || 58, width);
    if (broadcast) send({ type: "column:resize", index, width: columnWidths.value[index] });
  }

  function applyLocalImageWidths() {
    if (!Object.keys(imagesByCell.value).length) return;
    sheetColumns.value.forEach((_, index) => {
      const width = imageWidthForColumn(index);
      if (width > (columnWidths.value[index] || 0)) columnWidths.value[index] = width;
    });
  }

  function fitAllColumnWidths(broadcast = false) {
    sheetColumns.value.forEach((_, index) => fitColumnWidth(index, broadcast));
  }

  function cancelFitColumns() {
    if (fitColumnsTimer === null) return;
    if (fitColumnsTimer.idle && typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(fitColumnsTimer.handle);
    else window.clearTimeout(fitColumnsTimer.handle);
    fitColumnsTimer = null;
  }

  function flushFitColumns() {
    if (fitColumnsTimer) fitAllColumnWidths(true);
    cancelFitColumns();
  }

  function scheduleFitAllColumnWidths(broadcast = false) {
    cancelFitColumns();
    const run = () => { fitColumnsTimer = null; fitAllColumnWidths(broadcast); };
    if (typeof window.requestIdleCallback === "function") {
      fitColumnsTimer = { idle: true, handle: window.requestIdleCallback(run, { timeout: 500 }) };
    } else {
      fitColumnsTimer = { idle: false, handle: window.setTimeout(run, 100) };
    }
  }

  function beginRowResize(rowIndex, event) {
    event.preventDefault();
    resizingRow = rowIndex;
    resizeStartY = event.clientY;
    resizeStartHeight = rowHeights.value[rowIndex] || 28;
    window.addEventListener("mousemove", resizeRow);
    window.addEventListener("mouseup", endRowResize);
  }

  function resizeRow(event) {
    if (resizingRow === null) return;
    rowHeights.value[resizingRow] = Math.max(22, resizeStartHeight + event.clientY - resizeStartY);
  }

  function endRowResize() {
    resizingRow = null;
    window.removeEventListener("mousemove", resizeRow);
    window.removeEventListener("mouseup", endRowResize);
  }

  function fillVisibleSheet(attempt = 0) {
    if (attempt > 2) return;
    const run = () => nextTick(() => {
      const element = document.querySelector(".sheet-scroll");
      if (!element || element.clientHeight <= 0 || element.scrollHeight > element.clientHeight + 240) return;
      visibleRowCount.value += 15;
      if (attempt < 2) fillVisibleSheet(attempt + 1);
    });
    if (attempt === 0) run();
    else if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 300 });
    else window.setTimeout(run, 60);
  }

  function handleOfficeScroll(event) {
    if (!event.target?.classList?.contains("sheet-scroll") || scrollFrame !== null) return;
    const element = event.target;
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = null;
      if (element.scrollTop + element.clientHeight >= element.scrollHeight - 240) visibleRowCount.value += 25;
    });
  }

  function disposeSheetLayout() {
    flushFitColumns();
    if (scrollFrame !== null) window.cancelAnimationFrame(scrollFrame);
    endResize();
    endRowResize();
  }

  return {
    beginResize, endResize, beginRowResize, endRowResize,
    fitColumnWidth, applyLocalImageWidths, scheduleFitAllColumnWidths, flushFitColumns,
    fillVisibleSheet, handleOfficeScroll, disposeSheetLayout
  };
}
