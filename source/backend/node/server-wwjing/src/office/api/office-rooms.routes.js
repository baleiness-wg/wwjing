const express = require("express");
const officeAuth = require("../middleware/office-auth");
const officeRoomService = require("../service/office-room.service");

// 房间集合（资源 CRUD），挂载在 /api/office/rooms 下：房间通过 URL 的 :id 或 ?name= 指明。
// 全部接口要求 Office 身份。
const router = express.Router();
router.use(...officeAuth);
router.get("/mine", officeRoomService.listMine);
router.get("/", officeRoomService.list);
router.post("/", officeRoomService.create);
router.patch("/:id/name", officeRoomService.updateName);
router.patch("/:id/password", officeRoomService.updatePassword);
router.delete("/:id", officeRoomService.remove);

module.exports = router;
