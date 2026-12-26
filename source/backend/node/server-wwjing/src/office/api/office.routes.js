const express = require("express");
const officeAuth = require("../middleware/office-auth");
const officeService = require("../service/office.service");
const limitWrites = require("../middleware/write-limit");
const { createGuest, verifyGuest, verifySession, createSession, logoutSession, digest, newSecret } = require("../service/guest-service");
const { createAuthMiddleware } = require("@wwj/middleware-auth");
const mainAuth = createAuthMiddleware({
  authServiceUrl: process.env.AUTH_SERVICE_URL
});
const { migrateGuestIdentity, withRoomOperation } = require("../service/room-manager");
const officeMembers = require("../service/office-members.service");
const usersModel = require("../mapper/user.mapper");

const router = express.Router();
router.post("/guest", limitWrites, async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.status(201).json(await createGuest());
});
router.post("/session", limitWrites, mainAuth, async (req, res) => {
  const user = await usersModel.findById(req.user?.sub);
  if (!user) return res.fail({ errorCode: "AUTH_TOKEN_INVALID", msg: "账号不存在或登录已失效" });
  const id = req.headers["x-office-guest-id"];
  const credential = req.headers["x-office-guest-credential"];
  const existingSession = req.headers["x-office-session"];
  let token;
  if (existingSession) {
    const session = await verifySession(existingSession);
    if (!session || String(session.userId) !== String(user.id)) return res.fail({ errorCode: "OFFICE_IDENTITY_INVALID", msg: "Office 账号与鲸界账号不一致" });
    token = existingSession;
  } else if (id || credential) {
    const guest = await verifyGuest(id, credential);
    if (!guest) return res.fail({ errorCode: "OFFICE_IDENTITY_INVALID", msg: "游客身份无效，无法迁移" });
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
router.get("/image/:id", officeService.image);
router.post("/image", limitWrites, ...officeService.uploadImage);
router.get("/guest", (req, res) => { res.set("Cache-Control", "no-store"); res.json(req.auth.userId ? { id: req.auth.identityId, username: req.auth.username, type: "user" } : { id: req.auth.guestId, type: "guest" }); });
router.post("/logout", limitWrites, async (req, res) => {
  if (!req.auth.sessionHash) return res.fail({ errorCode: "OFFICE_IDENTITY_INVALID", msg: "当前未登录" });
  const guest = await withRoomOperation("office", () => logoutSession(req.auth.sessionHash));
  res.set("Cache-Control", "no-store");
  res.json(guest);
});
router.get("/snapshot", officeService.snapshot);
router.post("/cell", limitWrites, officeService.updateCell);
router.post("/chat", limitWrites, officeService.sendChat);
router.post("/lock", limitWrites, officeService.updateLock);

module.exports = router;
