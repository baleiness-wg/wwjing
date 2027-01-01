const express = require("express");
const errcode = require("@wwj/errcode");
const { createAuthMiddleware } = require("@wwj/middleware-auth");
const BookmarkError = require("../service/bookmark-errors");
const aiService = require("../service/ai.service");
const itemService = require("../service/bookmark-item.service");

// 收藏夹 AI 助手，挂载在 /api/ai 下：只把当前用户有权访问的收藏作为上下文交给模型。
const auth = createAuthMiddleware({ errcode });
const router = express.Router();
router.use(auth);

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
  const result = await itemService.list(userId, {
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

router.post("/chat", async (req, res) => {
  const invalidMessage = validateInput(req.body);
  if (invalidMessage) throw new BookmarkError(400, "AI_INVALID_INPUT", invalidMessage);
  const context = await loadAuthorizedContext(req.user.id, req.body.context);
  const result = await aiService.chat({
    context,
    message: req.body.message,
    history: req.body.history
  });
  res.success({ data: { answer: result.answer, truncated: result.truncated } });
});

module.exports = router;
