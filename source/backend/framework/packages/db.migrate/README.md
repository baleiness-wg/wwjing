# @wwj/db.migrate

通用 PostgreSQL SQL 迁移执行器。

```js
const path = require('path')
const { migrate } = require('@wwj/db.migrate')

await migrate({
  pool,
  directory: path.join(__dirname, 'migrations'),
  tableName: 'wj_auth_schema_migration'
})
```

功能：

- 按文件名顺序执行目录下的 `.sql`
- 自动创建迁移记录表
- 由项目的第一个 SQL 迁移文件创建迁移记录表
- 跳过已执行文件
- 单事务执行并失败回滚
- 支持通过 `tableName` 配置迁移记录表名
