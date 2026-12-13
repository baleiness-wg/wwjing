export function normalizeImportedRows(rows) {
  const normalized = rows.slice(0, 500).map((row) => row.slice(0, 26).map((value) => value == null ? "" : String(value)));
  while (normalized.length && normalized[normalized.length - 1].every((value) => !value.trim())) normalized.pop();
  return normalized.length ? normalized : [["导入工作表"], ["列1"]];
}

export function excelColor(color) {
  if (!color) return "";
  if (color.argb?.length === 8) return `#${color.argb.slice(2)}`;
  if (color.rgb) return color.rgb.startsWith("#") ? color.rgb : `#${color.rgb}`;
  return "";
}

export function excelBorder(border) {
  if (!border?.style) return "";
  const colors = excelColor(border.color);
  return `${Math.max(1, border.style === "thick" ? 2 : 1)}px solid ${colors || "#999"}`;
}

export function excelCellStyle(cell) {
  const font = cell.font || {};
  const fill = cell.fill?.type === "pattern" ? excelColor(cell.fill.fgColor) : "";
  return {
    fill,
    color: excelColor(font.color),
    fontFamily: font.name,
    fontSize: font.size,
    bold: Boolean(font.bold),
    italic: Boolean(font.italic),
    underline: Boolean(font.underline),
    horizontal: cell.alignment?.horizontal,
    vertical: cell.alignment?.vertical,
    wrapText: Boolean(cell.alignment?.wrapText),
    borderTop: excelBorder(cell.border?.top),
    borderRight: excelBorder(cell.border?.right),
    borderBottom: excelBorder(cell.border?.bottom),
    borderLeft: excelBorder(cell.border?.left)
  };
}
