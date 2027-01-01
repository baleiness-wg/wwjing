const { createAuthMiddleware } = require("@wwj/middleware-auth");
const { BusinessError, hasCode, registry } = require("@wwj/errcode");

// 远端 auth 返回的 errorCode 是具体业务码（如 AUTH_401003），
// 统一错误处理按错误码名称（如 AUTH_TOKEN_INVALID）查找定义，这里做一次反查映射。
function resolveErrorName(value) {
  if (hasCode(value)) return value;
  const name = Object.keys(registry).find((key) => registry[key] === value);
  return name || "AUTH_TOKEN_INVALID";
}

function createBookmarkAuthMiddleware() {
  return createAuthMiddleware({
    authServiceUrl: process.env.AUTH_SERVICE_URL,
    createError: ({ type, message }) => new BusinessError({
      errorCode: resolveErrorName(type),
      msg: message
    })
  });
}

module.exports = createBookmarkAuthMiddleware;
