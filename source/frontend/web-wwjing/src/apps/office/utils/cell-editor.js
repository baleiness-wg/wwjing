// 与 Vue 状态无关的单元格 DOM 操作。
export function readClipboardImageFiles(event) {
  const files = Array.from(event.clipboardData?.items || [])
    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
    .map((item) => item.getAsFile()).filter(Boolean);
  if (!files.length) files.push(...Array.from(event.clipboardData?.files || []).filter((file) => file.type.startsWith("image/")));
  return files;
}

export async function prepareImageBlob(file) {
  if (file.size <= 400 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const max = 1400;
    const scale = Math.min(1, max / Math.max(bitmap.width || 1, bitmap.height || 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((bitmap.width || 1) * scale));
    canvas.height = Math.max(1, Math.round((bitmap.height || 1) * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return await new Promise((resolve) => canvas.toBlob((blob) => resolve(blob || file), "image/jpeg", 0.82));
  } catch { return file; }
}

export function placeCaretAtEnd(el) {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function insertPlainText(el, text) {
  const selection = window.getSelection();
  if (!selection || !selection.rangeCount || !el.contains(selection.anchorNode)) {
    el.appendChild(document.createTextNode(text));
    placeCaretAtEnd(el);
    return;
  }
  const range = selection.getRangeAt(0);
  range.deleteContents();
  const node = document.createTextNode(text);
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

// 提取单元格文本，忽略内联图片节点。
export function editorText(el) {
  let text = "";
  const walk = (node) => {
    if (node.nodeType === Node.TEXT_NODE) { text += node.nodeValue; return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.classList?.contains("cell-inline-image")) return;
    if (node.nodeName === "BR") { text += "\n"; return; }
    const block = node.nodeName === "DIV" || node.nodeName === "P";
    if (block && text && !text.endsWith("\n")) text += "\n";
    node.childNodes.forEach(walk);
    if (block && !text.endsWith("\n")) text += "\n";
  };
  el.childNodes.forEach(walk);
  return text;
}

export function imageExtension(mime) {
  return { "image/png": "png", "image/webp": "webp", "image/gif": "gif" }[String(mime || "").toLowerCase()] || "jpg";
}
