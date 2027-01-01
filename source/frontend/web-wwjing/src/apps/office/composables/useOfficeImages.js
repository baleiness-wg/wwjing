import { reactive, ref } from "vue";
import { getImage } from "../api/office.js";
import { officeUrl } from "../../../shared/api/services.js";
import { useOfficeSession } from "./useOfficeSession.js";
import { readClipboardImageFiles, prepareImageBlob, insertPlainText, editorText, imageExtension } from "../utils/cell-editor.js";

// 图片加载、上传、预览与编辑器中的图片同步。
export function useOfficeImages({ session = useOfficeSession(), fitColumnWidth, updateCell, flushEditingCell } = {}) {
  const { topics, activeTopic, activeTopicId, imagesByCell, cellKey, hideSelection } = session.sheet;
  const { activeRoomId, roomPassword, roomHeaders } = session.room;
  const { officeHeaderName } = session.identity;
  const { isLockedByOther } = session.collab;
  const { send } = session.connection;
  const { failures } = session;
  const imageUrls = reactive({});
  const imageLoading = new Set();
  const imageQueue = [];
  const imagePreviewUrl = ref("");
  const imageReadTimers = new Map();
  const transparentImage = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
  let activeImageLoads = 0;
  let lastImageTap = 0;

  function resetImageState() {
    imagePreviewUrl.value = "";
    for (const timer of imageReadTimers.values()) window.clearTimeout(timer);
    imageReadTimers.clear();
    imageQueue.length = 0;
    for (const url of Object.values(imageUrls)) URL.revokeObjectURL(url);
    Object.keys(imageUrls).forEach((key) => delete imageUrls[key]);
    imageLoading.clear();
  }

  async function loadImageSource({ image, roomId }) {
    try {
      const response = await getImage(image.id, roomHeaders(roomId, roomPassword.value));
      if (!response.ok) return;
      const blob = await response.blob();
      if (roomId !== activeRoomId.value || imageUrls[image.id]) return;
      const url = URL.createObjectURL(blob);
      imageUrls[image.id] = url;
      document.querySelectorAll(`img[data-image-id="${image.id}"]`).forEach((element) => { element.src = url; });
    } catch { /* 图片加载失败时保留占位图 */ }
  }

  function pumpImageQueue() {
    while (activeImageLoads < 4 && imageQueue.length) {
      const job = imageQueue.shift();
      activeImageLoads += 1;
      loadImageSource(job).finally(() => {
        activeImageLoads -= 1;
        imageLoading.delete(job.image.id);
        pumpImageQueue();
      });
    }
  }

  function ensureImageLoaded(image) {
    if (!image?.id || image.data || imageUrls[image.id] || imageLoading.has(image.id)) return;
    const roomId = activeRoomId.value;
    if (!roomId) return;
    imageLoading.add(image.id);
    imageQueue.push({ image, roomId });
    pumpImageQueue();
  }

  function applyCellAuthor(topic, author) {
    if (!topic || !author?.key) return;
    (topic.cellAuthors ||= {})[author.key] = author.name || "";
    if (author.clientId) (topic.cellAuthorIds ||= {})[author.key] = author.clientId;
    if (author.editedAt) (topic.cellEditedAt ||= {})[author.key] = author.editedAt;
  }

  function clearCellAuthor(topic, key) {
    if (!topic || !key) return;
    if (topic.cellAuthors) delete topic.cellAuthors[key];
    if (topic.cellAuthorIds) delete topic.cellAuthorIds[key];
    if (topic.cellEditedAt) delete topic.cellEditedAt[key];
  }

  function hydrateImageAuthors() {
    for (const topic of topics.value) {
      for (const image of topic.images || []) {
        const key = `${image.row}:${image.column}`;
        if (String(topic.cells?.[image.row]?.[image.column] || "").trim()) continue;
        if (topic.cellAuthors?.[key]) continue;
        applyCellAuthor(topic, { key, name: image.authorName, clientId: image.author, editedAt: image.at });
      }
    }
  }

  function buildInlineImageNode(image) {
    const wrap = document.createElement("span");
    wrap.className = "cell-inline-image";
    wrap.contentEditable = "false";
    wrap.dataset.imageId = image.id;
    const img = document.createElement("img");
    img.src = image.data || imageUrls[image.id] || transparentImage;
    img.dataset.imageId = image.id;
    img.alt = "图片";
    img.draggable = false;
    wrap.appendChild(img);
    ensureImageLoaded(image);
    return wrap;
  }

  function editorSignature(value, images) {
    return `${value}||${(images || []).map((image) => image.id).join(",")}`;
  }

  function renderCellEditor(el, { row, column, value, images }) {
    el.dataset.cellKey = cellKey(row, column);
    el.textContent = "";
    if (value) el.appendChild(document.createTextNode(value));
    (images || []).forEach((image) => el.appendChild(buildInlineImageNode(image)));
    el.__editorSig = editorSignature(value, images);
  }

  const vCellEditor = {
    mounted(el, binding) { renderCellEditor(el, binding.value); },
    updated(el, binding) {
      if (document.activeElement === el) return;
      if (el.__editorSig === editorSignature(binding.value.value, binding.value.images)) return;
      renderCellEditor(el, binding.value);
    }
  };

  function currentTopicImages() {
    const topic = activeTopic.value;
    if (!topic) return null;
    topic.images ||= [];
    return topic.images;
  }

  async function pasteCellImages(event, row, column) {
    const files = readClipboardImageFiles(event);
    if (!files.length || !activeRoomId.value || !activeTopicId.value) return;
    event.preventDefault();
    if (isLockedByOther(cellKey(row, column))) {
      failures.report({ level: "warning", code: "image.cell-locked", message: "该单元格正在被其他用户编辑" });
      return;
    }
    if (!currentTopicImages()) return;
    const roomId = activeRoomId.value;
    const topicId = activeTopicId.value;
    try {
      for (const file of files) {
        const blob = await prepareImageBlob(file);
        if (!blob || !String(blob.type || "").startsWith("image/")) {
          failures.report({ level: "warning", code: "image.unsupported-type", message: "仅支持图片文件" });
          continue;
        }
        if (blob.size > 10 * 1024 * 1024) {
          failures.report({ level: "warning", code: "image.too-large", message: "图片过大，请压缩后再粘贴" });
          continue;
        }
        const form = new FormData();
        form.append("topicId", topicId);
        form.append("row", String(row));
        form.append("column", String(column));
        form.append("file", blob, `image.${imageExtension(blob.type)}`);
        const response = await fetch(officeUrl("/api/office/image"), {
          method: "POST",
          headers: { ...roomHeaders(roomId, roomPassword.value), "X-Office-Display-Name": officeHeaderName() },
          body: form
        }).catch(() => null);
        if (!response) {
          failures.report({ level: "error", code: "image.upload-network", message: "图片上传失败，请检查网络" });
          continue;
        }
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.image) {
          failures.report({ level: "error", code: "image.upload-failed", message: result?.msg || "图片上传失败" });
          continue;
        }
        if (roomId !== activeRoomId.value) return;
        const image = result.image;
        imageUrls[image.id] = URL.createObjectURL(blob);
        const topic = activeTopic.value;
        const list = currentTopicImages();
        if (list && !list.some((item) => item.id === image.id)) list.push(image);
        applyCellAuthor(topic, result.author);
        const editor = document.querySelector(`.cell-editor[data-cell-key="${cellKey(row, column)}"]`);
        if (editor && document.activeElement === editor) {
          const node = buildInlineImageNode(image);
          editor.appendChild(node);
          const selection = window.getSelection();
          const range = document.createRange();
          range.setStartAfter(node);
          range.collapse(true);
          selection?.removeAllRanges();
          selection?.addRange(range);
        }
      }
      fitColumnWidth(column, false);
    } catch {
      failures.report({ level: "error", code: "image.paste-failed", message: "图片粘贴失败，请重试" });
    }
  }

  function removeCellImage(topicId, id) {
    const topic = topics.value.find((item) => item.id === topicId);
    const index = topic?.images?.findIndex((image) => image.id === id) ?? -1;
    if (!topic || index < 0) return;
    topic.images.splice(index, 1);
    send({ type: "image:remove", topicId, id });
  }

  function handleCellEditorInput(event, row, column) {
    const editor = event.target;
    const key = cellKey(row, column);
    const present = new Set(Array.from(editor.querySelectorAll(".cell-inline-image")).map((node) => node.dataset.imageId));
    for (const image of imagesByCell.value[key] || []) {
      if (!present.has(image.id)) removeCellImage(activeTopicId.value, image.id);
    }
    updateCell(row - 2, column, editorText(editor));
  }

  function handleCellEditorKeydown(event, row, column) {
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      handleCellEditorInput({ target: event.target }, row, column);
      flushEditingCell();
      event.target.blur();
    }
  }

  async function handleCellEditorPaste(event, row, column) {
    if (readClipboardImageFiles(event).length) { await pasteCellImages(event, row, column); return; }
    const text = event.clipboardData?.getData("text/plain");
    if (text == null) return;
    event.preventDefault();
    insertPlainText(event.target, text);
    handleCellEditorInput({ target: event.target }, row, column);
  }

  function scheduleImageCellHide(row, column) {
    const topic = activeTopic.value;
    const images = imagesByCell.value[`${activeTopicId.value}:${row}:${column}`] || [];
    if (!topic || !images.length) return;
    const key = `${row}:${column}`;
    window.clearTimeout(imageReadTimers.get(key));
    imageReadTimers.set(key, window.setTimeout(() => {
      if (topic.id !== activeTopicId.value) return;
      topic.hiddenCells ||= {};
      topic.hiddenCells[key] = true;
      hideSelection[key] = true;
      send({ type: "cells:hide", topicId: topic.id, cells: [{ row, column }], hidden: true });
      send({
        type: "cells:selection", topicId: topic.id,
        cells: Object.keys(hideSelection).map((item) => {
          const [savedRow, savedColumn] = item.split(":").map(Number);
          return { row: savedRow, column: savedColumn };
        })
      });
      imageReadTimers.delete(key);
    }, 2000));
  }

  function handleCellEditorDblClick(event) {
    const wrap = event.target.closest?.(".cell-inline-image");
    if (!wrap?.dataset.imageId) return;
    const image = (activeTopic.value?.images || []).find((item) => item.id === wrap.dataset.imageId);
    if (image) {
      imagePreviewUrl.value = image.data || imageUrls[image.id] || "";
      scheduleImageCellHide(image.row, image.column);
    }
  }

  function handleCellEditorTouchEnd(event) {
    const wrap = event.target.closest?.(".cell-inline-image");
    if (!wrap?.dataset.imageId) return;
    const now = Date.now();
    if (now - lastImageTap < 350) handleCellEditorDblClick(event);
    lastImageTap = now;
  }

  return {
    imagePreviewUrl, resetImageState, applyCellAuthor, clearCellAuthor, hydrateImageAuthors,
    vCellEditor, scheduleImageCellHide, handleCellEditorInput, handleCellEditorKeydown,
    handleCellEditorPaste, handleCellEditorDblClick, handleCellEditorTouchEnd
  };
}
