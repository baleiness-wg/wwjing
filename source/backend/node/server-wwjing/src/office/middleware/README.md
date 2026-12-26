# Office Middleware

Office 业务专属的 Express 中间件。

```text
office-auth.js
```

`office-auth.js` 负责读取 Office 游客或会话请求头，调用 `guest-service` 验证身份，并将身份写入 `req.auth`。认证错误使用公共认证中间件的默认错误对象，不需要重复传入 `createError`。
