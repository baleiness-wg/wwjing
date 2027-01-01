import { excelCellStyle, normalizeImportedRows } from "../utils/excel.js";
import { useOfficeSession } from "./useOfficeSession.js";

// 工作表切换、命名、导入和初始化；数据通过现有实时连接提交。
export function useSheetActions({ session = useOfficeSession(), applyImportedCellStyles } = {}) {
  const { topics, activeTopic, activeTopicId, roomAttributes, columns, rowHeights, hideMode, hideSelection } = session.sheet;
  const { saveState } = session.collab;
  const { send } = session.connection;
  const { failures } = session;

  // 切换当前工作表：同步页签、列、草稿选区与导入样式。
  function selectTopic(topic) {
    if (!topic || !Array.isArray(topic.cells) || topic.cells.length < 3) return;
    activeTopicId.value = topic.id;
    hideMode.value = false;
    Object.keys(hideSelection).forEach((key) => delete hideSelection[key]);
    const savedSelection = roomAttributes.value?.office?.hideSelections?.[topic.id] || [];
    savedSelection.forEach((cell) => { hideSelection[`${cell.row}:${cell.column}`] = true; });
    columns.value = topic.cells[1] || [];
    if (topic.rowHeights) rowHeights.value = topic.rowHeights;
    applyImportedCellStyles?.();
  }

  function addTopic() {
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const count = topics.value.filter((topic) => topic.name.startsWith(date)).length + 1;
    const name = window.prompt("新建页面名称", `${date}-${count}`);
    if (name?.trim()) send({ type: "topic:create", name: name.trim() });
  }

  function renameTopic(topic) {
    const name = window.prompt("编辑页面名称", topic.name);
    if (name?.trim() && name.trim() !== topic.name) {
      topic.name = name.trim().slice(0, 80);
      send({ type: "topic:rename", topicId: topic.id, name: topic.name });
    }
  }

  function deleteTopic(topic) {
    if (!topic || topics.value.length <= 1) {
      failures.report({ level: "warning", code: "sheet.topic-last", message: "至少需要保留一个页面" });
      return;
    }
    if (!window.confirm(`确定删除页面“${topic.name}”吗？页面中的内容和图片都会删除。`)) return;
    send({ type: "topic:delete", topicId: topic.id });
  }

  async function importExcel(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !activeTopic.value) return;
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (!['xlsx', 'xlsm'].includes(extension)) {
      failures.report({ level: "warning", code: "sheet.import-file-type", message: "请选择 .xlsx 或 .xlsm 文件" });
      return;
    }
    try {
      const { default: ExcelJS } = await import("exceljs");
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await file.arrayBuffer());
      const worksheet = workbook.worksheets[0];
      if (!worksheet) {
        failures.report({ level: "warning", code: "sheet.import-no-sheet", message: "Excel 文件没有可导入的工作表" });
        return;
      }
      const values = [];
      const cellStyles = {};
      worksheet.eachRow({ includeEmpty: true }, (row) => {
        const cells = [];
        for (let column = 1; column <= Math.min(26, worksheet.columnCount); column += 1) {
          const value = row.getCell(column).value;
          cellStyles[`${row.number - 1}:${column - 1}`] = excelCellStyle(row.getCell(column));
          cells.push(value && typeof value === "object" && "text" in value ? value.text : value);
        }
        values.push(cells);
      });
      const cells = normalizeImportedRows(values);
      if (!window.confirm(`导入“${file.name}”将覆盖当前工作表，是否继续？`)) return;
      const columnWidths = Array.from({ length: Math.min(26, worksheet.columnCount) }, (_, index) => Math.max(42, Math.min(800, (worksheet.getColumn(index + 1).width || 10) * 8)));
      const rowHeights = {};
      worksheet.eachRow({ includeEmpty: true }, (row) => { if (row.height) rowHeights[row.number - 1] = Math.max(22, row.height * 1.35); });
      send({ type: "sheet:replace", topicId: activeTopicId.value, cells, cellStyles, columnWidths, rowHeights, imported: true, requestId: `${Date.now()}-${Math.random().toString(36).slice(2)}` });
      saveState.value = "导入中";
    } catch (error) {
      failures.report({ level: "error", code: "sheet.import-failed", message: `Excel 导入失败：${error.message || "文件格式无效"}`, detail: error });
    }
  }

  async function clearCurrentSheet() {
    if (!activeTopic.value) return;
    if (!window.confirm("确定初始化当前页面吗？当前页面内容会被替换为标准混淆数据。")) return;
    saveState.value = "初始化中";
    send({ type: "sheet:initialize", topicId: activeTopicId.value, requestId: `${Date.now()}-${Math.random().toString(36).slice(2)}` });
  }

  return { selectTopic, addTopic, renameTopic, deleteTopic, importExcel, clearCurrentSheet };
}
