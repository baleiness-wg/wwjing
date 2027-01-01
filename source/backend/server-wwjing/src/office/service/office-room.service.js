const { findRoomByName, createNamedRoom, getRoom, removeRoom, countOnlineUsers, commitRoom, withRoomOperation, listRoomsByOwner, listRoomImageKeys } = require("./room-manager");
const oss = require("./oss.service");
const { logger } = require("@wwj/logger");

const log = logger.child({ module: "office-room" });

async function listMine(req, res) {
  if (!req.auth.userId) return res.json({ rooms: [] });
  const rooms = await withRoomOperation("office", () => listRoomsByOwner(String(req.auth.sub)));
  return res.json({ rooms });
}

async function list(req, res) {
  const name = typeof req.query.name === "string" ? req.query.name.trim() : "";
  if (!name || name.length > 80) return res.fail({ errorCode: 'OFFICE_ROOM_NAME_INVALID', msg: '请输入完整房间名称' });
  const room = await withRoomOperation("office", () => findRoomByName(name));
  if (!room) return res.fail({ errorCode: 'OFFICE_ROOM_NOT_FOUND', msg: '未找到该房间' });
  return res.json({ room: { id: room.id, name: room.name, protected: Boolean(room.password), online: countOnlineUsers(room) } });
}

async function create(req, res) {
  const name = String(req.body?.name || "").trim();
  const password = String(req.body?.password || "");
  if (!name || name.length > 80 || password.length < 4 || password.length > 120) return res.fail({ errorCode: 'OFFICE_ROOM_NAME_INVALID', msg: '房间名称须为 1 至 80 个字符，密码须为 4 至 120 个字符' });
  let room;
  try { room = await withRoomOperation("office", async () => {
    if (!await req.verifyOfficeIdentity()) return undefined;
    return createNamedRoom(name, password, String(req.auth.sub), req.auth.username);
  }); }
  catch (error) { if (error.code === "23505") return res.fail({ errorCode: 'OFFICE_ROOM_NAME_EXISTS', msg: '房间名称已存在，请使用其他名称' }); throw error; }
  if (room === undefined) return res.fail({ errorCode: 'OFFICE_IDENTITY_INVALID', msg: '身份已失效' });
  if (!room) return res.fail({ errorCode: 'OFFICE_ROOM_NAME_EXISTS', msg: '房间名称已存在，请使用其他名称' });
  res.status(201).json({ room: { id: room.id, name: room.name, protected: true, online: 0 } });
}

async function updatePassword(req, res) {
  return withRoomOperation("office", async () => {
  if (!await req.verifyOfficeIdentity()) return res.status(401).json({ message: "身份已失效" });
  const room = getRoom(req.params.id);
  const ownerMatches = room && room.ownerId === String(req.auth.sub);
  if (!ownerMatches) return res.status(403).json({ message: "无权修改此房间" });
  const currentPassword = String(req.body?.currentPassword || "");
  const password = String(req.body?.password || "");
  if (!currentPassword || !password) return res.status(400).json({ message: "旧密码和新密码不能为空" });
  if (currentPassword !== room.password) return res.status(401).json({ message: "旧密码错误" });
  if (password.length < 4) return res.status(400).json({ message: "密码至少 4 位" });
  await commitRoom(room, () => { room.password = password.slice(0, 120); });
  res.json({ ok: true });
  });
}

async function updateName(req, res) {
  return withRoomOperation("office", async () => {
    if (!await req.verifyOfficeIdentity()) return res.status(401).json({ message: "身份已失效" });
    const room = getRoom(req.params.id);
    if (!room || room.ownerId !== String(req.auth.sub)) return res.status(403).json({ message: "无权修改此房间" });
    const name = String(req.body?.name || "").trim();
    if (!name || name.length > 80) return res.status(400).json({ message: "房间名称须为 1 至 80 个字符" });
    const existing = findRoomByName(name);
    if (existing && existing.id !== room.id) return res.status(409).json({ message: "房间名称已存在，请使用其他名称" });
    await commitRoom(room, () => { room.name = name; });
    res.json({ room: { id: room.id, name: room.name, protected: Boolean(room.password) } });
  });
}

async function remove(req, res) {
  return withRoomOperation("office", async () => {
  if (!await req.verifyOfficeIdentity()) return res.status(401).json({ message: "身份已失效" });
  const room = getRoom(req.params.id);
  if (!room || room.ownerId !== String(req.auth.sub)) return res.status(403).json({ message: "无权删除此房间" });
  const keys = listRoomImageKeys(req.params.id);
  await removeRoom(req.params.id);
  for (const key of keys) oss.removeObject(key).catch((error) => log.error({ err: error, key }, "Office 房间图片清理失败"));
  res.status(204).end();
  });
}

module.exports = { list, listMine, create, updateName, updatePassword, remove };
