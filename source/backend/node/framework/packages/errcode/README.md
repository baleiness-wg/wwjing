# @wwj/errcode

框架无关的错误码核心包。

## 使用

```js
const errcode = require('@wwj/errcode')
const { BusinessError } = errcode

throw new BusinessError({
  errorCode: 'AUTH_TOKEN_INVALID',
  msg: 'Token 无效或已过期'
})
```

`directory` 中的 JSON 文件会与内置 `common.json` 合并。`msgData` 只用于渲染消息模板，不会出现在响应中。

核心包不依赖 Express。

默认实例会自动加载当前项目 `errcode/` 目录。需要自定义目录时，再使用 `errcode.createErrcode({ directory })`。
