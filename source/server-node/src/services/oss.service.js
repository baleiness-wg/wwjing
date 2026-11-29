const OSS = require("ali-oss");
const config = require("../config");
const crypto = require("node:crypto");
const BookmarkError = require("./bookmark-errors");
const path = require("node:path");

let cachedClient = null;

function client() {
  if (cachedClient) return cachedClient;
  const { region, bucket, endpoint, accessKeyId, accessKeySecret } = config.oss;
  const missing = [
    ["OSS_REGION", region],
    ["OSS_BUCKET", bucket],
    ["OSS_ENDPOINT", endpoint],
    ["OSS_ACCESS_KEY_ID", accessKeyId],
    ["OSS_ACCESS_KEY_SECRET", accessKeySecret]
  ].filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) {
    throw new BookmarkError(503, "OSS_NOT_CONFIGURED", `OSS 尚未配置：缺少 ${missing.join(", ")}`);
  }
  cachedClient = new OSS({ region, bucket, endpoint, accessKeyId, accessKeySecret, secure: true });
  return cachedClient;
}

function isConfigured() {
  try { client(); return true; } catch { return false; }
}

async function putObject(key, buffer, contentType) {
  if (!key) throw new BookmarkError(400, "INVALID_IMAGE", "缺少对象 key");
  await client().put(key, buffer, { headers: { "Content-Type": contentType || "application/octet-stream" } });
  return key;
}

async function getObject(key) {
  const result = await client().get(key);
  return { content: result.content, contentType: result.res?.headers?.["content-type"] || "application/octet-stream" };
}

async function removeObject(key) {
  if (!key) return;
  await client().delete(key);
}

async function upload(userId, itemId, file) {
  if (!file || !file.buffer) throw new BookmarkError(400, "INVALID_IMAGE", "请选择图片文件");
  const extension = path.extname(file.originalname || "").toLowerCase().replace(".", "");
  const allowedExtensions = new Set(["jpg", "jpeg", "png", "webp", "gif", "heic", "heif"]);
  const allowedMime = /^image\/(jpeg|jpg|png|webp|gif|heic|heif)$/i.test(file.mimetype || "");
  const allowedByName = allowedExtensions.has(extension);
  if (!allowedMime && !allowedByName) {
    throw new BookmarkError(400, "INVALID_IMAGE", "仅支持 JPG、PNG、WEBP 或 GIF 图片");
  }
  if (file.size > 10 * 1024 * 1024) throw new BookmarkError(400, "INVALID_IMAGE", "图片不能超过 10 MB");
  const normalizedExtension = extension === "jpeg" ? "jpg" : extension || "jpg";
  const contentType = allowedMime ? file.mimetype : `image/${normalizedExtension}`;
  const key = `users/${userId}/bookmarks/${itemId}/${crypto.randomUUID()}.${normalizedExtension}`;
  const ossClient = client();
  await ossClient.put(key, file.buffer, { headers: { "Content-Type": contentType } });
  const url = ossClient.signatureUrl(key, {
    expires: config.oss.signedUrlExpires,
    response: { "content-disposition": "inline" }
  });
  return { key, url, expiresIn: config.oss.signedUrlExpires };
}

function signedUrl(value) {
  if (!value) return value;
  const endpoint = config.oss.endpoint.replace(/^https?:\/\//, "");
  let key = value;
  try {
    const url = new URL(value);
    if (!url.hostname.includes(endpoint.split("/")[0])) return value;
    key = decodeURIComponent(url.pathname.replace(/^\//, ""));
  } catch (_) { /* value may already be an object key */ }
  try {
    return client().signatureUrl(key, {
      expires: config.oss.signedUrlExpires,
      response: { "content-disposition": "inline" }
    });
  } catch (_) {
    return value;
  }
}

function objectKey(value) {
  if (!value) return value;
  const endpoint = config.oss.endpoint.replace(/^https?:\/\//, "");
  try {
    const url = new URL(value);
    if (url.hostname.includes(endpoint.split("/")[0])) {
      return decodeURIComponent(url.pathname.replace(/^\//, ""));
    }
  } catch (_) { /* already an object key */ }
  return value;
}

function signImages(images = []) {
  return images.map(signedUrl);
}

module.exports = { upload, signedUrl, signImages, objectKey, putObject, getObject, removeObject, isConfigured };
