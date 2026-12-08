const express = require("express");
const officeAuth = require("../middlewares/office-auth");
const officeController = require("../controllers/office.controller");
const { createRateLimiter } = require("../utils/write-limits");
const { createGuest, verifyGuest, verifySession, createSession, logoutSession, digest, newSecret } = require("../services/guest-service");
const authService = require("../services/auth.service");
const mainAuth = require("../middlewares/auth");
const usersModel = require("../models/users.model");
const { migrateGuestIdentity, withRoomOperation } = require("../services/room-manager");
const wechatOffice = require("../services/wechat-office.service");
const officeMembers = require("../services/office-members.service");

const router = express.Router();
const allowWrite = createRateLimiter({ limit: 120, windowMs: 10000 });
function limitWrites(req, res, next) {
  // 不使用可伪造的游客昵称或转发头作为限流依据。
  if (allowWrite(req.socket.remoteAddress || "unknown")) return next();
  res.set("Retry-After", "10");
  return res.status(429).json({ message: "操作过于频繁，请稍后重试" });
}
router.post("/guest", limitWrites, async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.status(201).json(await createGuest());
});
router.post("/token-login", limitWrites, mainAuth, async (req, res) => {
  const user = await usersModel.findById(req.auth.sub);
  if (!user) return res.status(401).json({ message: "账号不存在或登录已失效" });
  const id = req.headers["x-office-guest-id"];
  const credential = req.headers["x-office-guest-credential"];
  const existingSession = req.headers["x-office-session"];
  let token;
  if (existingSession) {
    const session = await verifySession(existingSession);
    if (!session || String(session.userId) !== String(user.id)) return res.status(401).json({ message: "Office 账号与鲸界账号不一致" });
    token = existingSession;
  } else if (id || credential) {
    const guest = await verifyGuest(id, credential);
    if (!guest) return res.status(401).json({ message: "游客身份无效，无法迁移" });
    token = newSecret();
    await withRoomOperation("office", () => migrateGuestIdentity(guest.guestId, user, digest(token)));
    await officeMembers.migrateGuestToUser(guest.guestId, user.id);
  } else {
    token = await createSession(user.id);
  }
  res.set("Cache-Control", "no-store");
  res.json({ user: { id: user.id, username: user.username }, token });
});
router.use(...officeAuth);
router.get("/image/:id", officeController.image);
router.post("/image", limitWrites, ...officeController.uploadImage);
router.get("/guest", (req, res) => { res.set("Cache-Control", "no-store"); res.json(req.auth.userId ? { id: req.auth.identityId, username: req.auth.username, type: "user" } : { id: req.auth.guestId, type: "guest" }); });
router.post("/login", limitWrites, async (req, res) => {
  if (!req.auth.guestId) return res.status(400).json({ message: "请先退出当前账号" });
  const result = await authService.login(req.body || {});
  const token = newSecret();
  await withRoomOperation("office", () => migrateGuestIdentity(req.auth.guestId, result.user, digest(token)));
  await officeMembers.migrateGuestToUser(req.auth.guestId, result.user.id);
  res.set("Cache-Control", "no-store");
  res.json({ user: { id: result.user.id, username: result.user.username }, token });
});
router.post("/logout", limitWrites, async (req, res) => {
  if (!req.auth.sessionHash) return res.status(400).json({ message: "当前未登录" });
  const guest = await withRoomOperation("office", () => logoutSession(req.auth.sessionHash));
  res.set("Cache-Control", "no-store");
  res.json(guest);
});
router.post("/wechat/bind", limitWrites, async (req, res) => {
  const identityId = req.auth.userId ? `user:${req.auth.userId}` : `guest:${req.auth.guestId}`;
  const identityType = req.auth.userId ? "user" : "guest";
  const result = await wechatOffice.bindIdentity(identityId, identityType, req.body?.code);
  res.json({ ok: true, openid: result.openid });
});
router.post("/wechat/subscribe", limitWrites, async (req, res) => {
  const identityId = req.auth.userId ? `user:${req.auth.userId}` : `guest:${req.auth.guestId}`;
  const identityType = req.auth.userId ? "user" : "guest";
  const result = await wechatOffice.saveSubscription(identityId, identityType, req.body?.roomId, req.body?.templateId, req.body?.status);
  res.json({ ok: true, templateId: result.templateId, status: result.status });
});
router.get("/snapshot", officeController.snapshot);
router.post("/cell", limitWrites, officeController.updateCell);
router.post("/chat", limitWrites, officeController.sendChat);
router.post("/lock", limitWrites, officeController.updateLock);

module.exports = router;
