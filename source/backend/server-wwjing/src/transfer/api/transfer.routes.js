const express = require("express");
const multer = require("multer");
const errcode = require("@wwj/errcode");
const { BusinessError } = errcode;
const { createAuthMiddleware } = require("@wwj/middleware-auth");
const service = require("../service/transfer.service.js");

// 单条内容中转接口，挂载在 /api/transfer 下：文字或文件二选一，按用户保存一条，可下载当前文件。
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: service.MAX_FILE_SIZE }
});

const auth = createAuthMiddleware({ errcode });
const router = express.Router();
router.use(auth);

router.get("/content", async (req, res) => {
  res.success({ data: { content: await service.getContent(req.user.id) } });
});

router.post("/content/text", async (req, res) => {
  const saved = await service.saveText(req.user.id, req.body && req.body.text);
  res.success({ data: saved });
});

// 把 multer 的上传错误（超限、字段不对）转成框架业务错误，避免落到 500
function uploadSingleFile(req, res, next) {
  upload.single("file")(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return next(new BusinessError({ errorCode: "TRANSFER_FILE_TOO_LARGE", msg: "文件不能超过 100 MB", httpStatus: 413 }));
      }
      return next(new BusinessError({ errorCode: "TRANSFER_FILE_REQUIRED", msg: "请选择要保存的文件", httpStatus: 400 }));
    }
    next(err);
  });
}

router.post("/content/file", uploadSingleFile, async (req, res) => {
  const saved = await service.saveFile(req.user.id, req.file);
  res.success({ data: saved });
});

router.get("/content/file", async (req, res) => {
  const content = await service.getDownload(req.user.id);
  res.type(content.mimeType).attachment(content.fileName).send(content.payload);
});

module.exports = router;
