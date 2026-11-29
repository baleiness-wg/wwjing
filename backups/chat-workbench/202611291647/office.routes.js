const express = require("express");
const officeAuth = require("../middlewares/office-auth");
const officeController = require("../controllers/office.controller");
const { createRateLimiter } = require("../office/write-limits");
const { createGuest, logoutSession, digest, newSecret } = require("../office/guest-service");
const authService = require("../services/auth.service");
const { migrateGuestIdentity, withRoomOperation } = require("../office/room-manager");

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
router.use(...officeAuth);
router.get("/guest", (req, res) => { res.set("Cache-Control", "no-store"); res.json(req.auth.userId ? { id: req.auth.identityId, username: req.auth.username, type: "user" } : { id: req.auth.guestId, type: "guest" }); });
router.post("/login", limitWrites, async (req, res) => {
  if (!req.auth.guestId) return res.status(400).json({ message: "请先退出当前账号" });
  const result = await authService.login(req.body || {});
  const token = newSecret();
  await withRoomOperation("office", () => migrateGuestIdentity(req.auth.guestId, result.user, digest(token)));
  res.set("Cache-Control", "no-store");
  res.json({ user: { id: result.user.id, username: result.user.username }, token });
});
router.post("/logout", limitWrites, async (req, res) => {
  if (!req.auth.sessionHash) return res.status(400).json({ message: "当前未登录" });
  const guest = await withRoomOperation("office", () => logoutSession(req.auth.sessionHash));
  res.set("Cache-Control", "no-store");
  res.json(guest);
});
router.get("/snapshot", officeController.snapshot);
router.post("/cell", limitWrites, officeController.updateCell);
router.post("/lock", limitWrites, officeController.updateLock);

module.exports = router;
