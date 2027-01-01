const express = require("express");
const errcode = require("@wwj/errcode");
const { createAuthMiddleware } = require("@wwj/middleware-auth");
const imageUpload = require("../../transfer/api/image-upload");
const oss = require("../../transfer/service/oss.service");
const BookmarkError = require("../service/bookmark-errors");
const folderService = require("../service/bookmark-folder.service");
const itemService = require("../service/bookmark-item.service");
const metadataService = require("../service/bookmark-metadata.service");
const randomService = require("../service/bookmark-random.service");
const itemMapper = require("../mapper/bookmark-item.mapper");

// 书签接口，挂载在 /api/bookmarks 下：身份来自 server-auth 签发的 Bearer Token，req.user = { id, username }。
// 成功统一走 res.success 信封 { code, data, msg }；失败抛 BookmarkError，由统一错误处理转成 res.fail。
const auth = createAuthMiddleware({ errcode });
const router = express.Router();
router.use(auth);

router.post("/metadata", async (req, res) => {
  res.success({ data: { metadata: await metadataService.fetchMetadata(req.body) } });
});

router.get("/folders", async (req, res) => {
  res.success({ data: { folders: await folderService.list(req.user.id) } });
});
router.post("/folders", async (req, res) => {
  res.success({ data: { folder: await folderService.create(req.user.id, req.body) } });
});
router.patch("/folders/:id", async (req, res) => {
  res.success({ data: { folder: await folderService.update(req.user.id, req.params.id, req.body) } });
});
router.delete("/folders/:id", async (req, res) => {
  await folderService.remove(req.user.id, req.params.id);
  res.status(204).send();
});
router.post("/folders/:id/shares", async (req, res) => {
  res.success({ data: { shares: await folderService.share(req.user.id, req.params.id, req.body) } });
});
router.get("/folders/:id/shares", async (req, res) => {
  res.success({ data: { shares: await folderService.shares(req.user.id, req.params.id) } });
});
router.delete("/folders/:id/shares/:userId", async (req, res) => {
  await folderService.unshare(req.user.id, req.params.id, req.params.userId);
  res.status(204).send();
});

router.get("/items", async (req, res) => {
  res.success({ data: await itemService.list(req.user.id, req.query) });
});
router.post("/items", async (req, res) => {
  res.success({ data: { item: await itemService.create(req.user.id, req.body) } });
});
router.get("/items/:id", async (req, res) => {
  res.success({ data: { item: await itemService.get(req.user.id, req.params.id) } });
});
router.patch("/items/:id", async (req, res) => {
  res.success({ data: { item: await itemService.update(req.user.id, req.params.id, req.body) } });
});
router.delete("/items/:id", async (req, res) => {
  await itemService.remove(req.user.id, req.params.id);
  res.status(204).send();
});
router.patch("/items/:id/pin", async (req, res) => {
  if (typeof req.body?.pinned !== "boolean") {
    throw new BookmarkError(400, "INVALID_INPUT", "pinned 必须是布尔值");
  }
  await itemService.pin(req.user.id, req.params.id, req.body.folderId, req.body.pinned);
  res.status(204).send();
});
router.post("/items/:id/images", imageUpload.single("image"), async (req, res) => {
  const item = await itemService.get(req.user.id, req.params.id);
  const uploaded = await oss.upload(req.user.id, item.id, req.file);
  const images = [
    ...(item.images || []).map(oss.objectKey),
    uploaded.key
  ];
  const updated = await itemMapper.update(req.user.id, item.id, {
    folderId: item.folderId,
    folderIds: item.folderIds || [],
    title: item.title,
    description: item.description,
    images,
    sourceUrl: item.sourceUrl,
    normalizedUrl: item.normalizedUrl,
    sourceHost: item.sourceHost,
    metadata: item.metadata || {}
  });
  if (!updated) throw new Error("图片上传后收藏更新失败：找不到收藏条目");
  res.success({ data: { image: uploaded.url, images: updated.images || [uploaded.url] } });
});
router.get("/random", async (req, res) => {
  res.success({ data: { item: await randomService.random(req.user.id, req.query) } });
});

module.exports = router;
