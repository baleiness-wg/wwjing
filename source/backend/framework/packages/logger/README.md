# @wwj/logger

后端统一日志封装，基于 pino。业务代码任何位置都可以直接打日志，生产环境同时输出到 stdout 和按天轮转的日志文件。

## 使用

```js
const { logger } = require('@wwj/logger')

logger.info({ userId, size }, '上传文件')

const log = logger.child({ module: 'transfer.service' })
log.warn({ path }, '文件不存在')
```

请求处理中优先使用 `req.log`，会自动带上 `reqId`：

```js
req.log.info({ userId }, '操作成功')
```

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `LOG_LEVEL` | `info` | 最低输出级别 |
| `LOG_SERVICE` | 未设置 | 设置后每条日志带上 `service` 字段；不设置则不带（同时不带 pino 默认的 `pid`、`hostname`） |
| `LOG_PRETTY_IGNORE` | `pid,hostname` | pretty 输出里要隐藏的字段，逗号分隔；设为空字符串则不隐藏 |
| `LOG_DIR` | 未设置 | 日志目录；设置后按天轮转写入 `app.YYYY-MM-DD.N.log`，保留 14 个历史文件 |
| `LOG_PRETTY` | 非生产环境 `true` | 是否用 pino-pretty 格式化终端（stdout）输出；生产环境终端为 JSON |
| `LOG_FILE_PRETTY` | `true` | 日志文件是否用 pretty 可读格式写入（不含颜色）；设为 `false` 时写 JSON 行 |

日志文件默认是 pretty 多行文本，`msg` 在第一行，其余字段缩进在下面：

```
[2027-01-02 03:43:09.078 +0800] INFO: hello file
    module: "demo"
    userId: 1
```

日志里的 `time` 为带本地时区偏移的 ISO 时间（如 `2027-01-02T03:55:12.345+08:00`），pretty 输出的时间同样按进程时区显示；两个服务的 Dockerfile 和 compose 已设置 `TZ=Asia/Shanghai`。

`pino-pretty` 在 `dependencies` 中，生产镜像也会安装；只是 `LOG_PRETTY` 默认关闭，终端输出保持 JSON 方便容器采集。

## 自定义实例

```js
const { createLogger } = require('@wwj/logger')
const logger = createLogger({ level: 'debug', service: 'worker', pretty: false, filePretty: true, prettyIgnore: 'pid,hostname' })
```

敏感字段（`password`、`token`、`secret`、`authorization`、`cookie` 及其一层、两层嵌套）会自动替换为 `[REDACTED]`。
