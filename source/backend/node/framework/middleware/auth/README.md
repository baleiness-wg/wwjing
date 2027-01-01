# Auth Middleware

公共 Bearer Token 认证中间件。

```js
const { createAuthMiddleware } = require('@wwj/middleware-auth')

const auth = createAuthMiddleware()
```

默认通过 `AUTH_SERVICE_URL` 调用 Auth 服务的 `/api/internal/auth/introspect` 接口，也可以注入 `authenticate` 函数。

远端鉴权失败时返回的是业务码（如 `AUTH_401003`），可以注入 `errcode`（`@wwj/errcode` 实例）让中间件按注册表反查成错误名（如 `AUTH_TOKEN_INVALID`），统一错误处理才能匹配到对应的 HTTP 状态与文案：

```js
const errcode = require('@wwj/errcode')
const { createAuthMiddleware } = require('@wwj/middleware-auth')

const auth = createAuthMiddleware({ errcode })
```
