# Whaleland AI Agent 核心修缮章节

普通 AI API 接入已经基本完成，不需要重复修缮。下面只保留真正决定 Agent 能力的部分，按 `01` 到 `09` 顺序执行。

## 一句话理解

你现在的 Whaleland 是“调用大模型回答问题”。

Agent 是：

```text
用户提出目标
-> AI 理解意图
-> AI 选择工具
-> 后端校验权限并执行
-> AI 根据结果继续处理
-> 返回答案或请求用户确认
```

## 章节顺序

| 章节 | 内容 | 优先级 |
| --- | --- | --- |
| 01 | 可信上下文和权限边界 | P0 |
| 02 | 收藏检索和 RAG | P0 |
| 03 | Tool Calling 工具系统 | P0 |
| 04 | Agent 决策循环 | P0 |
| 05 | 写操作和人工确认 | P1 |
| 06 | 多步骤工作流和状态 | P1 |
| 07 | 记忆和个性化 | P2 |
| 08 | Agent 评测和观测 | P1 |
| 09 | 可靠性、成本和上线 | P1 |

## Agent 应用开发包含什么

| 方向 | 作用 |
| --- | --- |
| Python/JavaScript、HTTP、JSON | 写应用和调用接口 |
| Prompt | 规定 AI 的角色、边界和回答方式 |
| 结构化输出 | 让 AI 返回程序可以读取的格式 |
| Tool Calling | 让 AI 请求调用你的后端能力 |
| RAG/检索 | 让 AI 查知识库或业务数据再回答 |
| 工作流与状态 | 处理多步骤任务、分支和失败恢复 |
| 记忆 | 保存会话和用户明确授权的偏好 |
| 权限与安全 | 防止越权、误操作和提示词注入 |
| 评测与日志 | 判断回答和工具调用是否可靠 |
| 部署与成本 | 让系统稳定、可控、可维护 |
| LangChain/LangGraph | 帮你组织上述能力的框架，不是 Agent 本身 |
| Embedding、向量库、多模态、微调 | 更深入的扩展方向，后学 |

## 当前项目关键文件

- 前端聊天：`web/src/shared/components/AiChatPanel.vue`
- 前端 AI API：`web/src/shared/api/ai.js`
- 页面上下文：`web/src/features/whaleland/layouts/AppLayout.vue`
- 后端 AI 路由：`server-node/src/routes/ai.routes.js`
- 后端 AI 控制器：`server-node/src/controllers/ai.controller.js`
- 后端 AI 服务：`server-node/src/services/ai.service.js`
- 收藏路由：`server-node/src/routes/bookmark.routes.js`
- 收藏服务：`server-node/src/services/bookmark-item.service.js`
- 目录服务：`server-node/src/services/bookmark-folder.service.js`

## 你当前应跳过的内容

- API Key 配置、普通聊天请求、基础超时和基础重试：已有实现。
- Transformer 数学、模型训练、RLHF、DPO：不是当前 Agent 修缮重点。
- LangChain 和 LangGraph：先理解原始工具调用，再决定是否引入。

## 轻重缓急

### 第一优先级：可信数据和工具执行

- 后端根据当前用户查询数据，不能相信前端传来的权限和收藏内容。
- AI 只能通过后端工具访问收藏。
- 工具参数、权限和结果必须由服务端校验。

### 第二优先级：形成 Agent 闭环

- 先实现只读工具和收藏检索。
- 实现模型请求工具、后端执行、结果回传模型的循环。
- 再增加写工具和人工确认。
- 最后做多步骤工作流。

### 第三优先级：质量和生产能力

- 评测工具选择、参数、答案、权限和提示词注入。
- 统计每次 Agent 运行的步骤、耗时、Token 和费用。
- 做好幂等、重试、降级、部署和监控。
- 统计耗时、Token、费用、失败率。
- 做好幂等、重试、降级、部署和监控。

### 暂后方向

- LangChain、LangGraph、Embedding、向量数据库和多模态。
- 本地模型、模型部署、量化、GPU 和 Fine-tuning。

## Whaleland 的机会

Whaleland 已经有用户、收藏、目录、搜索、分享、随机推荐和 AI 聊天，适合发展成：

> 能理解个人收藏，帮助用户搜索、总结、推荐、整理，并在确认后执行操作的个人知识 Agent。

当前最值得改造的地方：

1. AI 上下文由后端按用户权限生成。
2. 增加 `search_bookmarks` 等只读工具。
3. 把全量收藏改成按需检索。
4. 增加“AI 提议操作 -> 用户确认 -> 后端执行”。
5. 最后再做多步骤整理和自动化工作流。

## 最终能力目标

当你能独立完成下面的闭环，就基本掌握了 Agent 应用开发：

```text
用户自然语言需求
-> AI 判断是否需要工具
-> 后端按权限查询或执行
-> AI 解释结果
-> 危险操作等待确认
-> 有日志、评测、错误处理和成本控制
```

暂时不需要先学模型训练、复杂数学、RLHF 或框架源码。先把一个真实业务应用从“AI 问答”升级成“安全的工具型 Agent”。
