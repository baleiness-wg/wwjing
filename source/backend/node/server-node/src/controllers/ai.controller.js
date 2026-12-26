const aiService = require("../services/ai.service");
const bookmarkItemService = require("../services/bookmark-item.service");
const logger = require("../logger");

function validateInput(body = {}) {
  if (!body || typeof body !== "object") return "请求内容无效";
  if (!body.context || typeof body.context !== "object") return "目录上下文无效";
  if (typeof body.message !== "string" || !body.message.trim() || body.message.length > aiService.MAX_MESSAGE_LENGTH) {
    return "问题不能为空且不能超过 4000 个字符";
  }
  if (!Array.isArray(body.history) || body.history.length > aiService.MAX_HISTORY_MESSAGES) {
    return "对话历史数量无效";
  }
  if (body.history.some((entry) => !entry || !["user", "assistant"].includes(entry.role) || typeof entry.content !== "string" || !entry.content.trim() || entry.content.length > aiService.MAX_MESSAGE_LENGTH)) {
    return "对话历史内容无效";
  }
  return null;
}

async function loadAuthorizedContext(userId, input = {}) {
  const directoryId = input.directoryId === null || input.directoryId === undefined || input.directoryId === ""
    ? undefined
    : String(input.directoryId);
  const result = await bookmarkItemService.list(userId, {
    folderId: directoryId,
    includeDescendants: "true",
    page: 1,
    pageSize: aiService.MAX_CONTEXT_ITEMS
  });
  return {
    directoryId: directoryId ?? null,
    directoryName: typeof input.directoryName === "string" ? input.directoryName : "",
    directoryPath: typeof input.directoryPath === "string" ? input.directoryPath : "",
    loadedItemCount: result.total,
    items: result.items
  };
}

async function chat(req, res, next) {
  const invalidMessage = validateInput(req.body);
  if (invalidMessage) {
    return res.status(400).json({ error: { code: "AI_INVALID_INPUT", message: invalidMessage } });
  }

  const startedAt = Date.now();
  const requestLogger = req.log || logger;
  try {
    const context = await loadAuthorizedContext(req.auth.sub, req.body.context);
    const result = await aiService.chat({
      context,
      message: req.body.message,
      history: req.body.history
    });
    requestLogger.info({
      userId: req.auth.sub,
      directoryId: result.context.directoryId,
      itemCount: result.context.items.length,
      messageLength: req.body.message.length,
      durationMs: Date.now() - startedAt,
      truncated: result.truncated
    }, "ai chat completed");
    return res.json({ answer: result.answer, truncated: result.truncated });
  } catch (error) {
    requestLogger.warn({
      userId: req.auth.sub,
      directoryId: req.body.context.directoryId,
      messageLength: req.body.message.length,
      durationMs: Date.now() - startedAt,
      errorCode: error.code || "AI_PROVIDER_ERROR",
      providerStatus: error.providerStatus,
      providerReason: error.providerReason,
      attempts: error.attempts
    }, "ai chat failed");
    return next(error);
  }
}

module.exports = { chat, validateInput, loadAuthorizedContext };
