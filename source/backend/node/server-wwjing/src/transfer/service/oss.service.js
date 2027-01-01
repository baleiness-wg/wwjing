const OSS = require("ali-oss");
const crypto = require("node:crypto");
const path = require("node:path");
const { BusinessError } = require("@wwj/errcode");

function uploadError(status, errorCode, message) {
  return new BusinessError({ errorCode, msg: message, httpStatus: status });
}

let cachedClient = null;

function ossConfig() {
  return {
    region: process.env.OSS_REGION || "",
    bucket: process.env.OSS_BUCKET || "",
    endpoint: process.env.OSS_ENDPOINT || "",
    accessKeyId: process.env.OSS_ACCESS_KEY_ID || "",
    accessKeySecret: process.env.OSS_ACCESS_KEY_SECRET || "",
    signedUrlExpires: Number(process.env.OSS_SIGNED_URL_EXPIRES) || 900
  };
}

function client() {
  if (cachedClient) return cachedClient;
  const { region, bucket, endpoint, accessKeyId, accessKeySecret } = ossConfig();
  const missing = [
    ["OSS_REGION", region],
    ["OSS_BUCKET", bucket],
    ["OSS_ENDPOINT", endpoint],
    ["OSS_ACCESS_KEY_ID", accessKeyId],
    ["OSS_ACCESS_KEY_SECRET", accessKeySecret]
  ].filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) {
    throw uploadError(503, "OSS_NOT_CONFIGURED", `OSS 尚未配置：缺少 ${missing.join(", ")}`);
  }
  cachedClient = new OSS({ region, bucket, endpoint, accessKeyId, accessKeySecret, secure: true });
  return cachedClient;
}

function isConfigured() {
  try { client(); return true; } catch { return false; }
}

async function upload(userId, itemId, file) {
  if (!file || !file.buffer) throw uploadError(400, "INVALID_IMAGE", "请选择图片文件");
  const extension = path.extname(file.originalname || "").toLowerCase().replace(".", "");
  const allowedExtensions = new Set(["jpg", "jpeg", "png", "webp", "gif", "heic", "heif"]);
  const allowedMime = /^image\/(jpeg|jpg|png|webp|gif|heic|heif)$/i.test(file.mimetype || "");
  if (!allowedMime && !allowedExtensions.has(extension)) throw uploadError(400, "INVALID_IMAGE", "仅支持 JPG、PNG、WEBP 或 GIF 图片");
  if (file.size > 10 * 1024 * 1024) throw uploadError(400, "INVALID_IMAGE", "图片不能超过 10 MB");
  const normalizedExtension = extension === "jpeg" ? "jpg" : extension || "jpg";
  const contentType = allowedMime ? file.mimetype : `image/${normalizedExtension}`;
  const key = `users/${userId}/bookmarks/${itemId}/${crypto.randomUUID()}.${normalizedExtension}`;
  const { signedUrlExpires } = ossConfig();
  const ossClient = client();
  await ossClient.put(key, file.buffer, { headers: { "Content-Type": contentType } });
  return { key, url: ossClient.signatureUrl(key, { expires: signedUrlExpires, response: { "content-disposition": "inline" } }), expiresIn: signedUrlExpires };
}

function objectKey(value) {
  if (!value) return value;
  try { return decodeURIComponent(new URL(value).pathname.replace(/^\//, "")); } catch { return value; }
}

function signedUrl(value) {
  try {
    const { signedUrlExpires } = ossConfig();
    return client().signatureUrl(objectKey(value), { expires: signedUrlExpires, response: { "content-disposition": "inline" } });
  } catch { return value; }
}

function signImages(images = []) { return images.map(signedUrl); }

module.exports = { upload, signedUrl, signImages, objectKey, isConfigured };
