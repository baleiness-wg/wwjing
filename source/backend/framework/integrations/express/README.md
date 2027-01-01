# @wwj/express-integration

Express 整合器，按正确顺序注册响应中间件、请求日志、404 处理和全局错误处理中间件。

## 快速使用

```js
const { createApp } = require('@wwj/express-integration')

const app = createApp({
  setupRoutes(expressApp) {
    expressApp.use('/api', routes)
  }
})
```

`createApp` 会自动创建 Express、注册 JSON body 解析、响应中间件、404 和全局错误处理中间件。

底层中间件由 `@wwj/middleware-response`、`@wwj/middleware-request-logger` 和 `@wwj/middleware-error-handler` 提供。`createApp` 会自动按正确顺序注册，不需要手动调用底层中间件。

默认自动加载项目的 `errcode` 实例；需要自定义时再传入 `{ errcode }`。

传入 `logger`（pino 实例）时启用请求日志，并在错误处理中记录未捕获异常：

```js
const { logger } = require('@wwj/logger')

const app = createApp({
  logger,
  setupRoutes(expressApp) {
    expressApp.use('/api', routes)
  }
})
```
