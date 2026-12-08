<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { changePassword } from "../../../shared/api/auth";

const columns = ref([]);
const topics = ref([]);
const rooms = ref([]);
const activeRoomId = ref(localStorage.getItem("office_active_room") || "");
const pendingRoomId = ref("");
const roomListCollapsed = ref(true);
const roomPassword = ref(localStorage.getItem(`office_room_password:${activeRoomId.value}`) || "");
const roomPasswordInput = ref("");
const roomPasswordDialogVisible = ref(false);
const roomPasswordLoading = ref(false);
const roomPasswordTarget = ref(null);
const roomPasswordForm = reactive({ currentPassword: "", newPassword: "" });
const importFileInput = ref(null);

const officeHeaderName = () => encodeURIComponent(currentDisplayName.value);
const roomDialogVisible = ref(false);
const roomDialogMode = ref("enter");
const roomName = ref("");
const pendingRoom = ref(null);
const roomActionLoading = ref(false);
const activeTopicId = ref("");
const roomAttributes = ref({});
const hideMode = ref(false);
const hideSelection = reactive({});
const lastOtherEdit = ref(null);
const latestOtherEditByRoom = reactive({});
const pendingNoticeByRoom = reactive({});
const noticeTarget = ref(null);
const user = ref({ name: "用户" });
const guestName = ref(localStorage.getItem("office_guest_name") || `游客${Math.floor(100000 + Math.random() * 900000)}`);
localStorage.setItem("office_guest_name", guestName.value);
let officeClientId = "";
const officeIdentityReady = ref(false);
const officeIdentityError = ref("");
let officeGuestIdentity = null;
const officeAccount = ref(null);
let officeSessionToken = "";
let officeIdentityPending = null;
let officeDisposed = false;
const officeCredentialKey = "office_guest_identity_v1";
const officeSessionKey = "office_account_session_v1";
const officeResetKey = "office_guest_identity_reset_v1";

function officeIdentityHeaders(identity = officeGuestIdentity) {
  if (officeSessionToken && identity === officeGuestIdentity) return { "X-Office-Session": officeSessionToken };
  return identity ? { "X-Office-Guest-Id": identity.id, "X-Office-Guest-Credential": identity.credential } : {};
}

async function initializeOfficeIdentity() {
  if (officeIdentityPending) return officeIdentityPending;
  officeIdentityReady.value = false;
  officeIdentityError.value = "";
  officeIdentityPending = (async () => {
    const initialize = async () => {
      const savedSession = localStorage.getItem(officeSessionKey);
      if (savedSession) {
        const session = JSON.parse(savedSession);
        if (!/^[A-Za-z0-9_-]{43}$/.test(session.token || "")) throw new Error("Office 登录凭证损坏，请联系管理员处理");
        const response = await fetch("/api/office/guest", { cache: "no-store", headers: { "X-Office-Session": session.token } });
        if (response.status === 401) throw new Error("Office 登录状态已失效，请联系管理员处理");
        if (!response.ok) throw new Error("无法验证 Office 登录状态，请检查服务连接");
        const user = await response.json();
        if (user.type !== "user" || !user.username || !user.id) throw new Error("Office 登录状态无效");
        const mainToken = localStorage.getItem("wwjing_token");
        if (mainToken) {
          const response = await fetch("/api/office/token-login", { method: "POST", cache: "no-store", headers: { Authorization: mainToken, "X-Office-Session": session.token } });
          if (!response.ok) throw new Error("无法验证鲸界登录状态");
          const refreshed = await response.json();
          if (!refreshed.user?.id || !refreshed.user?.username || !/^[A-Za-z0-9_-]{43}$/.test(refreshed.token || "")) throw new Error("Office 登录响应无效");
          localStorage.setItem(officeSessionKey, JSON.stringify({ token: refreshed.token }));
          localStorage.setItem("office_room_list_owner_v1", `user:${refreshed.user.id}`);
          return { account: { id: `user:${refreshed.user.id}`, username: refreshed.user.username }, token: refreshed.token };
        }
        localStorage.removeItem(officeCredentialKey);
        localStorage.removeItem("office_pending_renames");
        localStorage.setItem("office_room_list_owner_v1", user.id);
        return { account: user, token: session.token };
      }
      const mainToken = localStorage.getItem("wwjing_token");
      if (mainToken) {
        const savedGuest = localStorage.getItem(officeCredentialKey);
        let guest;
        if (savedGuest) {
          try { guest = JSON.parse(savedGuest); } catch { throw new Error("本地游客凭证损坏，无法迁移"); }
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(guest?.id || "") || !/^[A-Za-z0-9_-]{43}$/.test(guest?.credential || "")) throw new Error("本地游客凭证损坏，无法迁移");
        }
        const response = await fetch("/api/office/token-login", { method: "POST", cache: "no-store", headers: { Authorization: mainToken, ...officeIdentityHeaders(guest) } });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.message || "无法验证鲸界登录状态");
        if (!result.user?.id || !result.user?.username || !/^[A-Za-z0-9_-]{43}$/.test(result.token || "")) throw new Error("Office 登录响应无效");
        if (!localStorage.getItem(officeResetKey)) {
          const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index));
          keys.filter((key) => key?.startsWith("office_room_password:")).forEach((key) => localStorage.removeItem(key));
          localStorage.removeItem("office_joined_rooms");
          localStorage.removeItem("office_active_room");
          localStorage.removeItem("office_pending_renames");
          localStorage.removeItem("office_display_name");
          localStorage.setItem(officeResetKey, "1");
        }
        const account = { id: `user:${result.user.id}`, username: result.user.username, type: "user" };
        localStorage.setItem(officeSessionKey, JSON.stringify({ token: result.token }));
        localStorage.removeItem(officeCredentialKey);
        localStorage.removeItem("office_pending_renames");
        localStorage.setItem("office_room_list_owner_v1", account.id);
        return { account, token: result.token };
      }
      let identity;
      const saved = localStorage.getItem(officeCredentialKey);
      if (saved) {
        try { identity = JSON.parse(saved); } catch { throw new Error("本地游客凭证损坏，请恢复原有凭证"); }
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(identity?.id || "") || !/^[A-Za-z0-9_-]{43}$/.test(identity?.credential || "")) throw new Error("本地游客凭证损坏，请恢复原有凭证");
        const response = await fetch("/api/office/guest", { cache: "no-store", headers: officeIdentityHeaders(identity) });
        if (response.status === 401) throw new Error("游客凭证无效，请恢复原有凭证");
        if (!response.ok) throw new Error("无法验证游客身份，请检查服务连接");
        if ((await response.json()).id !== identity.id) throw new Error("游客身份验证结果不匹配");
      } else {
        const response = await fetch("/api/office/guest", { method: "POST", cache: "no-store" });
        if (!response.ok) throw new Error("无法创建游客身份，请检查服务连接");
        identity = await response.json();
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(identity?.id || "") || !/^[A-Za-z0-9_-]{43}$/.test(identity?.credential || "")) throw new Error("服务端游客凭证无效");
        localStorage.setItem(officeCredentialKey, JSON.stringify(identity));
      }
      if (!localStorage.getItem(officeResetKey)) {
        // 本次升级清除旧房间及其本地入口，不清除其他业务数据。
        const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index));
        keys.filter((key) => key?.startsWith("office_room_password:")).forEach((key) => localStorage.removeItem(key));
        localStorage.removeItem("office_joined_rooms");
        localStorage.removeItem("office_active_room");
        localStorage.removeItem("office_client_id");
        localStorage.removeItem("office_pending_renames");
        localStorage.removeItem("office_display_name");
        displayName.value = "";
        localStorage.setItem(officeResetKey, "1");
      }
      // 不同游客身份不能继承先前浏览器中保存的私有房间入口。
      const ownerKey = "office_room_list_owner_v1";
      if (localStorage.getItem(ownerKey) && localStorage.getItem(ownerKey) !== identity.id) {
        const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index));
        keys.filter((key) => key?.startsWith("office_room_password:")).forEach((key) => localStorage.removeItem(key));
        localStorage.removeItem("office_joined_rooms");
        localStorage.removeItem("office_active_room");
        localStorage.removeItem("office_pending_renames");
        localStorage.removeItem("office_display_name");
        displayName.value = "";
      }
      localStorage.setItem(ownerKey, identity.id);
      // 未配置登录昵称时使用服务端唯一 ID 的短格式作为游客显示名。
      guestName.value = `游客${identity.id.slice(0, 8)}`;
      localStorage.setItem("office_guest_name", guestName.value);
      localStorage.setItem("office_guest_name_id", identity.id);
      return identity;
    };
    // 浏览器锁保证同一浏览器的多个标签不会同时注册不同身份。
    if (!navigator.locks?.request) throw new Error("浏览器不支持跨标签身份同步，请更新浏览器");
    return navigator.locks.request("office-guest-registration", initialize);
  })();
  try {
    const identity = await officeIdentityPending;
    if (officeDisposed) return;
    officeAccount.value = identity.account || null;
    officeSessionToken = identity.token || "";
    officeGuestIdentity = identity.account ? null : identity;
    officeClientId = identity.account
      ? (String(identity.account.id).startsWith("user:") ? String(identity.account.id) : `user:${identity.account.id}`)
      : (String(identity.id).startsWith("guest:") ? String(identity.id) : `guest:${identity.id}`);
    if (!identity.account) guestName.value = `游客${identity.id.slice(0, 8)}`;
    officeIdentityReady.value = true;
    officeIdentityError.value = "";
    activeRoomId.value = localStorage.getItem("office_active_room") || "";
    roomPassword.value = localStorage.getItem(`office_room_password:${activeRoomId.value}`) || "";
    if (activeRoomId.value && roomPassword.value) {
      pendingRoomId.value = activeRoomId.value;
      activateRoom(activeRoomId.value, roomPassword.value);
    }
    loadRooms();
  } catch (error) {
    roomConnectionSequence += 1;
    snapshotSequence += 1;
    window.clearTimeout(reconnectTimer);
    socket.value?.close();
    socket.value = null;
    officeGuestIdentity = null;
    officeSessionToken = "";
    officeAccount.value = null;
    officeIdentityReady.value = false;
    roomDialogVisible.value = false;
    if (!officeDisposed) officeIdentityError.value = error.message || "游客身份初始化失败，请检查网络后重试";
  } finally { officeIdentityPending = null; }
}
const displayName = ref(localStorage.getItem("office_display_name") || "");
function getLoggedInUsername() {
  if (!localStorage.getItem("wwjing_token")) return "";
  try {
    const username = JSON.parse(localStorage.getItem("wwjing_user") || "null")?.username;
    return typeof username === "string" ? username.trim().slice(0, 40) : "";
  } catch {
    return "";
  }
}
const currentDisplayName = computed(() => officeAccount.value?.username || displayName.value || guestName.value);
const defaultDocumentTitle = document.title || "Whaleland";
let titleFlashTimer;
let titleFlashIndex = 0;
let hasUnreadOfficeNotice = false;
const selectedCell = ref("A1");
const locatedLatestCell = ref("");
const socket = ref(null);
const columnWidths = ref([58, 58, 180, 380, 58, 58, 58, ...Array(19).fill(58)]);
const resizingColumn = ref(null);
const resizeStartX = ref(0);
const resizeStartWidth = ref(0);
const rowHeights = ref({});
const resizingRow = ref(null);
const resizeStartY = ref(0);
const resizeStartHeight = ref(28);
const activeTopic = computed(() => topics.value.find((topic) => topic.id === activeTopicId.value));
const imagesByCell = computed(() => {
  const map = {};
  for (const topic of topics.value) {
    for (const image of topic.images || []) {
      const key = `${topic.id}:${image.row}:${image.column}`;
      (map[key] ||= []).push(image);
    }
  }
  return map;
});
const imageUrls = reactive({});
const imageLoading = new Set();
const imageQueue = [];
let activeImageLoads = 0;
const MAX_IMAGE_LOADS = 4;
const imagePreviewUrl = ref("");
let lastImageTap = 0;
const imageReadTimers = new Map();
const transparentImage = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";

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
    const response = await fetch(`/api/office/image/${encodeURIComponent(image.id)}`, {
      cache: "force-cache",
      headers: roomHeaders(roomId, roomPassword.value)
    });
    if (!response.ok) return;
    const blob = await response.blob();
    if (roomId !== activeRoomId.value || imageUrls[image.id]) return;
    const url = URL.createObjectURL(blob);
    imageUrls[image.id] = url;
    document.querySelectorAll(`img[data-image-id="${image.id}"]`).forEach((element) => { element.src = url; });
  } catch { /* 图片加载失败时保留占位图 */ }
}

function pumpImageQueue() {
  while (activeImageLoads < MAX_IMAGE_LOADS && imageQueue.length) {
    const job = imageQueue.shift();
    activeImageLoads += 1;
    loadImageSource(job).finally(() => {
      activeImageLoads -= 1;
      imageLoading.delete(job.image.id);
      pumpImageQueue();
    });
  }
}

// 快照只包含图片元数据，渲染到单元格时按需加载，并限制并发避免拖慢首屏。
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

// 兼容旧数据：只有图片没有文字、且没有单元格作者时，用图片作者补齐左侧 ID。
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

function readClipboardImageFiles(event) {
  const files = Array.from(event.clipboardData?.items || [])
    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
    .map((item) => item.getAsFile()).filter(Boolean);
  if (!files.length) files.push(...Array.from(event.clipboardData?.files || []).filter((file) => file.type.startsWith("image/")));
  return files;
}

// 大图先等比缩小再转 JPEG Blob，降低上传体积。
async function prepareImageBlob(file) {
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

function placeCaretAtEnd(el) {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

function insertPlainText(el, text) {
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
function editorText(el) {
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

// 单元格富文本编辑：文本与图片在同一行内，光标可移动，退格/删除由浏览器原生处理。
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

function imageExtension(mime) {
  return { "image/png": "png", "image/webp": "webp", "image/gif": "gif" }[String(mime || "").toLowerCase()] || "jpg";
}

async function pasteCellImages(event, row, column) {
  const files = readClipboardImageFiles(event);
  if (!files.length || !activeRoomId.value || !activeTopicId.value) return;
  event.preventDefault();
  if (cellLocks.value[cellKey(row, column)] && cellLocks.value[cellKey(row, column)] !== currentDisplayName.value) {
    ElMessage.warning("该单元格正在被其他用户编辑");
    return;
  }
  if (!currentTopicImages()) return;
  const roomId = activeRoomId.value;
  const topicId = activeTopicId.value;
  try {
    for (const file of files) {
      const blob = await prepareImageBlob(file);
      if (!blob || !String(blob.type || "").startsWith("image/")) { ElMessage.warning("仅支持图片文件"); continue; }
      if (blob.size > 10 * 1024 * 1024) { ElMessage.warning("图片过大，请压缩后再粘贴"); continue; }
      const form = new FormData();
      form.append("topicId", topicId);
      form.append("row", String(row));
      form.append("column", String(column));
      form.append("file", blob, `image.${imageExtension(blob.type)}`);
      const response = await fetch("/api/office/image", {
        method: "POST",
        headers: { ...roomHeaders(roomId, roomPassword.value), "X-Office-Display-Name": officeHeaderName() },
        body: form
      }).catch(() => null);
      if (!response) { ElMessage.error("图片上传失败，请检查网络"); continue; }
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.image) { ElMessage.error(result?.message || "图片上传失败"); continue; }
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
  } catch { ElMessage.error("图片粘贴失败，请重试"); }
}

function removeCellImage(topicId, id) {
  const topic = topics.value.find((item) => item.id === topicId);
  const index = topic?.images?.findIndex((image) => image.id === id) ?? -1;
  if (!topic || index < 0) return;
  topic.images.splice(index, 1);
  send({ type: "image:remove", topicId, id });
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

function handleCellEditorInput(event, row, column) {
  const editor = event.target;
  const key = cellKey(row, column);
  const present = new Set(Array.from(editor.querySelectorAll(".cell-inline-image")).map((node) => node.dataset.imageId));
  const topicId = activeTopicId.value;
  for (const image of imagesByCell.value[key] || []) {
    if (!present.has(image.id)) removeCellImage(topicId, image.id);
  }
  updateCell(row - 2, column, editorText(editor));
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
      type: "cells:selection",
      topicId: topic.id,
      cells: Object.keys(hideSelection).map((item) => {
        const [savedRow, savedColumn] = item.split(":").map(Number);
        return { row: savedRow, column: savedColumn };
      })
    });
    imageReadTimers.delete(key);
  }, 2000));
}

function handleCellEditorTouchEnd(event) {
  const wrap = event.target.closest?.(".cell-inline-image");
  if (!wrap?.dataset.imageId) return;
  const now = Date.now();
  if (now - lastImageTap < 350) handleCellEditorDblClick(event);
  lastImageTap = now;
}

const importedSheet = computed(() => Boolean(activeTopic.value?.imported));
const activeRoomName = computed(() => {
  const roomId = pendingRoomId.value || activeRoomId.value;
  return rooms.value.find((room) => room.id === roomId)?.name || "未进入房间";
});
const title = computed(() => activeTopic.value?.cells[0]?.[0] || "Book1");
const dataRows = computed(() => activeTopic.value?.cells?.slice(2) || []);
const visibleRowCount = ref(15);
const rows = computed(() => {
  const data = dataRows.value.slice(0, visibleRowCount.value);
  return [...data, ...Array.from({ length: Math.max(0, visibleRowCount.value - data.length) }, () => [])];
});
const sheetColumns = computed(() => Array.from(
  { length: Math.max(26, columns.value.length) },
  (_, index) => columns.value[index] || `列${String.fromCharCode(65 + index)}`
));
const sheetWidth = computed(() => 34 + sheetColumns.value.reduce((sum, _, index) => sum + (Number(columnWidths.value[index]) || 58), 0));
const editedTimeFormatter = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" });
let scrollFrame = null;
let badgeSyncPending = false;

function beginResize(index, event) {
  event.preventDefault();
  resizingColumn.value = index;
  resizeStartX.value = event.clientX;
  resizeStartWidth.value = columnWidths.value[index] || 58;
  window.addEventListener("mousemove", resizeColumn);
  window.addEventListener("mouseup", endResize);
}

function resizeColumn(event) {
  if (resizingColumn.value === null) return;
  columnWidths.value[resizingColumn.value] = Math.max(42, resizeStartWidth.value + event.clientX - resizeStartX.value);
}

function endResize() {
  if (resizingColumn.value !== null) send({ type: "column:resize", index: resizingColumn.value, width: columnWidths.value[resizingColumn.value] });
  resizingColumn.value = null;
  window.removeEventListener("mousemove", resizeColumn);
  window.removeEventListener("mouseup", endResize);
}

function fitColumnWidth(index, broadcast = true) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  context.font = "12px Arial, Microsoft YaHei, sans-serif";
  const values = [columns.value[index] || ""];
  topics.value.forEach((topic) => topic.cells?.forEach((row, rowIndex) => {
    // 标题横跨所有列，不参与单列宽度计算；作者信息与正文首行同行。
    if (rowIndex === 0) return;
    const value = row?.[index] == null ? "" : String(row[index]);
    const author = topic.cellAuthors?.[`${rowIndex}:${index}`];
    const editedAt = topic.cellEditedAt?.[`${rowIndex}:${index}`];
    const time = editedAt ? formatEditedAt(editedAt) : "";
    const lines = value.split("\n");
    values.push(`${author || ""} ${time} ${lines[0]}`, ...lines.slice(1));
  }));
  let longest = 0;
  const measured = new Set(values);
  measured.forEach((value) => { longest = Math.max(longest, context.measureText(value).width); });
  // 长消息优先在单元格内换行，避免一次输入把整列撑得过宽。
  const textWidth = Math.min(260, Math.max(42, Math.ceil(longest + 16)));
  const width = Math.max(textWidth, imageWidthForColumn(index));
  columnWidths.value[index] = Math.max(Number(columnWidths.value[index]) || 58, width);
  // 图片只存在于本机，列宽同步时只广播文字所需宽度，避免影响其他用户。
  if (broadcast) send({ type: "column:resize", index, width: columnWidths.value[index] });
}

// 图片横向排列不换行，按图片实际宽度计算所需列宽。
function imageWidthForColumn(index) {
  let total = 0;
  for (const [key, images] of Object.entries(imagesByCell.value)) {
    if (!images?.length) continue;
    if (Number(key.split(":")[2]) !== index) continue;
    total = Math.max(total, images.reduce((sum) => sum + 28 + 4, 0));
  }
  return total ? Math.min(800, Math.ceil(total + 28)) : 0;
}

// 快照或他人列宽同步后，重新按图片撑开列宽，避免图片被挤到第二行。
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

let fitColumnsTimer = null;
function cancelFitColumns() {
  if (fitColumnsTimer === null) return;
  if (fitColumnsTimer.idle && typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(fitColumnsTimer.handle);
  else window.clearTimeout(fitColumnsTimer.handle);
  fitColumnsTimer = null;
}
function scheduleFitAllColumnWidths(broadcast = false) {
  cancelFitColumns();
  const run = () => { fitColumnsTimer = null; fitAllColumnWidths(broadcast); };
  // 空闲时测量列宽，避免首屏同步测量大量单元格。
  if (typeof window.requestIdleCallback === "function") {
    fitColumnsTimer = { idle: true, handle: window.requestIdleCallback(run, { timeout: 500 }) };
  } else {
    fitColumnsTimer = { idle: false, handle: window.setTimeout(run, 100) };
  }
}

function beginRowResize(rowIndex, event) {
  event.preventDefault();
  resizingRow.value = rowIndex;
  resizeStartY.value = event.clientY;
  resizeStartHeight.value = rowHeights.value[rowIndex] || 28;
  window.addEventListener("mousemove", resizeRow);
  window.addEventListener("mouseup", endRowResize);
}

function resizeRow(event) {
  if (resizingRow.value === null) return;
  rowHeights.value[resizingRow.value] = Math.max(22, resizeStartHeight.value + event.clientY - resizeStartY.value);
}

function endRowResize() {
  resizingRow.value = null;
  window.removeEventListener("mousemove", resizeRow);
  window.removeEventListener("mouseup", endRowResize);
}
const statusText = computed(() => `${dataRows.value.length} 行 · ${columns.value.length} 列 · 实时协作`);

function handleSheetScroll(event) {
  const element = event.target;
  if (element.scrollTop + element.clientHeight >= element.scrollHeight - 240) visibleRowCount.value += 25;
}

function fillVisibleSheet(attempt = 0) {
  if (attempt > 2) return;
  const run = () => nextTick(() => {
    const element = document.querySelector(".sheet-scroll");
    if (!element || element.clientHeight <= 0 || element.scrollHeight > element.clientHeight + 240) return;
    visibleRowCount.value += 15;
    if (attempt < 2) fillVisibleSheet(attempt + 1);
  });
  // 首屏先渲染 15 行，剩余补齐放到浏览器空闲时，避免阻塞首次绘制。
  if (attempt === 0) run();
  else if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 300 });
  else window.setTimeout(run, 60);
}

function handleOfficeScroll(event) {
  if (!event.target?.classList?.contains("sheet-scroll") || scrollFrame !== null) return;
  const element = event.target;
  scrollFrame = window.requestAnimationFrame(() => {
    scrollFrame = null;
    handleSheetScroll({ target: element });
  });
}

function cellInlineStyle(row, column) {
  const style = activeTopic.value?.cellStyles?.[`${row}:${column}`];
  if (!style) return undefined;
  return {
    backgroundColor: style.fill,
    color: style.color,
    fontFamily: style.fontFamily,
    fontSize: style.fontSize ? `${style.fontSize}px` : undefined,
    fontWeight: style.bold ? "700" : undefined,
    fontStyle: style.italic ? "italic" : undefined,
    textDecoration: style.underline ? "underline" : undefined,
    textAlign: style.horizontal,
    verticalAlign: style.vertical,
    whiteSpace: style.wrapText ? "normal" : "nowrap",
    borderTop: style.borderTop,
    borderRight: style.borderRight,
    borderBottom: style.borderBottom,
    borderLeft: style.borderLeft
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
        if (!style) return;
        Object.assign(cellElement.style, cellInlineStyle(rowIndex - 1, columnIndex - 1));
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
        const editor = cellLocks.value[`${activeTopicId.value}:${rowIndex + 2}:${columnIndex}`];
        if (editor && editor !== currentDisplayName.value) cellElement.dataset.editor = editor;
        else delete cellElement.dataset.editor;
        const key = `${activeTopicId.value}:${rowIndex + 2}:${columnIndex}`;
        if (unreadCells.value[key]) cellElement.dataset.unread = "true";
        else delete cellElement.dataset.unread;
      });
    });
  });
}

const lockedCellDetails = computed(() => Object.entries(cellLocks.value)
  .filter(([, name]) => name && name !== currentDisplayName.value)
  .map(([key, name]) => {
    const [, row, column] = key.split(":");
    return `${name} · ${String.fromCharCode(65 + Number(column))}${Number(row) + 1}`;
  }));
const connectionText = ref("连接中");
const onlineCount = ref(null);
const onlineMembers = ref([]);
function identifyOfficeDevice(info) {
  const ua = String(info?.userAgent || "");
  let browser = "未知浏览器";
  if (/Edg(?:e|A|iOS)?\//i.test(ua)) browser = "Edge";
  else if (/SamsungBrowser\//i.test(ua)) browser = "Samsung Internet";
  else if (/(?:OPR|OPT|Opera)\//i.test(ua)) browser = "Opera";
  else if (/(?:Firefox|FxiOS)\//i.test(ua)) browser = "Firefox";
  else if (/(?:Chrome|CriOS)\//i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua)) browser = "Safari";
  let deviceType = "unknown";
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && Number(info?.maxTouchPoints) > 1) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) deviceType = "tablet";
  else if (/(?:iPhone|iPod|Android.+Mobile|Windows Phone)/i.test(ua)) deviceType = "phone";
  else if (/(?:Windows NT|Macintosh|Mac OS X|X11|Linux)/i.test(ua)) deviceType = "desktop";
  return { browser, deviceType };
}
const officeDevice = identifyOfficeDevice(typeof navigator === "undefined" ? null : navigator);
function officeDeviceLabel(member) {
  const browser = ["Edge", "Chrome", "Firefox", "Safari", "Opera", "Samsung Internet"].includes(member.browser) ? member.browser : "未知浏览器";
  const type = { desktop: "电脑", phone: "手机", tablet: "平板", unknown: "未知设备" }[member.deviceType] || "未知设备";
  return `${browser} · ${type}`;
}
const displayedOnlineMembers = computed(() => {
  const counts = new Map();
  const indices = new Map();
  onlineMembers.value.forEach((member) => counts.set(member.name, (counts.get(member.name) || 0) + 1));
  return onlineMembers.value.map((member) => {
    const index = (indices.get(member.name) || 0) + 1;
    indices.set(member.name, index);
    return { ...member, label: `${member.name}${counts.get(member.name) > 1 ? `（${index}）` : ""}${member.clientId && member.clientId === officeClientId ? "（我）" : ""}`, deviceLabel: officeDeviceLabel(member) };
  });
});
const editingCell = ref(null);
const editingOriginalValue = ref("");
const editingLockSent = ref(false);
const cellLocks = ref({});
const unreadCells = ref({});
const unreadCount = computed(() => Object.keys(unreadCells.value).length);
const roomUnreadCounts = reactive({});
const roomActivityMarkers = reactive({});
let roomActivityGeneration = 0;
let roomActivityPollInFlight = false;
const lastCellUpdateRevisions = new Map();
const drafts = reactive({});
const pendingLocalValues = reactive({});
const pendingUpdates = reactive({});
const pendingCellSaves = new Map();
const cellSaveVersions = new Map();
const failedCellSaves = new Set();
const saveState = ref("已同步");
const passwordDialogVisible = ref(false);
const passwordLoading = ref(false);
const passwordForm = reactive({ currentPassword: "", newPassword: "", confirmPassword: "" });
watch(cellLocks, syncCellLockBadges, { deep: true });
watch(unreadCells, syncCellLockBadges, { deep: true });
watch(unreadCells, () => {
  if (activeRoomId.value) roomUnreadCounts[activeRoomId.value] = unreadCount.value;
}, { deep: true });
watch(activeTopicId, syncCellLockBadges);
watch(() => activeTopic.value?.cellAuthors, syncCellLockBadges, { deep: true });
watch(currentDisplayName, syncCellLockBadges);
watch(visibleRowCount, syncCellLockBadges);
let snapshotTimer;
let snapshotSequence = 0;
let lastSnapshotRevision = null;
let appliedTopicsRevision = null;
let reconnectTimer;
let reconnectDelay = 1000;
let roomConnectionSequence = 0;
let roomEntrySequence = 0;
const cancelledRoomEntries = new Set();
let snapshotInFlight = null;
let snapshotFallbackTimer;
let roomEntryFallbackTimer = null;
let previousRoomRef = null;
let roomSnapshotReady = false;
let renameInFlight = false;

function send(message) {
  if (socket.value?.readyState === WebSocket.OPEN) socket.value.send(JSON.stringify(message));
}

function resetRoomState() {
  resetImageState();
  onlineCount.value = null;
  onlineMembers.value = [];
  Object.keys(drafts).forEach((key) => delete drafts[key]);
  Object.keys(pendingLocalValues).forEach((key) => delete pendingLocalValues[key]);
  Object.keys(pendingUpdates).forEach((key) => delete pendingUpdates[key]);
  Object.keys(unreadCells.value).forEach((key) => delete unreadCells.value[key]);
  lastCellUpdateRevisions.clear();
  failedCellSaves.clear();
  editingCell.value = null;
  editingOriginalValue.value = "";
  editingLockSent.value = false;
  cellLocks.value = {};
  topics.value = [];
  roomAttributes.value = {};
  activeTopicId.value = "";
  columns.value = [];
  visibleRowCount.value = 15;
  hideMode.value = false;
  Object.keys(hideSelection).forEach((key) => delete hideSelection[key]);
  lastOtherEdit.value = null;
}

function isOwnAuthor(author) {
  if (!author) return true;
  return author === currentDisplayName.value;
}

function isOwnEdit(clientId, author) {
  return clientId ? clientId === officeClientId : isOwnAuthor(author);
}

function roomHeaders(roomId, password) {
  return {
    Authorization: "",
    ...officeIdentityHeaders(),
    "X-Office-Room": roomId,
    "X-Office-Password": encodeURIComponent(password),
    "X-Office-Password-Encoding": "uri"
  };
}

function officeIsBackground() {
  return document.visibilityState !== "visible" || !document.hasFocus();
}

const officeMessage = ref("");
let officeMessageTimer;
let desktopOfficeMessage;
let desktopOfficeMessageTimer;
const notificationPermission = ref("Notification" in window ? Notification.permission : "unsupported");
const notificationButtonText = computed(() => notificationPermission.value === "granted" ? "测试通知" : notificationPermission.value === "denied" ? "通知已禁用" : notificationPermission.value === "unsupported" ? "通知不可用" : "开启通知");
let lastNotificationError = false;

function showDesktopOfficeNotification(body, target = null) {
  if (!("Notification" in window) || Notification.permission !== "granted") return false;
  try {
    desktopOfficeMessage = new Notification("Office 协作", { body, tag: "office-update" });
    desktopOfficeMessage.onclick = () => {
      window.focus();
      if (target) {
        noticeTarget.value = target;
        locateOfficeNotice();
      }
    };
    desktopOfficeMessage.onerror = () => { lastNotificationError = true; ElMessage.error("系统通知发送失败，请检查浏览器和系统通知设置"); };
    const currentNotice = desktopOfficeMessage;
    desktopOfficeMessageTimer = window.setTimeout(() => {
      currentNotice.close();
      if (desktopOfficeMessage === currentNotice) desktopOfficeMessage = null;
    }, 5000);
    lastNotificationError = false;
    return true;
  } catch {
    lastNotificationError = true;
    return false;
  }
}

async function configureOfficeNotifications() {
  if (!("Notification" in window)) return ElMessage.warning("当前浏览器不支持桌面通知");
  notificationPermission.value = Notification.permission;
  if (notificationPermission.value === "default") {
    try { notificationPermission.value = await Notification.requestPermission(); }
    catch { return ElMessage.error("无法申请通知权限，请检查浏览器设置"); }
  }
  if (notificationPermission.value === "denied") return ElMessage.warning("浏览器已禁止通知，请在网站权限中允许通知");
  if (notificationPermission.value !== "granted") return ElMessage.warning("尚未允许通知，请在浏览器提示中选择允许");
  window.clearTimeout(desktopOfficeMessageTimer);
  desktopOfficeMessage?.close?.();
  if (!showDesktopOfficeNotification("桌面通知已开启")) return ElMessage.error("系统通知发送失败，请检查浏览器和系统通知设置");
  showOfficeMessage("", "已发送测试通知，请检查系统通知设置");
}

function notifyOffice(message, body) {
  if (isOwnEdit(message.clientId, message.user)) return;
  if (message.topicId && Number.isInteger(message.row) && Number.isInteger(message.column)) {
    noticeTarget.value = { roomId: activeRoomId.value, topicId: message.topicId, row: message.row, column: message.column };
  }
  window.clearTimeout(officeMessageTimer);
  window.clearTimeout(desktopOfficeMessageTimer);
  officeMessage.value = "";
  desktopOfficeMessage?.close?.();
  desktopOfficeMessage = null;
  if (document.visibilityState === "visible") {
    showOfficeMessage(message.user, body);
  }
  if (officeIsBackground()) flashDocumentTitle(message.user, body);
  notificationPermission.value = "Notification" in window ? Notification.permission : "unsupported";
  const errorAlreadyShown = lastNotificationError;
  if (message.topicId && Number.isInteger(message.row) && Number.isInteger(message.column)) {
    pendingNoticeByRoom[activeRoomId.value] = noticeTarget.value;
  }
  if (notificationPermission.value === "granted" && !showDesktopOfficeNotification(`${message.user}：${body}`, noticeTarget.value) && !errorAlreadyShown) {
    ElMessage.error("系统通知发送失败，请检查浏览器和系统通知设置");
  }
}

function notifyOtherRoom(message) {
  if (!message.roomId || message.roomId === activeRoomId.value) return;
  const target = {
    roomId: message.roomId,
    topicId: message.topicId,
    row: message.row,
    column: message.column,
    user: message.user,
    text: message.text
  };
  noticeTarget.value = target;
  roomUnreadCounts[message.roomId] = (roomUnreadCounts[message.roomId] || 0) + 1;
  pendingNoticeByRoom[message.roomId] = target;
  const body = `${message.user || "房间成员"}：${message.kind === "chat" ? message.text : "有新的编辑"}`;
  showOfficeMessage(message.roomName || "其他房间", body);
  flashDocumentTitle(message.roomName || "其他房间", body);
  notificationPermission.value = "Notification" in window ? Notification.permission : "unsupported";
  const errorAlreadyShown = lastNotificationError;
  if (notificationPermission.value === "granted" && !showDesktopOfficeNotification(`${message.roomName || "其他房间"}：${body}`, target) && !errorAlreadyShown) {
    ElMessage.error("系统通知发送失败，请检查浏览器和系统通知设置");
  }
}

async function pollOtherRoomActivity() {
  if (!officeIdentityReady.value || !rooms.value.length || roomActivityPollInFlight) return;
  const generation = roomActivityGeneration;
  roomActivityPollInFlight = true;
  try {
    await Promise.all(rooms.value
      .filter((room) => room.id !== activeRoomId.value && localStorage.getItem(`office_room_password:${room.id}`))
      .map(async (room) => {
        const password = localStorage.getItem(`office_room_password:${room.id}`);
        const response = await fetch("/api/office/snapshot", {
          cache: "no-store",
          headers: roomHeaders(room.id, password)
        }).catch(() => null);
        if (!response?.ok) return;
        const snapshot = await response.json().catch(() => null);
        const latest = snapshot?.attributes?.office?.latestActivity || snapshot?.attributes?.office?.latestEdit;
        const activityAt = latest?.at || latest?.editedAt;
        if (!latest || !activityAt) return;
        const marker = `${latest.kind || "edit"}:${latest.topicId}:${latest.row ?? ""}:${latest.column ?? ""}:${activityAt}`;
        const previous = roomActivityMarkers[room.id];
        roomActivityMarkers[room.id] = marker;
        if (generation !== roomActivityGeneration) return;
        if (previous && previous !== marker) {
          notifyOtherRoom({
            roomId: room.id,
            roomName: room.name,
            topicId: latest.topicId,
            row: latest.row,
            column: latest.column,
            user: latest.user,
            clientId: latest.clientId,
            kind: latest.kind || "edit",
            text: latest.text
          });
        }
      }));
  } finally {
    roomActivityPollInFlight = false;
  }
}

function locateOfficeNotice() {
  const target = noticeTarget.value;
  if (!target) return;
  if (target.roomId !== activeRoomId.value) {
    const room = rooms.value.find((item) => item.id === target.roomId);
    if (!room) return ElMessage.info("该房间不在当前列表中，请先搜索并进入");
    const password = localStorage.getItem(`office_room_password:${room.id}`) || "";
    pendingNoticeByRoom[room.id] = target;
    enterRoom(room);
    return;
  }
  lastOtherEdit.value = target;
  latestOtherEditByRoom[activeRoomId.value] = target;
  locateLatestOtherEdit();
  roomUnreadCounts[activeRoomId.value] = 0;
  delete pendingNoticeByRoom[activeRoomId.value];
  officeMessage.value = "";
}

function showOfficeMessage(author, body) {
  window.clearTimeout(officeMessageTimer);
  officeMessage.value = author ? `${author}：${body}` : body;
  officeMessageTimer = window.setTimeout(() => { officeMessage.value = ""; }, 3000);
}

function flashDocumentTitle(author, body) {
  if (!officeIsBackground()) return;
  hasUnreadOfficeNotice = true;
  window.clearInterval(titleFlashTimer);
  titleFlashIndex = 0;
  const alertTitle = `● ${author}：${body}`;
  titleFlashTimer = window.setInterval(() => {
    document.title = titleFlashIndex++ % 2 === 0 ? alertTitle : defaultDocumentTitle;
  }, 700);
}

function clearOfficeTitleNotice() {
  if (officeIsBackground() || !hasUnreadOfficeNotice) return;
  hasUnreadOfficeNotice = false;
  window.clearInterval(titleFlashTimer);
  document.title = defaultDocumentTitle;
}

function resumeOffice() {
  if (document.visibilityState !== "visible") return;
  notificationPermission.value = "Notification" in window ? Notification.permission : "unsupported";
  if (hasUnreadOfficeNotice && !officeMessage.value) {
    window.clearTimeout(officeMessageTimer);
    showOfficeMessage("房间成员", "后台有新的编辑，请查看表格");
  }
  clearOfficeTitleNotice();
  if (!officeIdentityReady.value || !activeRoomId.value) return;
  loadSnapshotForCurrentRoom();
  if (!socket.value || socket.value.readyState === WebSocket.CLOSED || socket.value.readyState === WebSocket.CLOSING) {
    window.clearTimeout(reconnectTimer);
    connect();
  }
}

const notifiedEdits = new Map();
function rememberEdit(topicId, key, editedAt) {
  if (editedAt) notifiedEdits.set(`${topicId}:${key}`, editedAt);
}

function notifySnapshotUpdate(snapshot, suppress = false) {
  const baseline = lastSnapshotRevision === null || suppress;
  if (!baseline && Number.isFinite(snapshot.revision) && snapshot.revision <= lastSnapshotRevision) return;
  if (suppress) notifiedEdits.clear();
  let latest = null;
  for (const topic of snapshot.topics || []) {
    for (const [key, editedAt] of Object.entries(topic.cellEditedAt || {})) {
      const eventKey = `${topic.id}:${key}`;
      const previous = notifiedEdits.get(eventKey);
      const author = topic.cellAuthors?.[key];
      const clientId = topic.cellAuthorIds?.[key];
      if (!baseline && previous !== editedAt && !isOwnEdit(clientId, author) && (!latest || Number(editedAt) > Number(latest.editedAt))) latest = { author, clientId, editedAt, topicId: topic.id, row: Number(key.split(":")[0]), column: Number(key.split(":")[1]) };
      rememberEdit(topic.id, key, editedAt);
    }
  }
  lastSnapshotRevision = snapshot.revision ?? 0;
  if (latest) {
    lastOtherEdit.value = { ...latest, roomId: activeRoomId.value };
    latestOtherEditByRoom[activeRoomId.value] = lastOtherEdit.value;
    notifyOffice({ user: latest.author, clientId: latest.clientId }, "已完成编辑");
  }
}

function updateLockFallback(row, column, locked, topicId = activeTopicId.value, roomId = activeRoomId.value, password = roomPassword.value) {
  return fetch("/api/office/lock", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...roomHeaders(roomId, password),
      "X-Office-Display-Name": officeHeaderName(),
    },
    body: JSON.stringify({ topicId, row, column, locked })
  }).catch(() => {});
}

function cellKey(row, column) {
  return `${activeTopicId.value}:${row}:${column}`;
}

function markCellRead(key) {
  delete unreadCells.value[key];
}

function beginCellEdit(row, column) {
  const key = cellKey(row, column);
  if (cellLocks.value[key] && cellLocks.value[key] !== currentDisplayName.value) return false;
  // 进入任意编辑态后视为正在查看房间内容，清除当前房间未读边框。
  Object.keys(unreadCells.value).forEach((unreadKey) => delete unreadCells.value[unreadKey]);
  editingCell.value = key;
  editingOriginalValue.value = activeTopic.value?.cells?.[row]?.[column] || "";
  drafts[key] = editingOriginalValue.value;
  editingLockSent.value = false;
  return true;
}

function endCellEdit(row, column, value) {
  updateCell(row - 2, column, value, true);
  const key = cellKey(row, column);
  delete cellLocks.value[key];
  editingCell.value = null;
  send({ type: "cell:unlock", topicId: activeTopicId.value, row, column });
  updateLockFallback(row, column, false);
}

async function updateCellFallback(topicId, row, column, value, roomId = activeRoomId.value, password = roomPassword.value) {
  const response = await fetch("/api/office/cell", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...roomHeaders(roomId, password),
      "X-Office-Display-Name": officeHeaderName()
    },
    body: JSON.stringify({ topicId, row, column, value })
  }).catch(() => null);
  return Boolean(response?.ok);
}

function selectTopic(topic) {
  if (!topic || !Array.isArray(topic.cells) || topic.cells.length < 3) return;
  activeTopicId.value = topic.id;
  hideMode.value = false;
  Object.keys(hideSelection).forEach((key) => delete hideSelection[key]);
  const savedSelection = roomAttributes.value?.office?.hideSelections?.[topic.id] || [];
  savedSelection.forEach((cell) => { hideSelection[`${cell.row}:${cell.column}`] = true; });
  columns.value = topic.cells[1] || [];
  if (topic.rowHeights) rowHeights.value = topic.rowHeights;
  applyImportedCellStyles();
}

async function loadSnapshotForCurrentRoom() {
  if (!activeRoomId.value) return;
  if (snapshotInFlight?.roomId === activeRoomId.value && snapshotInFlight.sequence === snapshotSequence) return snapshotInFlight.promise;
  const sequence = ++snapshotSequence;
  const connectionSequence = roomConnectionSequence;
  const snapshotWasReady = roomSnapshotReady;
  const roomId = activeRoomId.value;
  const promise = (async () => {
    const response = await fetch("/api/office/snapshot", {
      cache: "no-store",
      headers: roomHeaders(roomId, roomPassword.value)
    }).catch(() => null);
    if (response?.status === 403 && !roomSnapshotReady && roomId === activeRoomId.value) {
      resolveRoomConnectionFailure(roomId, connectionSequence);
      return;
    }
    if (!response?.ok || sequence !== snapshotSequence || roomId !== activeRoomId.value || connectionSequence !== roomConnectionSequence) return;
    const snapshot = await response.json().catch(() => null);
    if (!snapshot || sequence !== snapshotSequence || roomId !== activeRoomId.value || connectionSequence !== roomConnectionSequence || (!snapshotWasReady && roomSnapshotReady)) return;
    applySnapshot(snapshot);
  })();
  snapshotInFlight = { roomId, sequence, promise };
  try { await promise; } finally {
    if (snapshotInFlight?.promise === promise) snapshotInFlight = null;
  }
}

function applySnapshot(snapshot) {
  if (Number.isFinite(snapshot.revision) && lastSnapshotRevision !== null && snapshot.revision < lastSnapshotRevision) return;
  if (snapshot.room?.id === activeRoomId.value) rememberRoom(snapshot.room);
  notifySnapshotUpdate(snapshot);
  for (const localKey of new Set([...Object.keys(pendingLocalValues), ...Object.keys(drafts)])) {
    const parts = localKey.split(":");
    const column = Number(parts.pop());
    const row = Number(parts.pop());
    const topicId = parts.join(":");
    const topic = snapshot.topics?.find((item) => item.id === topicId);
    if (!topic || !Array.isArray(topic.cells)) continue;
    const hasDraft = Object.prototype.hasOwnProperty.call(drafts, localKey);
    const value = hasDraft ? drafts[localKey] : pendingLocalValues[localKey];
    const key = `${row}:${column}`;
    const isPending = Object.prototype.hasOwnProperty.call(pendingLocalValues, localKey);
    const serverValue = topic.cells[row]?.[column];
    const serverConfirms = !hasDraft && String(serverValue ?? "") === String(value ?? "") &&
      (!String(value ?? "").trim() || (topic.cellAuthors?.[key] && topic.cellAuthorIds?.[key] === officeClientId));
    if (serverConfirms) {
      if (!failedCellSaves.has(localKey)) delete pendingLocalValues[localKey];
      continue;
    }
    topic.cells[row] ||= [];
    topic.cells[row][column] = value;
    // 待确认的内容和作者是一组数据，不能被旧快照拆开覆盖。
    if (isPending && !serverConfirms) {
      const localTopic = topics.value.find((item) => item.id === topicId);
      for (const field of ["cellAuthors", "cellAuthorIds", "cellEditedAt"]) {
        const localValue = localTopic?.[field]?.[key];
        if (localValue !== undefined) (topic[field] ||= {})[key] = localValue;
        else if (topic[field]) delete topic[field][key];
      }
    }
  }
  if (!snapshot.topics?.[0]?.cells?.length) {
    ElMessage.error("房间没有可用表格数据");
    return;
  }
  for (const [key, pending] of fixedCellWriteTimers) {
    const topic = snapshot.topics.find((item) => item.id === pending.topicId);
    if (topic) {
      (topic.cellAuthors ||= {})[`${pending.row}:${pending.column}`] = currentDisplayName.value;
      (topic.cellAuthorIds ||= {})[`${pending.row}:${pending.column}`] = officeClientId;
    }
  }
  const initialSnapshot = !roomSnapshotReady;
  roomSnapshotReady = true;
  user.value = { ...snapshot.user, name: currentDisplayName.value };
  if (snapshot.type === "snapshot" && socket.value?.readyState === WebSocket.OPEN) connectionText.value = "实时";
  const revision = Number.isFinite(snapshot.revision) ? snapshot.revision : null;
  // 用 revision 判断是否需要替换工作表，避免对大体积单元格和图片数据做 JSON 字符串比较。
  const topicsChanged = initialSnapshot || revision === null || revision !== appliedTopicsRevision;
  if (topicsChanged) {
    topics.value = snapshot.topics;
    appliedTopicsRevision = revision;
    hydrateImageAuthors();
  }
  roomAttributes.value = snapshot.attributes || {};
  const persistedLatestEdit = roomAttributes.value?.office?.latestEdit;
  if (persistedLatestEdit?.topicId && Number.isInteger(persistedLatestEdit.row) && Number.isInteger(persistedLatestEdit.column)) {
    lastOtherEdit.value = { ...persistedLatestEdit, roomId: activeRoomId.value };
    latestOtherEditByRoom[activeRoomId.value] = lastOtherEdit.value;
  }
  const savedSelection = roomAttributes.value?.office?.hideSelections?.[activeTopicId.value] || [];
  Object.keys(hideSelection).forEach((key) => delete hideSelection[key]);
  savedSelection.forEach((cell) => { hideSelection[`${cell.row}:${cell.column}`] = true; });
  const locks = snapshot.locks || {};
  if (JSON.stringify(cellLocks.value) !== JSON.stringify(locks)) cellLocks.value = locks;
  if (editingCell.value) cellLocks.value[editingCell.value] = currentDisplayName.value;
  if (snapshot.columnWidths && JSON.stringify(columnWidths.value) !== JSON.stringify(snapshot.columnWidths)) columnWidths.value = snapshot.columnWidths;
  applyLocalImageWidths();
  const selectedTopic = topics.value.find((topic) => topic.id === activeTopicId.value);
  const pendingNotice = pendingNoticeByRoom[activeRoomId.value];
  const noticeTopic = pendingNotice && topics.value.find((topic) => topic.id === pendingNotice.topicId);
  const defaultTopic = topics.value[topics.value.length - 1];
  const topicToSelect = noticeTopic || (initialSnapshot ? defaultTopic : selectedTopic) || defaultTopic;
  if (topicsChanged && topicToSelect) selectTopic(topicToSelect);
  if (initialSnapshot && pendingNotice?.roomId === activeRoomId.value) {
    lastOtherEdit.value = pendingNotice;
    latestOtherEditByRoom[activeRoomId.value] = pendingNotice;
    nextTick(() => {
      locateLatestOtherEdit();
      delete pendingNoticeByRoom[activeRoomId.value];
      roomUnreadCounts[activeRoomId.value] = 0;
    });
  }
  if (initialSnapshot && selectedTopic && !selectedTopic.imported) scheduleFitAllColumnWidths(false);
  if (initialSnapshot) {
    if (roomEntryFallbackTimer) { window.clearTimeout(roomEntryFallbackTimer); roomEntryFallbackTimer = null; }
    previousRoomRef = null;
    perfMark("snapshot");
    fillVisibleSheet();
  }
}

function connect() {
  if (!activeRoomId.value || (!officeGuestIdentity && !officeSessionToken)) return;
  if (socket.value?.readyState === WebSocket.OPEN || socket.value?.readyState === WebSocket.CONNECTING) return;
  const connectionRoomId = activeRoomId.value;
  const connectionSequence = roomConnectionSequence;
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const protocols = officeSessionToken ? ["office", `office-session.${officeSessionToken}`] : ["office", `office-id.${officeGuestIdentity.id}`, `office-secret.${officeGuestIdentity.credential}`];
  socket.value = new WebSocket(`${protocol}//${window.location.host}/api/office/ws?displayName=${encodeURIComponent(currentDisplayName.value)}&browser=${encodeURIComponent(officeDevice.browser)}&deviceType=${encodeURIComponent(officeDevice.deviceType)}&roomId=${encodeURIComponent(activeRoomId.value)}&password=${encodeURIComponent(roomPassword.value)}`, protocols);
  socket.value.onopen = () => { if (connectionSequence === roomConnectionSequence) { reconnectDelay = 1000; connectionText.value = "实时"; } };
  socket.value.onerror = () => { if (connectionSequence === roomConnectionSequence) connectionText.value = "已加载"; };
  socket.value.onclose = (event) => {
    if (connectionSequence !== roomConnectionSequence || connectionRoomId !== activeRoomId.value) return;
    onlineCount.value = null;
    onlineMembers.value = [];
    renameInFlight = false;
    if (event.code === 4001) {
      if (officeIdentityTransition) return;
      officeIdentityReady.value = false;
      officeIdentityError.value = "游客凭证无效，请恢复原有凭证";
      return;
    }
    if (event.code === 4003) {
      connectionText.value = "连接失败";
      if (cancelledRoomEntries.has(connectionRoomId)) return;
      if (!rooms.value.some((room) => room.id === connectionRoomId) && pendingRoom.value?.id !== connectionRoomId) {
        window.setTimeout(() => {
          if (connectionSequence !== roomConnectionSequence || connectionRoomId !== activeRoomId.value) return;
          const knownRoom = rooms.value.find((room) => room.id === connectionRoomId);
          if (knownRoom) {
            resolveRoomConnectionFailure(connectionRoomId, connectionSequence);
          } else resolveRoomConnectionFailure(connectionRoomId, connectionSequence);
        }, 0);
        return;
      }
      resolveRoomConnectionFailure(connectionRoomId, connectionSequence);
      return;
    }
    connectionText.value = "轮询";
    window.clearTimeout(snapshotFallbackTimer);
    loadSnapshotForCurrentRoom();
    window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(connect, reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, 10000);
  };
  socket.value.onmessage = ({ data }) => {
    if (connectionSequence !== roomConnectionSequence || connectionRoomId !== activeRoomId.value) return;
    const message = JSON.parse(data);
    if (message.type === "snapshot" || message.type === "presence") {
      const count = message.type === "snapshot" ? message.online : message.count;
      if (Number.isInteger(count) && count >= 0) onlineCount.value = Math.max(1, count);
      else if (message.type === "snapshot" && onlineCount.value === null) onlineCount.value = 1;
      onlineMembers.value = Array.isArray(message.members) ? message.members.filter((member) => typeof member?.name === "string" && typeof member?.clientId === "string") : [];
    }
    if (message.type === "room:activity") {
      notifyOtherRoom(message);
      return;
    }
    if (["cell:updated", "cell:draft", "sheet:initialized", "sheet:replaced", "topic:created", "topic:renamed", "topic:deleted", "cells:hidden", "user:renamed", "image:added", "image:removed"].includes(message.type)) snapshotSequence += 1;
    if (message.type === "snapshot") {
      window.clearTimeout(snapshotFallbackTimer);
      if (renameInFlight) return;
      syncPendingRename();
      if (roomSnapshotReady && Number.isFinite(message.revision) && Number.isFinite(lastSnapshotRevision) && message.revision < lastSnapshotRevision) return;
      if (roomSnapshotReady) snapshotSequence += 1;
      applySnapshot(message);
    } else if (message.type === "cell:unlock") {
      delete cellLocks.value[message.key];
    } else if (message.type === "column:resized") {
      columnWidths.value[message.index] = Math.max(Number(columnWidths.value[message.index]) || 58, Number(message.width) || 58);
      applyLocalImageWidths();
    } else if (message.type === "cell:editing" || message.type === "cell:editing-end") {
      if (message.type === "cell:editing") cellLocks.value[message.key] = message.user;
      else delete cellLocks.value[message.key];
    } else if (message.type === "cell:lock-rejected") {
      if (editingCell.value === message.key) editingCell.value = null;
      ElMessage.warning(`${message.user || "其他用户"}正在编辑此单元格`);
    } else if (message.type === "cell:update:ack") {
      if (message.latestEdit?.topicId) {
        lastOtherEdit.value = { ...message.latestEdit, roomId: activeRoomId.value };
        latestOtherEditByRoom[activeRoomId.value] = lastOtherEdit.value;
      }
      if (pendingUpdates[message.requestId]) delete pendingUpdates[message.requestId];
      if (!pendingCellSaves.size && !failedCellSaves.size) saveState.value = "已同步";
    } else if (message.type === "user:rename:ack") {
      const pending = JSON.parse(localStorage.getItem("office_pending_renames") || "[]");
      if (pending[0]?.oldName === message.oldName && pending[0]?.name === message.name) pending.shift();
      localStorage.setItem("office_pending_renames", JSON.stringify(pending));
      renameInFlight = false;
    } else if (message.type === "cell:update:rejected") {
      if (pendingUpdates[message.requestId]) delete pendingUpdates[message.requestId];
      saveState.value = "保存失败";
      ElMessage.error(`${message.user || "其他用户"}已占用此单元格，内容未覆盖`);
    } else if (message.type === "write:rate-limited") {
      saveState.value = "操作过于频繁";
      ElMessage.warning(message.message || "操作过于频繁，请稍后重试");
    } else if (message.type === "office:save-error") {
      saveState.value = "保存失败";
      renameInFlight = false;
      if (message.requestId) delete pendingUpdates[message.requestId];
      ElMessage.error(message.message || "房间保存失败，请稍后重试");
    } else if (message.type === "topic:created") {
      topics.value.push(message.topic);
      selectTopic(message.topic);
      if (message.user !== currentDisplayName.value) notifyOffice({ user: message.user }, `新建了话题“${message.topic.name}”`);
    } else if (message.type === "cell:draft") {
      const topic = topics.value.find((item) => item.id === message.topicId);
      if (!topic || editingCell.value === `${message.topicId}:${message.row}:${message.column}`) return;
      topic.cells[message.row] ||= [];
      topic.cells[message.row][message.column] = message.value;
    } else if (message.type === "image:added") {
      const topic = topics.value.find((item) => item.id === message.topicId);
      if (!topic || !message.image) return;
      topic.images ||= [];
      const isNewImage = !topic.images.some((image) => image.id === message.image.id);
      if (isNewImage) topic.images.push(message.image);
      applyCellAuthor(topic, message.author);
      // 与文字编辑一致：其他人粘贴图片时提示并标记该单元格未读。
      const author = message.author || {};
      if (isNewImage && author.key && !isOwnEdit(author.clientId, author.name)) {
         notifyOffice({ user: author.name, clientId: author.clientId, topicId: message.topicId, row: message.image.row, column: message.image.column }, "粘贴了图片");
        unreadCells.value[`${message.topicId}:${author.key}`] = true;
      }
      applyLocalImageWidths();
    } else if (message.type === "image:removed") {
      const topic = topics.value.find((item) => item.id === message.topicId);
      const index = topic?.images?.findIndex((image) => image.id === message.id) ?? -1;
      if (topic && index >= 0) topic.images.splice(index, 1);
      if (message.clearAuthor) clearCellAuthor(topic, message.authorKey);
    } else if (message.type === "image:error") {
      const topic = topics.value.find((item) => item.id === activeTopicId.value);
      const index = topic?.images?.findIndex((image) => image.id === message.id) ?? -1;
      if (topic && index >= 0) topic.images.splice(index, 1);
      ElMessage.warning(message.message || "图片保存失败");
    } else if (message.type === "sheet:initialized") {
      const topicIndex = topics.value.findIndex((item) => item.id === message.topic.id);
      if (topicIndex >= 0) topics.value[topicIndex] = message.topic;
      if (message.columnWidths) columnWidths.value = message.columnWidths;
      if (message.topic.cellStyles) delete message.topic.cellStyles;
      if (message.topic.imported) delete message.topic.imported;
      if (message.topic.rowHeights) rowHeights.value = message.topic.rowHeights;
      Object.keys(drafts).filter((key) => key.startsWith(`${message.topic.id}:`)).forEach((key) => delete drafts[key]);
      Object.keys(pendingLocalValues).filter((key) => key.startsWith(`${message.topic.id}:`)).forEach((key) => delete pendingLocalValues[key]);
      Object.keys(unreadCells.value).filter((key) => key.startsWith(`${message.topic.id}:`)).forEach((key) => delete unreadCells.value[key]);
      if (message.topic.id === activeTopicId.value) selectTopic(message.topic);
      notifySnapshotUpdate({ topics: topics.value, revision: message.revision }, true);
      saveState.value = "已同步";
    } else if (message.type === "sheet:replaced") {
      const topicIndex = topics.value.findIndex((item) => item.id === message.topic.id);
      if (topicIndex >= 0) topics.value[topicIndex] = message.topic;
      if (message.columnWidths) columnWidths.value = message.columnWidths;
      if (message.rowHeights) rowHeights.value = message.rowHeights;
      Object.keys(drafts).filter((key) => key.startsWith(`${message.topic.id}:`)).forEach((key) => delete drafts[key]);
      Object.keys(pendingLocalValues).filter((key) => key.startsWith(`${message.topic.id}:`)).forEach((key) => delete pendingLocalValues[key]);
      Object.keys(unreadCells.value).filter((key) => key.startsWith(`${message.topic.id}:`)).forEach((key) => delete unreadCells.value[key]);
      if (message.topic.id === activeTopicId.value) selectTopic(message.topic);
      notifySnapshotUpdate({ topics: topics.value, revision: message.revision }, true);
      saveState.value = "已同步";
    } else if (message.type === "user:renamed") {
      for (const topic of topics.value) {
        for (const [key, author] of Object.entries(topic.cellAuthors || {})) {
          if ((message.clientId && topic.cellAuthorIds?.[key] === message.clientId) || (!topic.cellAuthorIds?.[key] && author === message.oldName)) {
            topic.cellAuthors[key] = message.name;
            if (message.clientId) (topic.cellAuthorIds ||= {})[key] = message.newClientId || message.clientId;
          }
        }
      }
    } else if (message.type === "topic:renamed") {
      const topic = topics.value.find((item) => item.id === message.topicId);
      if (topic) topic.name = message.name;
    } else if (message.type === "topic:deleted") {
      const deletedIndex = topics.value.findIndex((item) => item.id === message.topicId);
      if (deletedIndex >= 0) topics.value.splice(deletedIndex, 1);
      if (activeTopicId.value === message.topicId) selectTopic(topics.value[0]);
    } else if (message.type === "topic:delete-rejected") {
      ElMessage.warning(message.message || "页面删除失败");
    } else if (message.type === "cells:hidden") {
      const topic = topics.value.find((item) => item.id === message.topicId);
      if (topic) {
        topic.hiddenCells ||= {};
        (message.cells || []).forEach((cell) => {
          const key = `${cell.row}:${cell.column}`;
          if (message.hidden === false) delete topic.hiddenCells[key];
          else topic.hiddenCells[key] = true;
        });
      }
    } else if (message.type === "cells:selection") {
      if (message.topicId === activeTopicId.value) {
        Object.keys(hideSelection).forEach((key) => delete hideSelection[key]);
        (message.cells || []).forEach((cell) => { hideSelection[`${cell.row}:${cell.column}`] = true; });
      }
    } else if (message.type === "cell:updated") {
      if (message.latestEdit?.topicId) {
        lastOtherEdit.value = { ...message.latestEdit, roomId: activeRoomId.value };
        latestOtherEditByRoom[activeRoomId.value] = lastOtherEdit.value;
      }
      const eventKey = `${message.row}:${message.column}`;
      const updateKey = `${message.topicId}:${eventKey}`;
      const wasNotified = message.editedAt && notifiedEdits.get(`${message.topicId}:${eventKey}`) === message.editedAt;
      const duplicateUpdate = Number.isFinite(message.revision)
        ? lastCellUpdateRevisions.get(updateKey) === message.revision
        : Boolean(wasNotified);
      // HTTP 快照可能先记住同一条编辑；只要实时消息的 revision 更新，就不能因此吞掉新通知。
      const staleRealtimeUpdate = Number.isFinite(message.revision) && Number.isFinite(lastSnapshotRevision) && message.revision <= lastSnapshotRevision;
      if (Number.isFinite(message.revision)) lastCellUpdateRevisions.set(updateKey, message.revision);
      if (message.editedAt) rememberEdit(message.topicId, eventKey, message.editedAt);
      else notifiedEdits.delete(`${message.topicId}:${eventKey}`);
       const isEditing = Boolean(editingCell.value);
       if (!message.suppressUnread && (message.source === "chat" || !staleRealtimeUpdate) && !duplicateUpdate && !isEditing && !isOwnEdit(message.clientId, message.user)) {
        lastOtherEdit.value = { roomId: activeRoomId.value, topicId: message.topicId, row: message.row, column: message.column, editedAt: message.editedAt };
        latestOtherEditByRoom[activeRoomId.value] = lastOtherEdit.value;
        notifyOffice(message, "已完成编辑");
      }
      const topic = topics.value.find((item) => item.id === message.topicId);
      if (!topic) return;
      const localKey = `${message.topicId}:${message.row}:${message.column}`;
      if (message.clientId === officeClientId && Object.prototype.hasOwnProperty.call(pendingLocalValues, localKey) && (Object.prototype.hasOwnProperty.call(drafts, localKey) || pendingLocalValues[localKey] !== message.value)) return;
      topic.cells[message.row] ||= [];
      topic.cells[message.row][message.column] = message.value;
       if (!message.suppressUnread && (message.source === "chat" || !staleRealtimeUpdate) && !duplicateUpdate && !isEditing && !isOwnEdit(message.clientId, message.user)) unreadCells.value[updateKey] = true;
      fitColumnWidth(message.column, false);
      topic.cellAuthors ||= {};
      topic.cellAuthorIds ||= {};
      if (String(message.value || "").trim()) topic.cellAuthors[`${message.row}:${message.column}`] = message.user;
      else delete topic.cellAuthors[`${message.row}:${message.column}`];
      if (message.clientId && String(message.value || "").trim()) topic.cellAuthorIds[eventKey] = message.clientId;
      else delete topic.cellAuthorIds[eventKey];
      topic.cellEditedAt ||= {};
      if (message.editedAt) topic.cellEditedAt[`${message.row}:${message.column}`] = message.editedAt;
      else delete topic.cellEditedAt[`${message.row}:${message.column}`];
      if (message.clientId === officeClientId && !Object.prototype.hasOwnProperty.call(drafts, localKey) && pendingLocalValues[localKey] === message.value && (!String(message.value ?? "").trim() || (message.user && message.editedAt))) delete pendingLocalValues[localKey];
      if (Number.isFinite(message.revision) && lastSnapshotRevision !== null && message.revision > lastSnapshotRevision + 1) loadSnapshotForCurrentRoom();
      else if (Number.isFinite(message.revision)) lastSnapshotRevision = Math.max(lastSnapshotRevision ?? 0, message.revision);
      if (topic.id === activeTopicId.value && editingCell.value !== `${message.topicId}:${message.row}:${message.column}`) selectTopic(topic);
    }
  };
}

function currentIdentity() {
  const savedUser = JSON.parse(localStorage.getItem("wwjing_user") || "null");
  return savedUser?.username || guestName.value;
}

function updateCell(rowIndex, cellIndex, value, sync = true) {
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
  const connectionSequence = roomConnectionSequence;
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
  // 立即结束本次编辑；保存回调不能操作后来获得焦点的单元格。
  editingCell.value = null;
  editingLockSent.value = false;
  delete drafts[editingKey];
  pendingLocalValues[editingKey] = value;
  topic.cells[row] ||= [];
  topic.cells[row][column] = value;
  topic.cellAuthors ||= {};
  topic.cellEditedAt ||= {};
  const authorKey = `${row}:${column}`;
  // 仅粘贴图片、没有文字的单元格仍需保留左侧作者 ID，不能因清空文字而删除作者。
  const hasImages = (topic.images || []).some((image) => image.row === row && image.column === column);
  if (String(value).trim()) {
    topic.cellAuthors[authorKey] = currentDisplayName.value;
    (topic.cellAuthorIds ||= {})[authorKey] = officeClientId;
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
      if (connectionSequence === roomConnectionSequence && saveState.value === "保存中") {
        saveState.value = failedCellSaves.size ? "保存失败" : pendingCellSaves.size ? "保存中" : "已同步";
      }
    }
  };
  const save = previous.catch(() => {}).then(async () => {
    const sameRoom = connectionSequence === roomConnectionSequence && roomId === activeRoomId.value;
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    if (sameRoom) {
      pendingUpdates[requestId] = { key: editingKey, topicId, row, column, value };
      send({ type: "cell:update", requestId, topicId, row, column, value });
    }
    const saved = await updateCellFallback(topicId, row, column, value, roomId, password);
    const currentRoom = connectionSequence === roomConnectionSequence && roomId === activeRoomId.value;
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

function clearUnreadCell(row, column) {
  delete unreadCells.value[cellKey(row, column)];
}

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
  if (!cells.length) return ElMessage.info("请先选择要隐藏或恢复的单元格");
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

function locateLatestOtherEdit() {
  const target = latestOtherEditByRoom[activeRoomId.value] || lastOtherEdit.value;
  if (!target || target.topicId !== activeTopicId.value) {
    if (target) selectTopic(topics.value.find((topic) => topic.id === target.topicId));
    else return ElMessage.info("暂无最新编辑");
  }
  // 扩展可见行数和切换工作表都会触发渲染，等待两轮更新后再查找目标单元格。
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
  clearUnreadCell(position.row, position.column);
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
  const resizeHandle = event.target.closest?.(".row-resize-handle");
  if (resizeHandle) return;
  const editor = position.cell.querySelector(".cell-editor");
  if (!editor) return;
  // 点击编辑区内部时交给浏览器原生定位光标，图片与文字都可以移动光标。
  if (editor.contains(event.target)) return;
  const previousInput = document.activeElement;
  if (editingCell.value && editingCell.value !== position.key && previousInput?.dataset?.officeUnreadKey === editingCell.value) {
    // 先触发原编辑区 blur，以便输入法结束组合并更新最终草稿。
    previousInput.blur?.();
  }
  editor.focus();
  placeCaretAtEnd(editor);
}

function handleOfficeWindowBlur() {
  if (!officeIdentityReady.value) return;
  flushEditingCell();
  flushFixedCellWrites();
  if (document.activeElement?.dataset?.officeUnreadKey) document.activeElement.blur();
}

function beginCreateRoom() {
  if (!officeIdentityReady.value) return;
  pendingRoom.value = null;
  pendingRoomId.value = "";
  roomDialogMode.value = "create";
  roomName.value = "";
  roomPasswordInput.value = "";
  roomDialogVisible.value = true;
}

function handleFocusIn(event) {
  const input = event.target;
  const isEditor = input.classList?.contains("cell-editor");
  if ((!["INPUT", "TEXTAREA"].includes(input.tagName) && !isEditor) || !activeTopic.value) return;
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
  if (cellLocks.value[key] && cellLocks.value[key] !== currentDisplayName.value) {
    input.blur();
    ElMessage.warning(`${cellLocks.value[key]}正在编辑此单元格`);
    return;
  }
  selectedCell.value = `${String.fromCharCode(65 + column)}${rowIndex + 3}`;
  if (editingCell.value !== key) beginCellEdit(rowIndex + 2, column);
}

const fixedCellWriteTimers = new Map();
const fixedCellSaves = new Set();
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
    (activeTopic.value.cellAuthorIds ||= {})["0:0"] = officeClientId;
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
    (activeTopic.value.cellAuthorIds ||= {})[`1:${cellIndex}`] = officeClientId;
    activeTopic.value.cellEditedAt ||= {};
    activeTopic.value.cellEditedAt[`1:${cellIndex}`] = Date.now();
  }
  columns.value[cellIndex] = value;
  scheduleFixedCellWrite(1, cellIndex, value);
}

function cellAuthor(rowIndex, cellIndex) {
  const key = `${rowIndex + 2}:${cellIndex}`;
  return activeTopic.value?.cellAuthors?.[key] || "";
}

function cellEditedAt(rowIndex, cellIndex) {
  return activeTopic.value?.cellEditedAt?.[`${rowIndex + 2}:${cellIndex}`] || null;
}

function formatEditedAt(value) {
  return value ? editedTimeFormatter.format(new Date(value)) : "";
}

function displayAuthor(rowIndex, cellIndex) {
  const author = cellAuthor(rowIndex, cellIndex);
  const editedAt = activeTopic.value?.cellEditedAt?.[`${rowIndex + 2}:${cellIndex}`];
  return author ? `${author} ${formatEditedAt(editedAt)}` : "";
}

function fixedCellAuthor(rowIndex, cellIndex) {
  const key = `${rowIndex}:${cellIndex}`;
  return activeTopic.value?.cellAuthors?.[key] || "";
}

function cellEditor(row, column) {
  const editor = cellLocks.value[cellKey(row, column)];
  return editor && editor !== currentDisplayName.value ? editor : "";
}

function cellIsLocked(row, column) {
  return Boolean(cellEditor(row, column));
}

function isCellLockedByOther(row, column) {
  return Boolean(cellEditor(row, column));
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
  if (!topic || topics.value.length <= 1) return ElMessage.warning("至少需要保留一个页面");
  if (!window.confirm(`确定删除页面“${topic.name}”吗？页面中的内容和图片都会删除。`)) return;
  send({ type: "topic:delete", topicId: topic.id });
}

function normalizeImportedRows(rows) {
  const normalized = rows.slice(0, 500).map((row) => row.slice(0, 26).map((value) => value == null ? "" : String(value)));
  while (normalized.length && normalized[normalized.length - 1].every((value) => !value.trim())) normalized.pop();
  return normalized.length ? normalized : [["导入工作表"], ["列1"]];
}

function excelColor(color) {
  if (!color) return "";
  if (color.argb?.length === 8) return `#${color.argb.slice(2)}`;
  if (color.rgb) return color.rgb.startsWith("#") ? color.rgb : `#${color.rgb}`;
  return "";
}

function excelBorder(border) {
  if (!border?.style) return "";
  const colors = excelColor(border.color);
  return `${Math.max(1, border.style === "thick" ? 2 : 1)}px solid ${colors || "#999"}`;
}

function excelCellStyle(cell) {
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

async function importExcel(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file || !activeTopic.value) return;
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (!['xlsx', 'xlsm'].includes(extension)) return ElMessage.warning("请选择 .xlsx 或 .xlsm 文件");
  try {
    const { default: ExcelJS } = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());
    const worksheet = workbook.worksheets[0];
    if (!worksheet) return ElMessage.warning("Excel 文件没有可导入的工作表");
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
    ElMessage.error(`Excel 导入失败：${error.message || "文件格式无效"}`);
  }
}

async function clearCurrentSheet() {
  if (!activeTopic.value) return;
  if (!window.confirm("确定初始化当前页面吗？当前页面内容会被替换为标准混淆数据。")) return;
  saveState.value = "初始化中";
  send({ type: "sheet:initialize", topicId: activeTopicId.value, requestId: `${Date.now()}-${Math.random().toString(36).slice(2)}` });
}

async function loadRooms() {
  try {
    const saved = JSON.parse(localStorage.getItem("office_joined_rooms") || "[]");
    rooms.value = Array.isArray(saved) ? saved.filter((room) => typeof room?.id === "string" && typeof room?.name === "string") : [];
  } catch { rooms.value = []; }
  if (activeRoomId.value && !rooms.value.some((room) => room.id === activeRoomId.value)) {
    // 旧版本可能只保存了当前房间 ID；先保留入口，供用户手动移除或重新搜索。
    rooms.value.push({ id: activeRoomId.value, name: "未命名房间", protected: true, unresolved: true });
  }
  if (rooms.value.length) reconcileSavedRooms();
  syncAccountRooms();
  const savedRoomId = localStorage.getItem("office_active_room");
  const savedRoom = rooms.value.find((room) => room.id === savedRoomId);
  if (savedRoomId && !localStorage.getItem(`office_room_password:${savedRoomId}`)) {
    localStorage.removeItem("office_active_room");
    activeRoomId.value = "";
    if (savedRoom) enterRoom(savedRoom);
    return;
  }
  if (savedRoom && !socket.value && !roomActionLoading.value) enterRoom(savedRoom);
}

async function fetchRoomByName(name) {
  const controller = new AbortController();
  let timer;
  try {
    // 同时限制等待响应和读取响应体，避免代理或网络异常时一直占用操作状态。
    return await Promise.race([
      (async () => {
        const response = await fetch(`/api/office/rooms?name=${encodeURIComponent(name)}`, {
          cache: "no-store",
          headers: officeIdentityHeaders(),
          signal: controller.signal
        });
        const result = await response.json().catch(() => null);
        return { response, result };
      })(),
      new Promise((_, reject) => {
        timer = window.setTimeout(() => {
          controller.abort();
          reject(new Error("房间查询超时"));
        }, 10000);
      })
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

async function lookupRoomStatus(room) {
  if (!room?.id || !room?.name || room.unresolved) return "unknown";
  try {
    const { response, result } = await fetchRoomByName(room.name);
    if (response.status === 404 && result?.message === "未找到该房间") return "missing";
    if (!response.ok) return "unknown";
    if (!result?.room?.id || result.room.name !== room.name) return "unknown";
    return result.room.id === room.id ? "exists" : "missing";
  } catch { return "unknown"; }
}

function removeExpiredRoom(room) {
  if (!room?.id) return;
  if (pendingRoomId.value === room.id) {
    roomEntrySequence += 1;
    roomDialogVisible.value = false;
    pendingRoomId.value = "";
    pendingRoom.value = null;
    roomPasswordInput.value = "";
  }
  forgetRoom(room, { discardChanges: true });
}

async function reconcileSavedRooms() {
  const savedRooms = [...rooms.value];
  await Promise.all(savedRooms.map(async (room) => {
    const status = await lookupRoomStatus(room);
    if (status !== "missing" || !rooms.value.some((item) => item.id === room.id && item.name === room.name)) return;
    removeExpiredRoom(room);
  }));
}

async function resolveRoomConnectionFailure(roomId, sequence) {
  const room = rooms.value.find((item) => item.id === roomId) || (pendingRoom.value?.id === roomId ? pendingRoom.value : null);
  const status = await lookupRoomStatus(room);
  if (sequence !== roomConnectionSequence || roomId !== activeRoomId.value || cancelledRoomEntries.has(roomId)) return;
  if (status === "missing") {
    removeExpiredRoom(room);
    ElMessage.warning("房间已失效，已从本地列表移除");
    return;
  }
  if (status === "unknown") {
    connectionText.value = "连接失败";
    ElMessage.error("无法确认房间状态，请检查网络后重试");
    window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(connect, reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, 10000);
    return;
  }
  localStorage.removeItem(`office_room_password:${roomId}`);
  const previous = previousRoomRef;
  previousRoomRef = null;
  if (previous?.id && previous.id !== roomId) {
    ElMessage.error("房间密码错误，已返回原房间");
    activateRoom(previous.id, previous.password);
    return;
  }
  pendingRoomId.value = roomId;
  pendingRoom.value = room;
  roomPasswordInput.value = "";
  roomDialogMode.value = "enter";
  roomDialogVisible.value = true;
  ElMessage.error("房间密码错误，无法进入");
}

function saveRooms() {
  localStorage.setItem("office_joined_rooms", JSON.stringify(rooms.value.map(({ id, name, protected: protectedRoom, unresolved }) => ({ id, name, protected: protectedRoom, ...(unresolved ? { unresolved: true } : {}) }))));
}

function rememberRoom(room) {
  if (!room?.id || !room?.name) return;
  rooms.value = [
    { id: room.id, name: room.name, protected: Boolean(room.protected) },
    ...rooms.value.filter((item) => item.id !== room.id && item.name !== room.name)
  ];
  saveRooms();
}

// 登录账号从服务端拉取自己创建的房间，实现跨设备可见；游客仍只保留本机房间。
async function syncAccountRooms() {
  if (!officeAccount.value || !officeIdentityReady.value) return;
  try {
    const response = await fetch("/api/office/rooms/mine", { cache: "no-store", headers: officeIdentityHeaders() });
    if (!response.ok) return;
    const result = await response.json().catch(() => null);
    if (!Array.isArray(result?.rooms)) return;
    const merged = [...rooms.value];
    for (const room of result.rooms) {
      if (typeof room?.id !== "string" || typeof room?.name !== "string") continue;
      if (merged.some((item) => item.id === room.id || item.name === room.name)) continue;
      merged.push({ id: room.id, name: room.name, protected: Boolean(room.protected) });
    }
    if (merged.length !== rooms.value.length) { rooms.value = merged; saveRooms(); }
  } catch { /* 网络异常时仅保留本地房间 */ }
}

function openRoomSearch() {
  if (!officeIdentityReady.value) return;
  roomEntrySequence += 1;
  pendingRoomId.value = "";
  pendingRoom.value = null;
  roomName.value = "";
  roomPasswordInput.value = "";
  roomDialogMode.value = "search";
  roomDialogVisible.value = true;
}

async function searchRoom() {
  const name = roomName.value.trim();
  if (!name || name.length > 80) return ElMessage.warning("请输入完整房间名称");
  if (roomActionLoading.value) return;
  const sequence = ++roomEntrySequence;
  roomActionLoading.value = true;
  try {
    const { response, result } = await fetchRoomByName(name);
    if (sequence !== roomEntrySequence) return;
    if (!response.ok) return ElMessage.warning(result?.message || `搜索房间失败（${response.status}），请检查服务端连接`);
    if (!result?.room?.id || result.room.name !== name) return ElMessage.error("服务端返回的房间信息无效，请检查服务端连接");
    pendingRoom.value = result.room;
    pendingRoomId.value = result.room.id;
    roomPasswordInput.value = "";
    roomDialogMode.value = "enter";
  } catch (error) {
    if (sequence === roomEntrySequence) ElMessage.error(error.message === "房间查询超时" ? "搜索房间超时，请检查网络或服务端后重试" : "无法连接服务端，请稍后重试");
  } finally { roomActionLoading.value = false; }
}

function forgetRoom(room, { discardChanges = false } = {}) {
  rooms.value = rooms.value.filter((item) => item.id !== room.id);
  saveRooms();
  localStorage.removeItem(`office_room_password:${room.id}`);
  if (activeRoomId.value !== room.id) return;
  if (!discardChanges) {
    flushEditingCell();
    flushFixedCellWrites();
  } else {
    for (const pending of fixedCellWriteTimers.values()) window.clearTimeout(pending.timer);
    fixedCellWriteTimers.clear();
  }
  roomConnectionSequence += 1;
  snapshotSequence += 1;
  window.clearTimeout(reconnectTimer);
  window.clearTimeout(snapshotFallbackTimer);
  socket.value?.close();
  socket.value = null;
  localStorage.removeItem("office_active_room");
  activeRoomId.value = "";
  roomPassword.value = "";
  resetRoomState();
}

async function changeRoomPassword(room) {
  if (!room?.id || roomPasswordLoading.value) return;
  roomPasswordTarget.value = room;
  Object.assign(roomPasswordForm, { currentPassword: "", newPassword: "" });
  roomPasswordDialogVisible.value = true;
}

async function submitRoomPasswordChange() {
  const room = roomPasswordTarget.value;
  const currentPassword = roomPasswordForm.currentPassword;
  const newPassword = roomPasswordForm.newPassword;
  if (!room?.id || roomPasswordLoading.value) return;
  if (!currentPassword || !newPassword) return ElMessage.warning("请输入旧密码和新密码");
  if (newPassword.length < 4) return ElMessage.warning("房间密码至少 4 位");

  roomPasswordLoading.value = true;
  try {
    const response = await fetch(`/api/office/rooms/${encodeURIComponent(room.id)}/password`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...officeIdentityHeaders() },
      body: JSON.stringify({ currentPassword, password: newPassword })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return ElMessage.error(payload.message || payload.error?.message || `修改密码失败（${response.status}）`);
    localStorage.setItem(`office_room_password:${room.id}`, newPassword);
    if (activeRoomId.value === room.id) roomPassword.value = newPassword;
    roomPasswordDialogVisible.value = false;
    showOfficeMessage("", "房间密码已修改");
  } catch {
    ElMessage.error("修改密码失败，请检查网络后重试");
  } finally {
    roomPasswordLoading.value = false;
  }
}

async function changeRoomName(room) {
  if (!room?.id || roomActionLoading.value) return;
  const name = window.prompt("修改房间名", room.name)?.trim();
  if (!name || name === room.name) return;
  if (name.length > 80) return ElMessage.warning("房间名称不能超过 80 个字符");

  roomActionLoading.value = true;
  try {
    const response = await fetch(`/api/office/rooms/${encodeURIComponent(room.id)}/name`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...officeIdentityHeaders() },
      body: JSON.stringify({ name })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return ElMessage.error(payload.message || `修改房间名失败（${response.status}）`);

    const updatedName = payload.room?.name || name;
    rooms.value = rooms.value.map((item) => item.id === room.id ? { ...item, name: updatedName } : item);
    saveRooms();
    if (pendingRoom.value?.id === room.id) pendingRoom.value = { ...pendingRoom.value, name: updatedName };
    showOfficeMessage("", "房间名已修改");
  } catch {
    ElMessage.error("修改房间名失败，请检查网络后重试");
  } finally {
    roomActionLoading.value = false;
  }
}

async function deleteRoom(room) {
  if (!window.confirm(`确定删除房间“${room.name}”吗？`)) return;
  const response = await fetch(`/api/office/rooms/${encodeURIComponent(room.id)}`, { method: "DELETE", headers: officeIdentityHeaders() }).catch(() => null);
  if (!response?.ok) {
    if (await lookupRoomStatus(room) === "missing") {
      removeExpiredRoom(room);
      return showOfficeMessage("", "房间已失效，已从本地列表移除");
    }
    return ElMessage.error("删除房间失败，请检查权限或网络");
  }
  forgetRoom(room);
  showOfficeMessage("", "房间已删除");
}

function perfMark(name) {
  if (typeof performance !== "undefined" && performance.mark) performance.mark(`office:${name}`);
}

function activateRoom(roomId, password, snapshot = null) {
  flushEditingCell();
  flushFixedCellWrites();
  roomConnectionSequence += 1;
  roomActivityGeneration += 1;
  cancelledRoomEntries.delete(roomId);
  renameInFlight = false;
  window.clearTimeout(reconnectTimer);
  window.clearTimeout(snapshotFallbackTimer);
  if (roomEntryFallbackTimer) { window.clearTimeout(roomEntryFallbackTimer); roomEntryFallbackTimer = null; }
  if (fitColumnsTimer) fitAllColumnWidths(true);
  cancelFitColumns();
  lastSnapshotRevision = null;
  appliedTopicsRevision = null;
  notifiedEdits.clear();
  roomSnapshotReady = false;
  connectionText.value = "连接中";
  activeRoomId.value = roomId;
  pendingRoomId.value = "";
  pendingRoom.value = null;
  roomPassword.value = password;
  noticeTarget.value = null;
  window.clearTimeout(officeMessageTimer);
  officeMessage.value = "";
  window.clearTimeout(desktopOfficeMessageTimer);
  desktopOfficeMessage?.close?.();
  desktopOfficeMessage = null;
  window.clearInterval(titleFlashTimer);
  document.title = defaultDocumentTitle;
  localStorage.setItem("office_active_room", roomId);
  localStorage.setItem(`office_room_password:${roomId}`, password);
  snapshotSequence += 1;
  resetRoomState();
  socket.value?.close();
  socket.value = null;
  perfMark("enter");
  if (snapshot) {
    applySnapshot(snapshot);
  } else {
    // WS 快照优先；2 秒内未收到再用 HTTP 快照兜底。
    roomEntryFallbackTimer = window.setTimeout(() => {
      roomEntryFallbackTimer = null;
      if (!roomSnapshotReady && activeRoomId.value === roomId) loadSnapshotForCurrentRoom();
    }, 2000);
  }
  connect();
}

function startRoomSwitch(roomId, password) {
  previousRoomRef = activeRoomId.value && activeRoomId.value !== roomId
    ? { id: activeRoomId.value, password: roomPassword.value }
    : null;
  rememberRoom(pendingRoom.value?.id === roomId ? pendingRoom.value : rooms.value.find((room) => room.id === roomId));
  roomDialogVisible.value = false;
  activateRoom(roomId, password);
}

async function enterRoom(room) {
  if (!room?.id) return;
  if (room.id === activeRoomId.value && !pendingRoomId.value) return;
  cancelledRoomEntries.delete(room.id);
  roomEntrySequence += 1;
  // 立即标记为选中/进入中，不等待网络；可随时改点其他房间。
  pendingRoomId.value = room.id;
  pendingRoom.value = room;
  const password = localStorage.getItem(`office_room_password:${room.id}`) || "";
  if (password || !room.protected) {
    startRoomSwitch(room.id, password);
    return;
  }
  roomPasswordInput.value = "";
  roomDialogMode.value = "enter";
  roomDialogVisible.value = true;
}

async function createRoom() {
  if (roomActionLoading.value) return;
  if (!roomName.value.trim() || roomPasswordInput.value.length < 4) return ElMessage.warning("请输入房间名称和至少 4 位密码");
  const password = roomPasswordInput.value;
  roomActionLoading.value = true;
  try {
    const response = await fetch("/api/office/rooms", { method: "POST", headers: { "Content-Type": "application/json", ...officeIdentityHeaders() }, body: JSON.stringify({ name: roomName.value.trim(), password }) });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      return ElMessage.error(payload.message || "创建房间失败");
    }
    const { room } = await response.json();
    roomEntrySequence += 1;
    pendingRoomId.value = room.id;
    pendingRoom.value = room;
    startRoomSwitch(room.id, password);
  } catch {
    ElMessage.error("创建房间失败，请检查网络后重试");
  } finally {
    roomActionLoading.value = false;
  }
}

function confirmEnterRoom() {
  const roomId = pendingRoomId.value;
  if (!roomId) return;
  roomDialogVisible.value = false;
  startRoomSwitch(roomId, roomPasswordInput.value);
}

// 关闭密码/搜索弹窗但未成功进入时，取消房间列表的“选中/进入中”效果。
function handleRoomDialogClosed() {
  if (pendingRoomId.value && pendingRoomId.value !== activeRoomId.value) {
    pendingRoomId.value = "";
    pendingRoom.value = null;
  }
}

function logout() {
  onlineCount.value = null;
  onlineMembers.value = [];
  socket.value?.close();
  window.clearInterval(snapshotTimer);
  connectionText.value = "已退出房间";
}

function renameGuest() {
  if (officeAccount.value) return;
  const next = window.prompt("修改昵称", currentDisplayName.value)?.trim();
  if (!next || next.slice(0, 40) === currentDisplayName.value) return;
  const oldName = currentDisplayName.value;
  displayName.value = next.slice(0, 40);
  localStorage.setItem("office_display_name", displayName.value);
  const pending = JSON.parse(localStorage.getItem("office_pending_renames") || "[]");
  pending.push({ oldName, name: displayName.value });
  localStorage.setItem("office_pending_renames", JSON.stringify(pending));
  syncPendingRename();
  user.value = { ...user.value, name: displayName.value };
}

const officeLoginVisible = ref(false);
const officeLoginLoading = ref(false);
const officeLoginForm = reactive({ username: "", password: "" });
let officeIdentityTransition = false;
function beginOfficeLogin() {
  officeLoginForm.username = "";
  officeLoginForm.password = "";
  officeLoginVisible.value = true;
}

async function submitOfficeLogin() {
  if (officeLoginLoading.value || !officeGuestIdentity) return;
  if (!officeLoginForm.username.trim() || !officeLoginForm.password) return ElMessage.warning("请输入用户名和密码");
  officeLoginLoading.value = true;
  try {
    await flushEditingCell();
    const fixedSaves = flushFixedCellWrites();
    await Promise.all([...pendingCellSaves.values()]);
    if ((await Promise.all([...fixedCellSaves, ...fixedSaves])).some((saved) => !saved)) return ElMessage.error("表头保存失败，请重试后登录");
    if (failedCellSaves.size) return ElMessage.error("请先重试保存失败的单元格");
    officeIdentityTransition = true;
    const response = await fetch("/api/office/login", { method: "POST", headers: { "Content-Type": "application/json", ...officeIdentityHeaders() }, body: JSON.stringify({ username: officeLoginForm.username.trim(), password: officeLoginForm.password }) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) return ElMessage.error(result.message || "登录失败");
    if (!result.user?.id || !result.user?.username || !/^[A-Za-z0-9_-]{43}$/.test(result.token || "")) return ElMessage.error("登录响应无效");
    localStorage.setItem(officeSessionKey, JSON.stringify({ token: result.token }));
    localStorage.removeItem(officeCredentialKey);
    localStorage.removeItem("office_pending_renames");
    localStorage.removeItem("office_display_name");
    localStorage.setItem("office_room_list_owner_v1", `user:${result.user.id}`);
    officeSessionToken = result.token;
    officeGuestIdentity = null;
    officeAccount.value = { id: `user:${result.user.id}`, username: result.user.username };
    officeClientId = officeAccount.value.id;
    displayName.value = "";
    officeLoginVisible.value = false;
    officeLoginForm.password = "";
    if (activeRoomId.value) activateRoom(activeRoomId.value, roomPassword.value);
    syncAccountRooms();
    showOfficeMessage("", "登录成功");
  } catch { ElMessage.error("登录失败，请检查网络后重试"); }
  finally { officeIdentityTransition = false; officeLoginLoading.value = false; }
}

async function logoutOfficeAccount() {
  if (!officeSessionToken || officeLoginLoading.value) return;
  officeLoginLoading.value = true;
  try {
    await flushEditingCell();
    const fixedSaves = flushFixedCellWrites();
    await Promise.all([...pendingCellSaves.values()]);
    if ((await Promise.all([...fixedCellSaves, ...fixedSaves])).some((saved) => !saved)) return ElMessage.error("表头保存失败，请重试后退出");
    if (failedCellSaves.size) return ElMessage.error("请先重试保存失败的单元格");
    officeIdentityTransition = true;
    const response = await fetch("/api/office/logout", { method: "POST", headers: officeIdentityHeaders() });
    const identity = await response.json().catch(() => ({}));
    if (!response.ok || !identity.id || !identity.credential) return ElMessage.error(identity.message || "退出失败");
    localStorage.setItem(officeCredentialKey, JSON.stringify(identity));
    localStorage.removeItem(officeSessionKey);
    officeSessionToken = "";
    officeAccount.value = null;
    officeGuestIdentity = identity;
    officeClientId = identity.id;
    guestName.value = `游客${identity.id.slice(0, 8)}`;
    localStorage.setItem("office_guest_name", guestName.value);
    localStorage.removeItem("office_pending_renames");
    localStorage.removeItem("office_display_name");
    localStorage.setItem("office_room_list_owner_v1", identity.id);
    displayName.value = "";
    if (activeRoomId.value) activateRoom(activeRoomId.value, roomPassword.value);
    showOfficeMessage("", "已退出登录，已创建新游客身份");
  } catch { ElMessage.error("退出失败，请检查网络后重试"); }
  finally { officeIdentityTransition = false; officeLoginLoading.value = false; }
}

function syncPendingRename() {
  if (officeAccount.value) return;
  if (socket.value?.readyState !== WebSocket.OPEN || renameInFlight) return;
  const pending = JSON.parse(localStorage.getItem("office_pending_renames") || "[]");
  if (pending.length) {
    renameInFlight = true;
    send({ type: "user:rename", ...pending[0] });
  }
}

function openPasswordDialog() {
  Object.assign(passwordForm, { currentPassword: "", newPassword: "", confirmPassword: "" });
  passwordDialogVisible.value = true;
}

async function submitPassword() {
  if (!passwordForm.currentPassword || !passwordForm.newPassword || !passwordForm.confirmPassword) return ElMessage.warning("请填写完整密码信息");
  if (passwordForm.newPassword !== passwordForm.confirmPassword) return ElMessage.warning("两次输入的新密码不一致");
  passwordLoading.value = true;
  try {
    await changePassword(passwordForm);
    showOfficeMessage("", "密码修改成功，请重新登录");
    passwordDialogVisible.value = false;
    logout();
  } catch (error) {
    ElMessage.error(error.message);
  } finally {
    passwordLoading.value = false;
  }
}

onMounted(() => {
  document.addEventListener("scroll", handleOfficeScroll, true);
  document.addEventListener("visibilitychange", resumeOffice);
  window.addEventListener("focus", resumeOffice);
  window.addEventListener("blur", handleOfficeWindowBlur);
  document.addEventListener("focusout", handleFocusOut, true);
  document.addEventListener("focusin", handleFocusIn, true);
  document.addEventListener("click", handleCellClick, true);
  document.addEventListener("pointerdown", handleOfficePointerDown, true);
  initializeOfficeIdentity();
  snapshotTimer = window.setInterval(() => {
     if (officeIdentityReady.value && socket.value?.readyState !== WebSocket.OPEN) loadSnapshotForCurrentRoom();
    pollOtherRoomActivity();
  }, 5000);
});
watch(roomDialogVisible, (visible) => {
  if (!visible) {
    roomEntrySequence += 1;
    if (pendingRoomId.value) cancelledRoomEntries.add(pendingRoomId.value);
  }
}, { flush: "sync" });
onUnmounted(() => {
  for (const timer of imageReadTimers.values()) window.clearTimeout(timer);
  imageReadTimers.clear();
  resetImageState();
  officeDisposed = true;
  window.clearTimeout(officeMessageTimer);
  window.clearTimeout(desktopOfficeMessageTimer);
  desktopOfficeMessage?.close?.();
  if (officeIdentityReady.value) {
    flushEditingCell();
    flushFixedCellWrites();
  }
  roomEntrySequence += 1;
  roomConnectionSequence += 1;
  snapshotSequence += 1;
  window.clearTimeout(snapshotFallbackTimer);
  if (fitColumnsTimer) fitAllColumnWidths(true);
  cancelFitColumns();
  if (scrollFrame !== null) window.cancelAnimationFrame(scrollFrame);
  document.removeEventListener("scroll", handleOfficeScroll, true);
  window.clearInterval(titleFlashTimer);
  document.title = defaultDocumentTitle;
  document.removeEventListener("visibilitychange", resumeOffice);
  window.removeEventListener("focus", resumeOffice);
  window.removeEventListener("blur", handleOfficeWindowBlur);
  socket.value?.close();
  window.clearTimeout(reconnectTimer);
  window.clearInterval(snapshotTimer);
  window.clearTimeout(reconnectTimer);
  endResize();
  endRowResize();
  document.removeEventListener("focusout", handleFocusOut, true);
  document.removeEventListener("focusin", handleFocusIn, true);
  document.removeEventListener("click", handleCellClick, true);
  document.removeEventListener("pointerdown", handleOfficePointerDown, true);
});
</script>

<template>
  <div class="office-page">
    <button v-if="officeMessage" type="button" class="office-notice" role="status" @click="locateOfficeNotice">{{ officeMessage }}</button>
    <header class="office-titlebar">
      <span class="office-app-icon">X</span>
      <strong>{{ activeRoomName }}</strong>
      <span class="office-save">{{ title }}</span>
       <span class="office-online">
          <span class="presence-dot"></span>{{ pendingRoomId && pendingRoomId !== activeRoomId ? '进入中…' : roomActionLoading && roomDialogMode === 'create' ? '创建中…' : connectionText }}
      </span>
      <el-dropdown trigger="click">
        <button type="button" class="office-user" :disabled="!officeIdentityReady || officeLoginLoading">{{ currentDisplayName }}⌄</button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item v-if="!officeAccount" @click="renameGuest">修改游客昵称</el-dropdown-item>
            <el-dropdown-item v-if="!officeAccount" @click="beginOfficeLogin">登录</el-dropdown-item>
            <el-dropdown-item v-else @click="logoutOfficeAccount">退出登录</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </header>
    <nav class="office-ribbon">
      <button>文件</button>
      <button class="is-active">开始</button>
      <button>插入</button>
      <button>布局</button>
      <button>审阅</button>
      <span class="ribbon-separator"></span>
      <span class="ribbon-tool">剪切</span>
      <span class="ribbon-tool">复制</span>
      <span class="ribbon-tool">粘贴</span>
      <span class="ribbon-separator"></span>
      <span class="ribbon-tool">自动换行</span>
      <span class="ribbon-tool">筛选</span>
    </nav>
    <section class="workbench-shell">
      <aside v-if="!roomListCollapsed" class="office-room-list">
        <div class="office-room-head">
          <strong>我的房间</strong>
          <span>
            <button type="button" title="搜索房间" aria-label="搜索房间" :disabled="roomActionLoading" @click="openRoomSearch">⌕</button>
            <button type="button" title="新建房间" :disabled="roomActionLoading" @click="beginCreateRoom">＋</button>
            <button type="button" class="room-collapse-button" title="收起房间列表" aria-label="收起房间列表" @click="roomListCollapsed = true">‹</button>
          </span>
        </div>
        <div v-for="room in rooms" :key="room.id" class="office-room-row">
           <button type="button" class="office-room-item" :class="{ 'is-active': room.id === activeRoomId || room.id === pendingRoomId }" @click="enterRoom(room)"><span class="office-room-name">{{ room.name }}<small>{{ room.protected ? '🔒' : '' }}</small></span><strong v-if="roomUnreadCounts[room.id]" class="office-room-unread">{{ roomUnreadCounts[room.id] > 99 ? '99+' : roomUnreadCounts[room.id] }}</strong></button>
          <el-dropdown trigger="click">
            <button type="button" class="office-room-more">⋯</button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item @click="forgetRoom(room)">从列表移除</el-dropdown-item>
                <el-dropdown-item @click="changeRoomName(room)">修改房间名</el-dropdown-item>
                <el-dropdown-item @click="changeRoomPassword(room)">修改密码</el-dropdown-item>
                <el-dropdown-item divided @click="deleteRoom(room)">删除房间</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </aside>
      <button v-else type="button" class="office-room-expand" title="展开房间列表" aria-label="展开房间列表" @click="roomListCollapsed = false">›</button>
      <div v-if="!officeIdentityReady" class="office-empty-room">
        <h2>加载中</h2>
        <p>{{ officeIdentityError || '正在验证身份…' }}</p>
        <button v-if="officeIdentityError" type="button" @click="initializeOfficeIdentity">重试</button>
      </div>
      <div v-else-if="!activeRoomId" class="office-empty-room">
        <h2>加入或创建房间</h2>
        <p>搜索房间名称并输入密码，或创建新房间。</p>
        <div class="office-empty-actions">
          <button type="button" :disabled="roomActionLoading" @click="openRoomSearch">搜索房间</button>
          <button type="button" :disabled="roomActionLoading" @click="beginCreateRoom">＋ 创建房间</button>
        </div>
      </div>
      <div v-else class="sheet-panel" :class="{ 'is-imported-sheet': importedSheet }">
        <div class="sheet-toolbar">
          <div class="sheet-tab"><span class="sheet-tab-icon">▦</span> 工作表</div>
          <div class="sheet-actions">
            <button type="button" class="sheet-clear-button" @click="clearCurrentSheet">初始化</button>
            <button type="button" @click="importFileInput?.click()">导入 Excel</button>
            <input ref="importFileInput" class="office-hidden-file-input" type="file" accept=".xlsx,.xlsm" @change="importExcel">
          </div>
          <span class="sheet-save-state">{{ saveState }}</span>
           <div class="sheet-toolbar-right">
            <el-dropdown class="office-mobile-actions" trigger="click">
              <button type="button" class="office-mobile-menu-button" aria-label="打开工作表操作菜单">☰</button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item @click="clearCurrentSheet">初始化当前页面</el-dropdown-item>
                  <el-dropdown-item @click="toggleHideMode">{{ hideMode ? '取消选择隐藏单元格' : '选择隐藏单元格' }}</el-dropdown-item>
                   <el-dropdown-item @click="toggleEyeVisibility">{{ hideSelectionCount ? eyeActionLabel : '隐藏/恢复图片' }}</el-dropdown-item>
                  <el-dropdown-item @click="locateLatestOtherEdit">定位最新编辑</el-dropdown-item>
                  <el-dropdown-item @click="configureOfficeNotifications">{{ notificationButtonText }}</el-dropdown-item>
                  <el-dropdown-item @click="roomListCollapsed = !roomListCollapsed">{{ roomListCollapsed ? '展开房间列表' : '收起房间列表' }}</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
            <button type="button" class="office-notification-button" :class="{ 'is-active': hideMode }" @click="toggleHideMode">{{ hideMode ? '取消选择' : '选择隐藏单元格' }}</button>
             <button type="button" class="office-eye-button" :title="hideSelectionCount ? eyeActionLabel : '请先选择单元格'" :aria-label="hideSelectionCount ? eyeActionLabel : '请先选择单元格'" @click="toggleEyeVisibility">{{ hideSelectionCount ? eyeActionIcon : '⊘' }}</button>
            <button type="button" class="office-notification-button" @click="locateLatestOtherEdit">定位最新编辑</button>
            <button type="button" class="office-notification-button" @click="configureOfficeNotifications">{{ notificationButtonText }}</button>
            <el-popover placement="bottom-end" trigger="click" :width="280">
              <template #reference>
                <button type="button" class="office-online-count" aria-label="查看当前房间在线人员">在线{{ onlineCount === null ? '—' : onlineCount }}人</button>
              </template>
              <div class="office-presence-list">
                <strong>当前房间在线人员</strong>
                <p v-if="onlineCount === null">连接中，在线状态暂不可用</p>
                <p v-else-if="!displayedOnlineMembers.length">暂无在线人员详情</p>
                <ul v-else>
                  <li v-for="(member, index) in displayedOnlineMembers" :key="member.clientId || index">
                    <span>{{ member.label }}</span>
                    <small>{{ member.deviceLabel }}</small>
                  </li>
                </ul>
              </div>
            </el-popover>
          </div>
        </div>
        <div class="formula-bar">
          <span class="name-box">{{ selectedCell }}</span>
          <span class="formula-symbol">fx</span>
          <input value="点击单元格编辑内容" readonly aria-label="公式栏提示">
        </div>
        <div class="sheet-scroll">
          <table class="workbench-sheet" :style="{ width: `${sheetWidth}px` }">
            <colgroup>
              <col class="col-row-number">
              <col v-for="(_, index) in sheetColumns" :key="index" :style="{ width: `${columnWidths[index]}px` }">
            </colgroup>
            <thead>
              <tr class="column-letters" :style="{ height: `${rowHeights.letters || 26}px` }">
                <th class="row-number"></th>
                <th v-for="(_, index) in sheetColumns" :key="index">{{ String.fromCharCode(65 + index) }}<span class="column-resize-handle" @mousedown="beginResize(index, $event)"></span>
                  <span class="row-resize-handle" @mousedown="beginRowResize(0, $event)"></span>
                </th>
              </tr>
              <tr class="sheet-title-row" :style="{ height: `${rowHeights.title || 30}px` }">
                <th class="row-number">1</th>
                <th :colspan="sheetColumns.length" class="sheet-title-cell">
                  <template v-if="fixedCellAuthor(0, 0)">
                    <span class="cell-author">{{ fixedCellAuthor(0, 0) }}</span>
                    <span class="cell-edited-at">{{ formatEditedAt(activeTopic?.cellEditedAt?.['0:0']) }}：</span>
                  </template>
                  <input :value="title" aria-label="表格标题" @input="updateTitle($event.target.value)">
                  <span class="row-resize-handle" @mousedown="beginRowResize(1, $event)"></span>
                </th>
              </tr>
              <tr class="sheet-header" :style="{ height: `${rowHeights.header || 28}px` }">
                <th class="row-number">2</th>
                <th v-for="(_, index) in sheetColumns" :key="index">
                  <template v-if="index < 7 && fixedCellAuthor(1, index)">
                    <span class="cell-author">{{ fixedCellAuthor(1, index) }}</span>
                    <span class="cell-edited-at">{{ formatEditedAt(activeTopic?.cellEditedAt?.[`1:${index}`]) }}：</span>
                  </template>
                  <input v-if="index < 7" :value="columns[index]" :aria-label="`第 ${index + 1} 列标题`" @input="updateHeader(index, $event.target.value)">
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, rowIndex) in rows" :key="rowIndex" :style="{ height: `${rowHeights[rowIndex + 2] || 28}px` }">
                <td class="row-number">{{ rowIndex + 3 }}</td>
                 <td v-for="(_, cellIndex) in sheetColumns" :key="cellIndex" :data-office-row="rowIndex + 2" :data-office-column="cellIndex" :class="{ 'is-selected': selectedCell === `${String.fromCharCode(65 + cellIndex)}${rowIndex + 3}`, 'is-latest-located': locatedLatestCell === `${activeTopicId}:${rowIndex + 2}:${cellIndex}`, 'is-hide-selected': hideMode && hideSelection[`${rowIndex + 2}:${cellIndex}`] }" @click="selectCell(rowIndex + 2, cellIndex); toggleHiddenCell(rowIndex + 2, cellIndex)">
                  <template v-if="cellAuthor(rowIndex, cellIndex)">
                    <span class="cell-author">{{ cellAuthor(rowIndex, cellIndex) }}</span>
                    <span class="cell-edited-at">{{ formatEditedAt(cellEditedAt(rowIndex, cellIndex)) }}：</span>
                  </template>
                  <div class="cell-content">
                    <div class="cell-editor" :contenteditable="hideMode || isCellHidden(rowIndex + 2, cellIndex) ? 'false' : 'true'" role="textbox" :aria-label="`${sheetColumns[cellIndex]} 第 ${rowIndex + 3} 行`" v-cell-editor="{ row: rowIndex + 2, column: cellIndex, value: displayCellValue(rowIndex + 2, cellIndex), images: isCellHidden(rowIndex + 2, cellIndex) ? [] : imagesByCell[cellKey(rowIndex + 2, cellIndex)] }" @paste="handleCellEditorPaste($event, rowIndex + 2, cellIndex)" @keydown="handleCellEditorKeydown($event, rowIndex + 2, cellIndex)" @input="handleCellEditorInput($event, rowIndex + 2, cellIndex)" @dblclick="handleCellEditorDblClick" @touchend="handleCellEditorTouchEnd"></div>
                  </div>
                  <span class="row-resize-handle" @mousedown="beginRowResize(rowIndex + 2, $event)"></span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <footer class="sheet-status"><span>{{ statusText }}</span><span>◉ {{ user.name }}</span></footer>
         <div class="office-sheet-tabs">
           <button v-for="topic in topics" :key="topic.id" type="button" :class="{ 'is-active': topic.id === activeTopicId }" @click="selectTopic(topic)" @dblclick="renameTopic(topic)" @contextmenu.prevent="deleteTopic(topic)">▦ {{ topic.name }}</button>
           <button type="button" class="add-sheet" title="新增页面" @click="addTopic">＋</button>
        </div>
      </div>
    </section>
    <el-dialog v-model="roomDialogVisible" @closed="handleRoomDialogClosed" :title="roomDialogMode === 'create' ? '新建聊天房间' : roomDialogMode === 'search' ? '搜索房间' : '进入聊天房间'" width="min(92vw, 380px)" :show-close="!roomActionLoading" :close-on-click-modal="!roomActionLoading" :close-on-press-escape="!roomActionLoading">
      <el-form label-position="top" @submit.prevent>
        <el-form-item v-if="roomDialogMode !== 'enter'" label="房间名称">
          <el-input v-model="roomName" maxlength="80" :disabled="roomActionLoading" @keyup.enter="roomDialogMode === 'search' ? searchRoom() : createRoom()" />
        </el-form-item>
        <p v-if="roomDialogMode === 'enter' && pendingRoom">{{ pendingRoom.name }}</p>
        <el-form-item v-if="roomDialogMode !== 'search'" label="房间密码">
          <el-input v-model="roomPasswordInput" type="password" show-password :disabled="roomActionLoading" @keyup.enter="roomDialogMode === 'create' ? createRoom() : confirmEnterRoom()" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="roomActionLoading" @click="roomDialogVisible = false; roomEntrySequence++">取消</el-button>
        <el-button type="primary" :loading="roomActionLoading" @click="roomDialogMode === 'create' ? createRoom() : roomDialogMode === 'search' ? searchRoom() : confirmEnterRoom()">{{ roomDialogMode === 'create' ? '创建' : roomDialogMode === 'search' ? '搜索' : '进入' }}</el-button>
      </template>
    </el-dialog>
    <el-dialog :model-value="Boolean(imagePreviewUrl)" title="图片预览" width="min(92vw, 900px)" @update:model-value="imagePreviewUrl = ''">
      <img v-if="imagePreviewUrl" class="office-image-preview" :src="imagePreviewUrl" alt="粘贴图片预览">
    </el-dialog>
    <el-dialog v-model="officeLoginVisible" title="登录 Office" width="min(92vw, 380px)" :close-on-click-modal="!officeLoginLoading">
      <el-form label-position="top" @submit.prevent="submitOfficeLogin">
        <el-form-item label="用户名">
          <el-input v-model="officeLoginForm.username" autocomplete="username" :disabled="officeLoginLoading" />
        </el-form-item>
        <el-form-item label="密码">
          <el-input v-model="officeLoginForm.password" type="password" show-password autocomplete="current-password" :disabled="officeLoginLoading" @keyup.enter="submitOfficeLogin" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="officeLoginLoading" @click="officeLoginVisible = false">取消</el-button>
        <el-button type="primary" :loading="officeLoginLoading" @click="submitOfficeLogin">登录</el-button>
      </template>
    </el-dialog>
    <el-dialog v-model="roomPasswordDialogVisible" title="修改房间密码" width="min(92vw, 380px)" :close-on-click-modal="!roomPasswordLoading">
      <el-form label-position="top" @submit.prevent="submitRoomPasswordChange">
        <el-form-item label="旧密码">
          <el-input v-model="roomPasswordForm.currentPassword" type="password" show-password autocomplete="current-password" :disabled="roomPasswordLoading" />
        </el-form-item>
        <el-form-item label="新密码">
          <el-input v-model="roomPasswordForm.newPassword" type="password" show-password autocomplete="new-password" :disabled="roomPasswordLoading" @keyup.enter="submitRoomPasswordChange" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="roomPasswordLoading" @click="roomPasswordDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="roomPasswordLoading" @click="submitRoomPasswordChange">确认修改</el-button>
      </template>
    </el-dialog>
    <el-dialog v-model="passwordDialogVisible" title="修改密码" width="min(92vw, 420px)">
      <el-form label-position="top" @submit.prevent="submitPassword">
        <el-form-item label="当前密码">
          <el-input v-model="passwordForm.currentPassword" type="password" show-password />
        </el-form-item>
        <el-form-item label="新密码">
          <el-input v-model="passwordForm.newPassword" type="password" show-password />
        </el-form-item>
        <el-form-item label="确认新密码">
          <el-input v-model="passwordForm.confirmPassword" type="password" show-password @keyup.enter="submitPassword" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="passwordDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="passwordLoading" @click="submitPassword">确认修改</el-button>
      </template>
    </el-dialog>
  </div>
</template>
