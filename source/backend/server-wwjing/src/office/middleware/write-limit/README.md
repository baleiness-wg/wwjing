# Office Write Limit Middleware

限制 Office 写操作频率，按客户端连接地址计数。

```js
const limitWrites = require('../middleware/write-limit')

router.post('/cell', limitWrites, handler)
```
