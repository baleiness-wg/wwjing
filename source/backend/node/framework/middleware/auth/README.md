# Auth Middleware

公共 Bearer Token 认证中间件。

```js
const { createAuthMiddleware } = require('@wwj/middleware-auth')

const auth = createAuthMiddleware()
```

默认通过 `AUTH_SERVICE_URL` 调用 Auth 服务的 `/api/internal/auth/introspect` 接口，也可以注入 `authenticate` 函数。
