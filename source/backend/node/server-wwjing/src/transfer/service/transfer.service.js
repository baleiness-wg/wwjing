const path = require("node:path");
const { BusinessError } = require("@wwj/errcode");
const mapper = require("../mapper/transfer.mapper.js");

const MAX_FILE_SIZE = 100 * 1024 * 1024;

function transferError(name, msg, httpStatus) {
  return new BusinessError({ errorCode: name, msg, httpStatus });
}

// multer（busboy）按 latin1 解码 multipart 的 filename，中文文件名会乱码；这里还原成 UTF-8。
function decodeFileName(name) {
  if (!name) return name;
  const decoded = Buffer.from(name, "latin1").toString("utf8");
  return decoded.includes("\uFFFD") ? name : decoded;
}

async function getContent(userId) {
  const content = await mapper.findByUserId(userId);
  if (!content) return null;
  if (content.contentType === "text") {
    return { type: "text", text: content.payload.toString("utf8"), updatedAt: content.updatedAt };
  }
  return {
    type: "file",
    fileName: content.fileName,
    mimeType: content.mimeType,
    fileSize: Number(content.fileSize),
    updatedAt: content.updatedAt
  };
}

async function saveText(userId, text) {
  if (typeof text !== "string" || !text.trim()) {
    throw transferError("TRANSFER_TEXT_REQUIRED", "文字内容不能为空", 400);
  }
  await mapper.upsertText(userId, text);
  return { message: "content saved", type: "text" };
}

async function saveFile(userId, file) {
  if (!file) throw transferError("TRANSFER_FILE_REQUIRED", "请选择要保存的文件", 400);
  if (file.size > MAX_FILE_SIZE) {
    throw transferError("TRANSFER_FILE_TOO_LARGE", "文件不能超过 100 MB", 413);
  }
  const normalized = { ...file, originalname: path.basename(decodeFileName(file.originalname)) };
  await mapper.upsertFile(userId, normalized);
  return { message: "content saved", type: "file", fileName: normalized.originalname, fileSize: normalized.size };
}

async function getDownload(userId) {
  const content = await mapper.findByUserId(userId);
  if (!content) throw transferError("TRANSFER_CONTENT_NOT_FOUND", "暂无可下载的内容", 404);
  if (content.contentType !== "file") {
    throw transferError("TRANSFER_CONTENT_NOT_FILE", "当前内容不是文件", 409);
  }
  return content;
}

module.exports = { MAX_FILE_SIZE, getContent, saveText, saveFile, getDownload };
