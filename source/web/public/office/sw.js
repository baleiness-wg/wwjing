// Office 仅处理自身作用域内的页面导航，业务请求和静态资源始终走网络。
const offlinePage = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>wwjing Office - 无法连接</title></head><body><main><h1>wwjing Office 暂时无法连接</h1><p>请检查网络或服务端连接，然后重试。</p><button onclick="location.reload()">重新连接</button></main></body></html>`;
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  event.respondWith(fetch(event.request).catch(() => new Response(offlinePage, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } })));
});
