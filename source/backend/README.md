# Backend Node Services

`framework/` 是本地公共包源码；`server-auth`、`server-wwjing` 和 `server-node` 是相互独立的服务，各自维护 `node_modules`。

## Docker

Docker 构建上下文必须使用本目录：

```powershell
docker build -f server-auth/Dockerfile .
docker build -f server-wwjing/Dockerfile .
docker build -f server-node/Dockerfile .
```

每个服务也提供自己的 `docker-compose.yml`。

修改代码、Dockerfile 或 framework 包后，使用以下命令强制重建并重新创建容器：

```powershell
docker compose down
docker compose build --no-cache <service>
docker compose up -d --force-recreate <service>
```

例如：

```powershell
cd server-auth
docker compose down
docker compose build --no-cache server-auth
docker compose up -d --force-recreate server-auth
docker compose ps
docker compose logs --tail 100 server-auth
```

普通的 `docker compose up` 只启动已有容器，不保证重新构建源码；`docker restart` 也不会更新镜像内容。

## 日志

服务通过 `@wwj/logger` 打日志，业务代码里直接 `const { logger } = require('@wwj/logger')` 即可输出；请求日志和未捕获异常由 `createApp({ logger })` 自动接入，处理请求时可用 `req.log` 带上 `reqId`。

生产环境同时写 stdout 和 `/app/logs`（compose 挂载到各服务目录下的 `logs/`，按天轮转保留 14 个历史文件）；本地设置 `LOG_DIR=logs` 时写到对应服务目录下的 `logs/`。完整环境变量见 `framework/packages/logger/README.md`。

## CI/CD

`.github/workflows/backend-node.yml` 会按服务分别执行依赖安装、JavaScript 语法检查、测试和 Docker 构建；`main` 分支还会自动 SSH 到服务器，拉取最新代码、重建三个服务、执行迁移并重新启动。

Office 已迁移到 `server-wwjing`；`server-node` 只保留书签、AI、传输等自身业务，Office 测试和房间 WebSocket 不再由 `server-node` 运行。
