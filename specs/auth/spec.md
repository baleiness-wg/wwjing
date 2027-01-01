# auth 模块规格说明

- 版本：202701012214
- 最后更新：2027-01-01
- 模块名称：auth（账号认证与密码管理）

## 业务概述

auth 模块为 Web、微信小程序和 Flutter 客户端提供统一的注册、登录和已登录用户修改密码能力。所有正式账号必须通过同一登录接口认证，并使用同一用户身份和 Bearer JWT。

## 核心业务流程

- 用户登录后从 Web 用户菜单或 Flutter 账户菜单进入修改密码。
- Office 和微信小程序不得直接实现第二套用户名密码认证，必须先调用统一登录接口获取主账号令牌。
- 用户输入当前密码、新密码和确认新密码；客户端在提交前校验新密码两次一致且不为空。
- 服务端依据 Bearer JWT 确定当前用户，不接受客户端提交用户编号作为授权依据。
- 当前密码错误时拒绝更新并返回 401；新密码无效或确认不一致时返回 400。
- 修改成功后客户端清除当前令牌并返回登录页，用户使用新密码重新登录。
- 数据库迁移由独立命令执行，使用 workspace 包 `@wwj/db.migrate` 执行 `server-auth/db/migrations/000_create_schema_migrations.sql`；Auth 初始化表结构合并在一个 SQL 文件中，不在服务启动时自动执行。
- 注册时由数据库唯一约束保证用户名不重复，服务端将重复用户名错误转换为 HTTP 409。
- 登录失败统一返回业务码 `40106` 和“用户名或密码错误”，不泄露用户名是否存在；HTTP 状态码不承载业务错误。
- 受保护接口只接受 `Authorization: Bearer <token>` 格式，并由认证中间件验证后写入 `req.user`。
- 接口成功和失败响应统一使用 `{ code, data, msg }` JSON 对象；业务数据必须放在 `data` 内，不能展开到响应顶层；`code` 为数字协议码，`0` 表示成功，`1` 表示失败；使用已注册业务错误码时额外返回 `errorCode`，HTTP 状态码不承载业务错误。
- 新签发的 Access Token 不设置 JWT 过期时间；令牌仍须关联有效会话，会话按现有有效期和撤销规则失效。
- 用户修改密码或登出后递增 `token_version`，使此前签发的 Token 失效。
- 数据库迁移通过 Auth 专用的 `wj_auth_schema_migration` 记录已执行的 SQL 文件，重复执行迁移命令不会重复执行已完成文件；共享数据库的其他服务必须使用独立迁移表名。
- 认证业务码集中定义在 `server-auth/errcode.js`。
- `errcode.js` 同时维护业务码默认消息；响应未传入 `msg` 时自动使用对应默认消息，传入时允许覆盖默认消息。
- 业务码按业务域拆分为项目 `errcode/*.json`，由 `framework/packages/errcode/index.js` 加载并检查名称、编号重复；公共错误码由框架内置的 `framework/packages/errcode/common.json` 提供，业务项目不重复定义 `common.json`。
- `source/backend/node/framework/packages/errcode` 是与 Web 框架无关的错误码 workspace 包，负责加载错误码、渲染消息和提供 `BusinessError`；`framework/packages/com.response` 是纯响应协议包；`framework/integrations/express` 是 Express 整合层。
- `BusinessError` 的公共字段名为 `errorCode`；Express 适配层只依赖注入的错误码实例和异常对象契约，不直接引入错误码核心实现。
- Express 适配包的 `errcode` 为可选依赖；未注入时只提供 `{ code, data, msg }` 简单响应，注入后增加业务错误码、消息模板渲染和 HTTP 状态码映射。
- 本地 workspace 通过 `@wwj/errcode`、`@wwj/com.response`、`@wwj/express-integration` 等包名引用共享能力，使用方式与未来 npm 发布一致。
- `framework/packages/com.response` 是独立的框架无关响应协议包，只负责生成 `{ code, data, msg }` 和可选 `errorCode`；不依赖 Express 或 errcode。
- `framework/middleware/response/`、`framework/middleware/error-handler/` 和 `framework/middleware/auth/` 分别是独立的 Express 中间件模块，每个模块包含 `index.js` 和 `README.md`；`framework/integrations/express` 是整合器，按 `response -> setupRoutes -> 404 -> errorHandler` 顺序注册完整能力。
- Auth 认证接入由公共中间件读取 Authorization 请求头、调用业务方注入的认证函数并写入 `req.user`；Auth Service 负责 JWT 验证和 Session 查询，Mapper 不由中间件直接调用；认证异常统一通过 `next(err)` 交给全局错误处理中间件。
- 公共 `framework/middleware/auth.js` 不依赖 Auth Service、Mapper、JWT 配置或具体业务错误码；通过 `createAuthMiddleware({ authenticate, createError })` 注入认证函数和错误工厂，其他后台服务可直接复用。
- 公共认证中间件支持配置 `authServiceUrl`，自动调用 `${AUTH_SERVICE_URL}/internal/auth/introspect`；Auth 服务提供该接口校验 JWT 和 Session 并返回用户身份，其他服务不直接访问 Auth 数据库。
- `framework/integrations/express` 默认自动加载项目的 `errcode` 实例，业务入口通常只需引入 `installExpress`；特殊场景可显式传入自定义 `{ errcode }`。
- `createApp` 负责创建 Express 实例并自动注册 JSON body 解析、响应中间件、业务路由、404 和全局错误处理中间件；多个后台系统只需提供各自的 `setupRoutes(expressApp)`。
- 业务码使用“业务前缀 + 分类码 + 序号”的大写字符串，例如 `AUTH_401003`、`COMMON_400001`、`DB_500001`；业务代码仍使用语义名称引用错误码。
- 默认消息支持 `${name}` 占位符；业务调用优先显式传入 `msg`，动态消息同时传入 `msgData`，例如 `res.fail({ errorCode: 'DB_QUERY_ERROR', msgData: { className: 'user' }, msg: 'DB Error:${className}查询错误' })`。
- `res.success` 和 `res.fail` 统一接收对象参数；成功使用 `{ data, msg, msgData }`，失败使用 `{ errorCode, data, msg, msgData }`；`errorCode` 表示已注册业务错误码，`msgData` 注入默认消息模板，`msg` 覆盖默认消息，`data` 映射到响应的 `data` 字段；失败仅传 `msg` 时返回 `code: 1` 且不返回 `errorCode`。
- `msgData` 仅用于服务端渲染 `msg` 模板，不得作为响应字段返回；统一响应只允许返回 `code`、可选 `errorCode`、`data` 和 `msg`。
- 业务代码使用已注册 `errorCode` 时应同时显式传入 `msg`；动态消息场景同时传入 `msgData` 和包含占位符的 `msg`，保证调用处可以直接看出返回语义。
- 全局错误处理中间件 `framework/middleware/error-handler.js` 在所有路由之后注册；API 层通过 `next(err)` 传递异常，由该中间件统一转换为 `res.fail` 响应，未知异常只记录服务端日志并返回通用失败消息。
- `BusinessError` 使用对象参数 `{ errorCode, msg, msgData, data, httpStatus }`；业务代码使用错误码时优先显式传入消息，例如 `new BusinessError({ errorCode: 'AUTH_TOKEN_INVALID', msg: 'Token 无效或已过期' })`。
- 错误码定义可配置 `httpStatus`，Express 适配层据此设置 HTTP 状态码；未知异常统一返回 500；未知路由由 Express 适配层使用 `NOT_FOUND` 错误码返回 404。
- 未知异常必须使用公共 `SYSTEM_UNKNOWN_ERROR` 错误码生成默认消息和 HTTP 状态码，不在错误处理中间件中硬编码错误消息或状态码；原始异常仅记录在服务端日志中。
- 错误码框架先加载自身内置的 `common.json`，再从项目运行根目录下的 `errcode/` 目录加载业务码文件；项目目录不存在时仍可使用公共错误码，不依赖框架文件自身的相对目录层级。
- 认证代码按 `src/api`、`src/service`、`src/mapper` 分层：API 负责路由和响应，Service 负责认证业务，Mapper 负责数据库访问。
- 项目内部基础设施模块使用 Node 私有别名 `#db/*`、`#framework/*` 和 `#middleware/*`；`src/auth` 业务模块内部使用相对路径引用，避免为业务目录维护额外的 `package.json` 别名。
- `framework` 跨目录模块之间使用 `#framework/*` 私有别名；同一目录内的紧密实现依赖使用相对路径，例如 `errcode/index.js` 引用同目录的 `./error.js`。
- 登录为每个设备创建独立 `wj_auth_session` 会话；Access Token 本身无过期时间，Refresh Token 只保存哈希并支持轮换，会话有效期默认 30 天，可通过 `REFRESH_TOKEN_TTL_MS` 配置。
- 认证中间件通过 JWT 中的 `sid` 校验数据库中的有效会话。
- `/refresh` 刷新当前设备会话，`/logout` 退出当前设备，`/logout-all` 退出全部设备；修改密码后撤销全部会话。
- 提供 `/health` 数据库健康检查，并在进程退出时关闭 HTTP 服务和数据库连接池。
- `wj_auth_user` 仅保存用户身份和密码，设备登录状态保存于 `wj_auth_session`，不在用户表保存 Token 数组或 Token 版本字段。
- JWT 签名无效或过期返回 `AUTH_TOKEN_INVALID`；会话查询失败返回 `DB_QUERY_ERROR`，不混淆认证错误和数据库故障。
- Service 和 Mapper 使用 `BusinessError` 传递业务码，默认消息统一由 errcode 框架生成。
- Auth Service 方法统一使用 `auth` 前缀，用户 Mapper 使用 `authUser` 前缀，会话 Mapper 使用 `authSession` 前缀，避免通用方法名在服务扩展后产生歧义。

## 数据模型

- `wj_auth_user` 表包含自增主键 `id`、唯一且非空的 `username`、非空的 `password` 和自动生成的 `created_at`。
- `username` 使用唯一约束，避免同一用户名重复注册。
- 数据库连接参数从项目 `.env` 文件读取。
- Auth 服务根地址统一通过环境变量 `AUTH_SERVICE_URL` 配置，例如 `http://127.0.0.1:3007`；其他后台服务通过该地址调用 Auth 接口，不直接依赖 Auth 数据库或内部模块。

## 页面布局约束

- Web 端在顶部用户菜单中提供“修改密码”，使用对话框完成操作。
- Flutter 端在侧边账户区域提供“修改密码”，使用 Material 对话框完成操作。
- 密码输入框必须为隐藏输入，提交期间禁用重复提交。

## 接口说明

### 统一登录

- **接口路径**：`/api/auth/login`
- **请求方式**：POST
- **请求参数**：JSON 包含 `username` 和 `password`。
- **返回参数**：成功返回统一用户信息和 Bearer JWT；失败返回 `message`。

```json
{
  "username": "demo",
  "password": "password"
}
```

```json
{
  "user": { "id": 1, "username": "demo" },
  "token": "Bearer eyJ..."
}
```

### 修改密码

- **接口路径**：`/api/auth/change-password`
- **请求方式**：POST
- **请求参数**：必须携带 `Authorization: Bearer <token>`；JSON 包含 `currentPassword`、`newPassword`、`confirmPassword`。
- **返回参数**：成功返回消息；失败返回 `message`，当前密码错误为 HTTP 401。

```json
{
  "currentPassword": "old-password",
  "newPassword": "new-password",
  "confirmPassword": "new-password"
}
```

```json
{
  "message": "密码修改成功"
}
```

## 版本记录

| 日期 | 版本 | 变更说明 |
|------|------|----------|
| 2026-11-01 | 202611010001 | 新增 Flutter 与 Web 修改密码及服务端接口规格 |
| 2026-12-22 | 202612220739 | 统一 Web、微信小程序、Flutter 和 Office 使用的正式账号登录接口 |
| 2026-12-23 | 202612231000 | 增加独立执行 migrations 目录 SQL 文件的数据库迁移约束 |
| 2026-12-24 | 202612241100 | 完善重复用户名、登录失败和 Bearer Token 格式处理 |
| 2026-12-24 | 202612241200 | 统一 JSON 响应、增加 Token 版本失效机制和迁移执行记录 |
| 2026-12-24 | 202612241300 | 统一使用业务码 `code` 和消息字段 `msg`，不使用 HTTP 状态码表达业务错误 |
| 2026-12-24 | 202612241400 | 增加业务码默认消息映射和统一响应构造函数 |
| 2026-12-24 | 202612241500 | 按业务拆分业务码 JSON，增加动态加载器和响应中间件 |
| 2026-12-24 | 202612241600 | 改为项目级错误码初始化，业务文件无需导入 errcode |
| 2026-12-24 | 202612241700 | 将错误码加载器和响应中间件拆分到 framework/errcode 目录 |
| 2026-12-24 | 202612241800 | 合并错误码加载与响应中间件初始化，简化项目接入方式 |
| 2026-12-24 | 202612241900 | 改用语义化大写业务码并增加 msgdata 动态消息替换 |
| 2026-12-24 | 202612242000 | 分离错误码服务与 Express 响应适配中间件职责 |
| 2026-12-24 | 202612242100 | 将 Express 错误码适配中间件归入 framework/errcode 目录 |
| 2026-12-24 | 202612242110 | 将应用中的错误码中间件变量命名为 errcode |
| 2026-12-24 | 202612242200 | 将返回业务码统一为业务前缀、分类码和序号格式 |
| 2026-12-24 | 202612242210 | 为业务错误码调用补充显式消息 |
| 2026-12-24 | 202612242220 | 从项目根目录加载 errcode 业务码目录 |
| 2026-12-24 | 202612242300 | 将认证代码拆分为 api、service 和 mapper 三层 |
| 2026-12-24 | 202612242400 | 使用项目包自引用替换跨层相对路径 |
| 2026-12-24 | 202612242500 | 使用 Node 私有 imports 别名移除项目名称依赖 |
| 2026-12-24 | 202612242600 | 将项目内部模块引用统一收敛到 #root 根目录别名 |
| 2026-12-24 | 202612242700 | 改为企业级按业务域和基础设施划分 Node imports 别名 |
| 2026-12-24 | 202612242800 | 使用独立 auth_sessions 表实现多设备会话、刷新和登出 |
| 2026-12-24 | 202612242810 | 清理用户级 Token 版本逻辑并区分会话校验与数据库错误 |
| 2026-12-24 | 202612242820 | 统一使用 BusinessError 传递业务错误码 |
| 2026-12-24 | 202612242830 | 统一 Auth Service、用户 Mapper 和会话 Mapper 方法命名 |
| 2026-12-26 | 202612260001 | 优化 res.fail 参数封装，支持按类型传入自定义消息或动态消息参数 |
| 2026-12-26 | 202612260002 | 将公共错误码内置到 errcode 框架，项目仅维护业务错误码 |
| 2026-12-26 | 202612260003 | 统一 BusinessError 与 res.fail 的消息和动态参数调用方式 |
| 2026-12-26 | 202612260004 | 移除 auth 业务目录别名，模块内部改用相对路径引用 |
| 2026-12-26 | 202612260005 | 拆分错误码与响应中间件，统一返回 code、data、msg 结构 |
| 2026-12-26 | 202612260006 | 改用数字协议码，成功为 0、失败为 1，并保留可选 errorCode |
| 2026-12-26 | 202612260007 | 统一 res.fail 对象参数，并将失败业务数据映射到 data 字段 |
| 2026-12-26 | 202612260008 | 为错误码调用补充显式消息，提升业务代码可读性 |
| 2026-12-26 | 202612260009 | 统一 res.success 和 res.fail 的对象参数调用形式 |
| 2026-12-26 | 202612260011 | 注册全局错误处理中间件，统一处理 BusinessError 和未知异常 |
| 2027-01-01 | 202701012214 | 数据库表统一使用 wj_ 前缀：用户表改为 wj_auth_user，会话表改为 wj_auth_session |
| 2026-12-26 | 202612260012 | 明确 msgData 仅用于服务端消息渲染，禁止进入响应体 |
| 2026-12-26 | 202612260013 | 分离错误码核心与 Express 适配层，明确 framework 目录职责 |
| 2026-12-26 | 202612260015 | 统一未知异常通过 SYSTEM_UNKNOWN_ERROR 错误码处理 |
| 2026-12-26 | 202612260017 | 支持 Express 适配包无错误码核心时使用简单响应模式 |
| 2026-12-26 | 202612260019 | 新增独立 gen-response 包，分离响应协议与错误码能力 |
| 2026-12-26 | 202612260020 | 新增 gen-express 整合器并明确中间件与包入口职责 |
| 2026-12-26 | 202612260021 | 将核心包、中间件和 Express 整合器分离到明确目录 |
| 2026-12-26 | 202612260023 | 将统一响应包重命名为 com.response 并清理旧目录命名 |
| 2026-12-26 | 202612260025 | Express 整合器通过 routes 回调自动保证中间件注册顺序 |
| 2026-12-26 | 202612260026 | 增加 createApp，统一创建 Express 应用并减少后台系统重复接入代码 |
| 2026-12-26 | 202612260027 | 统一 framework 内部模块使用 #framework 别名引用 |
| 2026-12-26 | 202612260028 | 将路由注册回调参数从 router 更正为 app |
| 2026-12-26 | 202612260029 | 将路由配置回调命名为 configureRoutes，明确参数用途 |
| 2026-12-26 | 202612260030 | 将路由配置回调命名为 setupRoutes，明确由 Express 应用注册路由 |
| 2026-12-26 | 202612260031 | 移除 installExpress 对外接口，由 createApp 直接完成 Express 初始化 |
| 2026-12-26 | 202612260032 | 将 JWT 和 Session 校验从认证中间件下沉到 Auth Service |
| 2026-12-26 | 202612260033 | 将认证中间件提取为无业务依赖的公共 middleware |
| 2026-12-26 | 202612260034 | 增加 AUTH_SERVICE_URL 作为 Auth 服务统一根地址配置 |
| 2026-12-26 | 202612260035 | 将远程 Auth introspect 调用内置到公共认证中间件 |
| 2026-12-26 | 202612260036 | 将公共 middleware 拆分为独立目录和 index.js 入口 |
| 2026-12-26 | 202612260037 | 将 framework 提升为 backend/node workspace 共享包 |
| 2026-12-26 | 202612260039 | 提取通用 PostgreSQL SQL 迁移包 db.migrate |
| 2026-12-26 | 202612260040 | 将 Office 写操作限流提取为独立 middleware |
| 2026-12-26 | 202612260041 | 将 Office middleware 统一为独立目录和 index.js 入口 |
| 2026-12-26 | 202612260042 | 将所有业务服务改为独立 node_modules，通过 file 依赖使用本地 framework 包 |
| 2026-12-26 | 202612260043 | 为 Auth 迁移配置独立 auth_schema_migrations 表，避免共享数据库迁移表冲突 |
| 2026-12-26 | 202612260044 | 修复 Office Session 用户外键，改为引用统一 Auth 用户表 |
| 2026-12-26 | 202612260045 | 合并 Auth 数据库初始化迁移为单个 SQL 文件 |
| 2026-12-26 | 202612260018 | 本地 framework 按 npm 包入口提供自动初始化的 errcode 默认实例 |
| 2026-12-26 | 202612260024 | Express 整合器默认加载 errcode，简化应用入口依赖 |
| 2027-01-01 | 202701011512 | 新签发的 Access Token 不设置 JWT 过期时间，保留会话有效期与撤销机制 |
