# wx-office 原生小程序

这是 Office 协作工作台的微信原生小程序首版，使用原生 JavaScript、WXML 和 WXSS 编写。

## 当前支持

- 创建、查询和密码进入 Office 房间
- 服务端游客身份注册和本地凭证保存
- 房间快照加载
- 工作表标题、列标题和普通文字单元格显示
- 单元格实时锁定、编辑、保存和解锁
- WebSocket 实时接收其他成员的单元格更新和在线人数
- 下拉刷新、横向滚动和按需追加空白行

## 导入微信开发者工具

1. 在微信开发者工具中选择“导入项目”。
2. 项目目录选择当前目录下的 `source/wx-office`。
3. 首次导入可暂时使用 `touristappid`，正式调试请替换为自己的小程序 AppID。
4. 打开 `app.js`，设置 `apiBaseUrl` 和 `wsBaseUrl`：

```js
globalData: {
  apiBaseUrl: "https://你的服务端域名",
  wsBaseUrl: "wss://你的服务端域名"
}
```

当前默认配置使用正式域名 `baleine.top`，HTTP 使用 `https://baleine.top`，WebSocket 使用 `wss://baleine.top`。如果正式域名变化，只需要同步修改 `app.js` 中的两个地址。

## 微信订阅消息配置

小程序端的“开启微信消息通知”需要先在 `app.js` 配置审核通过的订阅消息模板 ID：

```js
wechatTemplateId: "微信公众平台中的模板 ID"
```

服务端需要配置 `WX_MINIPROGRAM_APPID`、`WX_MINIPROGRAM_SECRET`、`WX_OFFICE_SUBSCRIBE_TEMPLATE_ID`，以及模板字段键名 `WX_OFFICE_FIELD_SOURCE`、`WX_OFFICE_FIELD_ROOM`、`WX_OFFICE_FIELD_AUTHOR`、`WX_OFFICE_FIELD_CONTENT`、`WX_OFFICE_FIELD_TIME`。你的模板对应配置为：`thing1` 消息来源、`thing7` 发布主体、`thing12` 发送人、`thing10` 消息内容、`time6` 发送时间。消息内容会自动组合为“单元格位置：具体内容”，例如“D25：需要补充说明”。游客和登录用户都可以绑定微信并订阅通知。

微信卡片消息不是在点击“开启通知”时发送，而是在授权成功后，由其他成员成功编辑同一房间时发送。一次性订阅消息每次发送都会消耗授权额度；取消授权、微信订阅消息总开关关闭、模板字段不匹配或没有重新绑定当前房间时，都不会收到卡片。

体验版发布前，需要在微信公众平台配置：

- `request` 合法域名：`https://baleine.top`
- `socket` 合法域名：`wss://baleine.top`

同时确认 Nginx 已将 `/api` 和 `/api/office/ws` 转发到 Node 服务的 `3000` 端口，并启用 WebSocket Upgrade。

5. 本地调试时可在开发者工具中关闭“校验合法域名、WebView 业务域名、TLS 版本以及 HTTPS 证书”。真机和正式发布必须配置 HTTPS 合法域名及 WebSocket 合法域名。

## 服务端要求

- 服务端必须可被开发者工具或手机访问。
- Office HTTP 接口使用 `/api/office` 和 `/api/office/rooms`。
- WebSocket 地址为 `/api/office/ws`。
- 服务端需要允许小程序请求来源，并确保游客身份接口可用。

## 当前未迁移功能

首版暂不包含 Web Office 中依赖浏览器 DOM 的功能：图片粘贴、富文本单元格编辑、Excel 文件导入、列宽和行高拖拽、桌面通知、聊天消息和复杂隐藏选择。后续可以在原生小程序交互确定后逐项增加。
