const multer = require("multer");

// 图片上传中间件：内存暂存，单张不超过 10 MB；格式与大小上限由 transfer/service/oss.service.js 再校验。
module.exports = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});
