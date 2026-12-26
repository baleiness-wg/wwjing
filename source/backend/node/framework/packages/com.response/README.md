# @wwj/com.response

框架无关的统一响应结构包。

```js
const response = require('@wwj/com.response')

response.success({ data: { id: 1 }, msg: '登录成功' })
response.failure({ msg: '请求失败' })
```

输出结构固定为：

```json
{
  "code": 0,
  "data": {},
  "msg": "操作成功"
}
```

该包不依赖 Express 和 errcode。
