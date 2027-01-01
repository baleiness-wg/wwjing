# Whaleland Web

## 桌面 PWA

- 运行 `npm install` 和 `npm run build`，将 `dist/` 发布到 `/wwjing/`，其中 `dist/office/` 和 `dist/whaleland/` 是两个独立前端应用，并将 `/api`（包括 Office WebSocket）转发到现有服务端。
- Office 页面地址为 `/wwjing/office/`；Whaleland 页面地址为 `/wwjing/whaleland/`。
- 服务端须分别将 `/wwjing/office/` 回退到 `office/index.html`、将 `/wwjing/whaleland/` 回退到 `whaleland/index.html`，并正确提供两个 manifest、两个 Service Worker 和图标文件；建议对 HTML 和 `sw.js` 禁止长期缓存。
- 通过 HTTPS 访问；开发测试可使用 `localhost`。PWA 注册在生产构建中启用，可使用 `npm run preview` 本机验证。
- 在 Chrome 或 Edge 打开网站，通过地址栏安装按钮或浏览器菜单安装 Whaleland，之后可从桌面或开始菜单打开独立窗口。
- 在 Chrome 或 Edge 打开 `/wwjing/office/`，通过地址栏安装按钮或浏览器菜单安装 Wwjing Office；Office 和 Whaleland 使用不同的 manifest、应用 ID、启动地址和 Service Worker 作用域，可以分别独立打开。
- 功能需要连接现有服务端；断网时显示连接提示。页面及业务数据不由 Service Worker 缓存，重新加载即可获取最新版本。
- 前端按业务域组织代码：`src/apps/office` 对应 Office，`src/apps/whaleland` 对应 Whaleland；业务 API 放在各自业务目录的 `api/` 下，`src/shared` 只保留跨业务共享能力。
- 桌面图标由 `public/whale.svg` 生成透明 PNG；更新图标后若桌面仍显示旧图标，请关闭应用并重新安装，或刷新系统图标缓存。

## 收藏接口

收藏业务不再区分空间，所有收藏夹和收藏项统一展示和操作。请求不得发送或依赖 `space` 参数。

- `GET /api/bookmarks/folders`：获取全部收藏夹。
- `POST /api/bookmarks/folders`、`PATCH /api/bookmarks/folders/:id`：创建或更新收藏夹，请求体使用 `name`、`parentId`、`position` 等字段。
- `DELETE /api/bookmarks/folders/:id`：删除收藏夹。
- `GET /api/bookmarks/items`：按 `page`、`pageSize`、`query`、`folderId`、`folderIds`、`uncategorized` 等参数查询全部收藏项。
- `POST /api/bookmarks/items`、`PATCH /api/bookmarks/items/:id`：创建或更新收藏项。
- `GET /api/bookmarks/items/:id`、`DELETE /api/bookmarks/items/:id`：读取或删除收藏项。
- `PATCH /api/bookmarks/items/:id/pin`：更新收藏项置顶状态，请求体为 `folderId` 和 `pinned`。
- `GET /api/bookmarks/random`：按 `folderId`、`folderIds`、`uncategorized` 从全部收藏中随机获取一项。
