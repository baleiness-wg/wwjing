const express = require("express");
const officeAuth = require("../middleware/office-auth");
const officeService = require("../service/office.service");
const limitWrites = require("../middleware/write-limit");

// 房间内协作的 HTTP 半边，挂载在 /api/office 下：房间由请求头 x-office-room 指明上下文，不放在 URL 里。
// 与 office-ws.js 配对（WS 负责实时推送，这里负责请求-响应）。全部接口都要求 Office 身份。
const router = express.Router();
router.use(...officeAuth);
router.get("/image/:id", officeService.image);
router.post("/image", limitWrites, ...officeService.uploadImage);
router.get("/snapshot", officeService.snapshot);
router.post("/cell", limitWrites, officeService.updateCell);
router.post("/chat", limitWrites, officeService.sendChat);
router.post("/lock", limitWrites, officeService.updateLock);

module.exports = router;
