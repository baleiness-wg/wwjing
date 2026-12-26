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

## CI/CD

`.github/workflows/backend-node.yml` 会按服务分别执行依赖安装、JavaScript 语法检查、测试和 Docker 构建；`main` 分支会发布镜像到 GHCR。

Office 已迁移到 `server-wwjing`；`server-node` 只保留书签、AI、传输等自身业务，Office 测试和房间 WebSocket 不再由 `server-node` 运行。
