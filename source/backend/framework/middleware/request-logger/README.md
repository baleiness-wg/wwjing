# Request Logger Middleware

Express 请求日志中间件，基于 `pino-http`。由 `createApp` 传入 `logger` 时自动注册。

- 优先读取请求头 `x-request-id` 作为 `reqId`，没有则生成 UUID，并写回响应头。
- 每个请求挂载 `req.log`（带 `reqId` 的子 logger），业务代码可用 `req.log.info(...)` 打日志。
- 只记录 `req` 的 `id/method/url` 和 `res` 的 `statusCode`，不记录 headers、cookie 和请求体。
- 5xx 记为 `error`，4xx 记为 `warn`，其余 `info`；`/api/health` 不记录。

```js
const { createRequestLogger } = require('@wwj/middleware-request-logger')

app.use(createRequestLogger(logger))
```

`logger` 需要是 pino 实例（如 `@wwj/logger` 导出的 `logger`）。`options` 会覆盖默认配置。
