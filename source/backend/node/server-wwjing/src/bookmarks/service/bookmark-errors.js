const { BusinessError } = require("@wwj/errcode");

// 书签/上传业务错误：保留旧调用签名 (status, code, message, details)，
// 同时按新框架约定挂上 errorCode / httpStatus / data，交给统一错误处理输出。
class BookmarkError extends BusinessError {
  constructor(status, code, message, details = {}) {
    super({ errorCode: code, msg: message, httpStatus: status, data: details });
    this.name = "BookmarkError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

module.exports = BookmarkError;
