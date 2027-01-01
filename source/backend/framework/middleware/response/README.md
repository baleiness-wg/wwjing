# Response Middleware

为 Express 的 `res` 注入统一响应方法：

```js
res.success({ data, msg })
res.fail({ errorCode, data, msg, msgData })
```

由 `createApp` 自动注册。
