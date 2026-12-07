const crypto = require("node:crypto");
const multer = require("multer");
const { verifyRoom, broadcast, countOnlineUsers, commitRoom, withRoomOperation, snapshotTopics, getRoom, listConnectedRooms } = require("../services/room-manager");
const { validCell } = require("../utils/write-limits");
const oss = require("../services/oss.service");
const wechatOffice = require("../services/wechat-office.service");

const ALLOWED_IMAGE = /^image\/(jpeg|jpg|png|webp|gif)$/i;
const MAX_IMAGES_PER_TOPIC = 60;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

async function snapshot(req, res) {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");
  const roomId = req.headers["x-office-room"];
  const room = roomId ? verifyRoom(roomId, roomPassword(req)) : null;
  if (!room) return res.status(403).json({ message: "房间密码错误" });
  res.json({
    user: { id: String(req.auth.sub), name: req.auth.username || "用户" },
    room: { id: room.id, name: room.name, protected: Boolean(room.password), online: countOnlineUsers(room) },
    topics: snapshotTopics(room),
    locks: room.locks,
    columnWidths: room.columnWidths,
    attributes: room.attributes || {},
    revision: room.revision
  });
}

module.exports = { snapshot };

async function image(req, res) {
  const roomId = req.headers["x-office-room"];
  const room = roomId ? verifyRoom(roomId, roomPassword(req)) : null;
  if (!room) return res.status(403).json({ message: "房间密码错误" });
  const id = String(req.params.id || "");
  let target = null;
  for (const topic of room.topics) {
    target = (topic.images || []).find((item) => item.id === id);
    if (target) break;
  }
  if (!target) return res.status(404).json({ message: "图片不存在" });
  // 兼容迁移前的 base64 图片。
  if (target.data) {
    const base64 = String(target.data).split(",")[1] || "";
    if (!base64) return res.status(404).end();
    res.set("Cache-Control", "private, max-age=3600");
    res.type(target.mime || "application/octet-stream");
    return res.send(Buffer.from(base64, "base64"));
  }
  if (!target.key) return res.status(404).json({ message: "图片不存在" });
  try {
    const object = await oss.getObject(target.key);
    res.set("Cache-Control", "private, max-age=3600");
    res.type(object.contentType || target.mime || "application/octet-stream");
    return res.send(object.content);
  } catch (error) {
    (req.log?.error || console.error).call(req.log || console, { err: error, imageId: id }, "office image read failed");
    return res.status(502).json({ message: "图片读取失败，请稍后重试" });
  }
}

module.exports.image = image;

async function saveImage(req, res) {
  const roomId = req.headers["x-office-room"];
  const room = roomId ? verifyRoom(roomId, roomPassword(req)) : null;
  if (!room) return res.status(403).json({ message: "房间密码错误" });
  const file = req.file;
  if (!file?.buffer) return res.status(400).json({ message: "请选择图片文件" });
  if (!ALLOWED_IMAGE.test(String(file.mimetype || ""))) return res.status(400).json({ message: "仅支持 JPG、PNG、WEBP 或 GIF 图片" });
  if (!oss.isConfigured()) return res.status(503).json({ message: "图片存储未配置，请联系管理员" });
  const topicId = String(req.body?.topicId || "");
  const row = Number(req.body?.row);
  const column = Number(req.body?.column);
  const topic = room.topics.find((item) => item.id === topicId);
  if (!topic || !validCell(row, column)) return res.status(400).json({ message: "无效的单元格" });
  const id = crypto.randomUUID();
  const extension = String(file.mimetype).toLowerCase() === "image/png" ? "png" : String(file.mimetype).toLowerCase() === "image/webp" ? "webp" : String(file.mimetype).toLowerCase() === "image/gif" ? "gif" : "jpg";
  const key = `office/${room.id}/${id}.${extension}`;
  try {
    await oss.putObject(key, file.buffer, file.mimetype);
  } catch (error) {
    (req.log?.error || console.error).call(req.log || console, { err: error, roomId: room.id }, "office image upload failed");
    return res.status(502).json({ message: "图片上传失败，请稍后重试" });
  }
  let saved;
  try {
    saved = await withRoomOperation(room.id, async () => {
      if (getRoom(room.id) !== room) throw Object.assign(new Error("房间已不存在"), { code: "room-gone" });
      const target = room.topics.find((item) => item.id === topicId);
      if (!target) throw Object.assign(new Error("话题已不存在"), { code: "topic-gone" });
      target.images ||= [];
      if (target.images.length >= MAX_IMAGES_PER_TOPIC) throw Object.assign(new Error("图片数量已达上限"), { code: "limit" });
      const name = displayName(req);
      const now = Date.now();
      const authorKey = `${row}:${column}`;
      const image = { id, row, column, mime: file.mimetype, key, author: req.auth.identityId || "", authorName: name, at: now };
      await commitRoom(room, () => {
        target.images.push(image);
        // 只有图片没有文字时，单元格仍需显示作者 ID。
        target.cellAuthors ||= {};
        target.cellAuthors[authorKey] = name;
        if (req.auth.identityId) (target.cellAuthorIds ||= {})[authorKey] = req.auth.identityId;
        (target.cellEditedAt ||= {})[authorKey] = now;
        room.revision = (room.revision || 0) + 1;
      });
      return { image, author: { key: authorKey, name, clientId: req.auth.identityId || "", editedAt: now } };
    });
  } catch (error) {
    await oss.removeObject(key).catch(() => {});
    if (error.code === "room-gone" || error.code === "topic-gone") return res.status(404).json({ message: "房间或话题已失效" });
    if (error.code === "limit") return res.status(409).json({ message: "当前工作表图片数量已达上限" });
    (req.log?.error || console.error).call(req.log || console, { err: error, roomId: room.id }, "office image save failed");
    return res.status(500).json({ message: "图片保存失败，请稍后重试" });
  }
  const { key: _key, ...payload } = saved.image;
  broadcast(room, { type: "image:added", topicId, image: payload, author: saved.author, revision: room.revision });
  (req.log?.info || console.info).call(req.log || console, { roomId: room.id, imageId: id, size: file.size, mime: file.mimetype }, "office image stored");
  return res.status(201).json({ image: payload, author: saved.author });
}

module.exports.uploadImage = [upload.single("file"), saveImage];

function displayName(req) {
  return req.auth.userId ? req.auth.username : decodeOfficeHeader(req.headers["x-office-display-name"], req.auth.username || "用户");
}


async function updateCell(req, res) {
  return withRoomOperation("office", async () => {
  if (!await req.verifyOfficeIdentity()) return res.status(401).json({ message: "身份已失效" });
  const { topicId, row, column, value } = req.body || {};
  const roomId = req.headers["x-office-room"];
  const room = roomId ? verifyRoom(roomId, roomPassword(req)) : null;
  if (!room) return res.status(403).json({ message: "房间密码错误" });
  const topic = room.topics.find((item) => item.id === topicId);
  if (!topic || !validCell(row, column)) {
    return res.status(400).json({ message: "无效的单元格" });
  }
  const lockOwner = room.lockClients?.get(`${topicId}:${row}:${column}`);
  if (lockOwner && lockOwner.officeClientId !== req.auth.identityId) return res.status(409).json({ message: "单元格正在被其他用户编辑" });
  const nextValue = String(value || "").slice(0, 2000);
  const previousValue = String(topic.cells[row]?.[column] || "");
  if (nextValue === previousValue) return res.json({ ok: true, changed: false });
  const displayName = req.auth.userId ? req.auth.username : decodeOfficeHeader(req.headers["x-office-display-name"], req.auth.username || "用户");
  const authorKey = `${row}:${column}`;
  await commitRoom(room, () => {
    topic.cells[row] ||= [];
    topic.cells[row][column] = nextValue;
    room.revision = (room.revision || 0) + 1;
    topic.cellAuthors ||= {};
    topic.cellEditedAt ||= {};
    if (nextValue.trim()) {
      topic.cellAuthors[authorKey] = displayName;
      const clientId = req.auth.identityId;
      if (clientId) (topic.cellAuthorIds ||= {})[authorKey] = clientId;
      else if (topic.cellAuthorIds) delete topic.cellAuthorIds[authorKey];
      topic.cellEditedAt[authorKey] = Date.now();
    } else {
      // 仅粘贴图片、没有文字的单元格仍需保留作者 ID，不能因清空文字而删除作者。
      const hasImages = (topic.images || []).some((image) => image.row === row && image.column === column);
      if (!hasImages) {
        delete topic.cellAuthors[authorKey];
        if (topic.cellAuthorIds) delete topic.cellAuthorIds[authorKey];
        delete topic.cellEditedAt[authorKey];
      }
    }
    room.attributes ||= {};
    room.attributes.office ||= {};
    room.attributes.office.latestEdit = {
      topicId,
      row,
      column,
      user: displayName,
      clientId: req.auth.identityId || "",
      editedAt: topic.cellEditedAt[authorKey] || Date.now()
    };
  });
   broadcast(room, { type: "cell:updated", topicId, row, column, value: topic.cells[row][column], user: displayName, clientId: req.auth.identityId, editedAt: topic.cellEditedAt[authorKey] || null, latestEdit: room.attributes?.office?.latestEdit || null, revision: room.revision });
  const editValue = nextValue.trim() ? nextValue : "清空内容";
   const chat = { kind: "edit", topicId, row, column, value: nextValue, author: displayName, clientId: req.auth.identityId || "", text: `编辑了 ${String.fromCharCode(65 + column)}${row - 1}：${editValue}`, at: Date.now() };
   await commitRoom(room, () => { topic.messages.push(chat); });
   broadcast(room, { type: "chat:message", topicId, message: chat });
   broadcastOtherRoomActivity(room, { kind: "edit", topicId, row, column, user: displayName, clientId: req.auth.identityId, editedAt: topic.cellEditedAt[authorKey] || null });
  const currentIdentity = req.auth.userId ? `user:${req.auth.userId}` : `guest:${req.auth.guestId || ""}`;
  const onlineIdentities = new Set([...room.clients].map((client) => client.officeUserId).filter(Boolean));
  // HTTP 兜底可能紧跟 WebSocket 写入执行；在线身份不应因兜底请求消耗一次性订阅额度。
  if (!onlineIdentities.has(currentIdentity)) {
    wechatOffice.notifyEdit({
      roomId: room.id,
      excludeIdentityIds: [...onlineIdentities],
      roomName: room.name,
      author: displayName,
      position: `${String.fromCharCode(65 + column)}${row - 1}`,
      content: editValue,
      page: `pages/office/office?roomId=${encodeURIComponent(room.id)}&topicId=${encodeURIComponent(topicId)}&row=${row}&column=${column}`
    }).catch((error) => console.warn("微信编辑订阅消息发送失败", error.message));
  }
  return res.json({ ok: true, revision: room.revision });
  });
}

module.exports.updateCell = updateCell;

async function sendChat(req, res) {
  return withRoomOperation("office", async () => {
    if (!await req.verifyOfficeIdentity()) return res.status(401).json({ message: "身份已失效" });
    const room = verifyRoom(req.headers["x-office-room"], roomPassword(req));
    const topicId = String(req.body?.topicId || "");
    const text = String(req.body?.text || "").trim().slice(0, 2000);
    if (!room || (!text && !String(req.body?.imageId || "").trim())) return res.status(room ? 400 : 403).json({ message: room ? "聊天内容不能为空" : "房间密码错误" });
    const topic = room.topics.find((item) => item.id === topicId);
    if (!topic) return res.status(404).json({ message: "工作表不存在" });
    const identityId = req.auth.userId ? `user:${req.auth.userId}` : `guest:${req.auth.guestId || ""}`;
    const author = req.auth.userId ? req.auth.username : decodeOfficeHeader(req.headers["x-office-display-name"], req.auth.username || "用户");
    const imageId = String(req.body?.imageId || "").trim();
    const image = imageId ? (topic.images || []).find((item) => item.id === imageId) : null;
    if (imageId && !image) return res.status(404).json({ message: "图片不存在" });
    const chat = { kind: "chat", author, clientId: identityId, text, imageId: image?.id || "", at: Date.now() };
    const latest = room.attributes?.office?.latestEdit;
    let filledCell = null;
    await commitRoom(room, () => {
      topic.messages.push(chat);
      room.revision = (room.revision || 0) + 1;
      room.attributes ||= {};
      room.attributes.office ||= {};
      room.attributes.office.latestActivity = {
        kind: "chat",
        topicId,
        user: author,
        clientId: identityId,
        text,
        imageId: image?.id || "",
        at: chat.at,
        revision: room.revision
      };
      if (latest?.topicId === topicId && validCell(Number(latest.row) + 1, latest.column)) {
        const row = Number(latest.row) + 1;
        const column = Number(latest.column);
        topic.cells[row] ||= [];
        topic.cells[row][column] = text;
        topic.cellAuthors ||= {};
        topic.cellAuthorIds ||= {};
        topic.cellEditedAt ||= {};
        const key = `${row}:${column}`;
        topic.cellAuthors[key] = author;
        topic.cellAuthorIds[key] = identityId;
        topic.cellEditedAt[key] = Date.now();
        room.attributes ||= {};
        room.attributes.office ||= {};
        room.attributes.office.latestEdit = { topicId, row, column, user: author, clientId: identityId, editedAt: topic.cellEditedAt[key] };
        filledCell = { source: "chat", topicId, row, column, value: text, user: author, clientId: identityId, editedAt: topic.cellEditedAt[key], latestEdit: room.attributes.office.latestEdit, revision: room.revision };
      }
    });
    if (filledCell) broadcast(room, { type: "cell:updated", ...filledCell });
     broadcast(room, { type: "chat:message", topicId, message: chat });
     broadcastOtherRoomActivity(room, { kind: "chat", topicId, user: author, clientId: identityId, text });
    // 仅排除仍在前台的客户端；后台客户端需要收到微信订阅消息。
    wechatOffice.notifyEdit({
      roomId: room.id,
      excludeIdentityIds: [],
      roomName: room.name,
      author,
      position: filledCell ? `${String.fromCharCode(65 + filledCell.column)}${filledCell.row - 1}` : "聊天",
      content: text,
      page: `pages/office/office?roomId=${encodeURIComponent(room.id)}&topicId=${encodeURIComponent(topicId)}`
    }).catch((error) => console.warn("微信聊天订阅消息发送失败", error.message));
    res.json({ ok: true, message: chat, filledCell });
  });
}

module.exports.sendChat = sendChat;

function broadcastOtherRoomActivity(room, message) {
  for (const peerRoom of listConnectedRooms()) {
    if (peerRoom === room) continue;
    for (const client of peerRoom.clients || []) {
      if (client.readyState === 1) client.send(JSON.stringify({ type: "room:activity", roomId: room.id, roomName: room.name, ...message }));
    }
  }
}

async function updateLock(req, res) {
  return withRoomOperation("office", async () => {
  if (!await req.verifyOfficeIdentity()) return res.status(401).json({ message: "身份已失效" });
  const { topicId, row, column, locked } = req.body || {};
  const roomId = req.headers["x-office-room"] || "main";
  const room = roomId ? verifyRoom(roomId, roomPassword(req)) : null;
  if (!room) return res.status(403).json({ message: "房间密码错误" });
  if (!validCell(row, column) || !room.topics.some((topic) => topic.id === topicId)) return res.status(400).json({ message: "无效的单元格" });
  room.locks ||= {};
  const key = `${topicId}:${row}:${column}`;
  const user = req.auth.userId ? req.auth.username : decodeOfficeHeader(req.headers["x-office-display-name"], req.auth.username || "用户");
  const socketOwner = room.lockClients?.get(key);
  if (socketOwner && socketOwner.officeClientId !== req.auth.identityId) return res.status(409).json({ message: "单元格正在被其他用户编辑" });
  if (locked) {
    if (room.locks[key] && room.locks[key] !== user) return res.status(409).json({ user: room.locks[key] });
    room.locks[key] = user;
  } else if (room.locks[key] === user) delete room.locks[key];
  broadcast(room, { type: locked ? "cell:editing" : "cell:editing-end", key, user });
  res.json({ ok: true, key, user });
  });
}

module.exports.updateLock = updateLock;

function decodeOfficeHeader(value, fallback) {
  try { return decodeURIComponent(String(value || fallback)).trim().slice(0, 40) || fallback; } catch { return fallback; }
}

function roomPassword(req) {
  const password = String(req.headers["x-office-password"] || "");
  if (req.headers["x-office-password-encoding"] !== "uri") return password;
  try { return decodeURIComponent(password); } catch { return null; }
}
