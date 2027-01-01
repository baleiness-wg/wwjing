const express = require("express");
const officeAuth = require("../middleware/office-auth");
const limitWrites = require("../middleware/write-limit");
const { createGuest, verifyGuest, verifySession, createSession, logoutSession, digest, newSecret } = require("../service/guest-service");
const errcode = require("@wwj/errcode");
const { createAuthMiddleware } = require("@wwj/middleware-auth");
const mainAuth = createAuthMiddleware({ errcode });
const { migrateGuestIdentity, withRoomOperation } = require("../service/room-manager");
const officeMembers = require("../service/office-members.service");
const usersModel = require("../mapper/user.mapper");

// Office 身份路由，挂载在 /api/office 下：游客创建、统一账号登录、当前身份查询、退出、游客迁移。
// 鉴权分界：POST /guest 与 POST /session 在还没有 Office 身份时也要能访问，所以必须放在 officeAuth 之前。
const router = express.Router();
router.post("/guest", limitWrites, async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.status(201).json(await createGuest());
});
router.post("/session", limitWrites, mainAuth, async (req, res) => {
  const user = await usersModel.findById(req.user?.id);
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
router.get("/guest", (req, res) => { res.set("Cache-Control", "no-store"); res.json(req.auth.userId ? { id: req.auth.identityId, username: req.auth.username, type: "user" } : { id: req.auth.guestId, type: "guest" }); });
router.post("/logout", limitWrites, async (req, res) => {
  if (!req.auth.sessionHash) return res.fail({ errorCode: "OFFICE_IDENTITY_INVALID", msg: "当前未登录" });
  const guest = await withRoomOperation("office", () => logoutSession(req.auth.sessionHash));
  res.set("Cache-Control", "no-store");
  res.json(guest);
});

module.exports = router;
