function getAppConfig() {
  const app = getApp();
  return app.globalData || {};
}

function apiUrl(path) {
  return `${getAppConfig().apiBaseUrl || ""}${path}`;
}

function getIdentity() {
  return wx.getStorageSync("office_guest_identity_v1") || null;
}

function createGuestName(identity) {
  const source = String(identity?.id || Math.floor(Math.random() * 900000 + 100000));
  return `游客${source.replace(/[^0-9]/g, "").slice(-6).padStart(6, "0")}`;
}

function identityHeaders() {
  const session = wx.getStorageSync("office_session_v1");
  if (session?.token) return { "X-Office-Session": session.token };
  const identity = getIdentity();
  if (!identity) return {};
  return {
    "X-Office-Guest-Id": identity.id,
    "X-Office-Guest-Credential": identity.credential
  };
}

function request(path, options = {}) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: apiUrl(path),
      method: options.method || "GET",
      data: options.data,
      header: { ...identityHeaders(), ...(options.header || {}) },
      timeout: 10000,
      success: (response) => {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          resolve(response.data);
          return;
        }
        const error = new Error(response.data?.message || `请求失败（${response.statusCode}）`);
        error.statusCode = response.statusCode;
        reject(error);
      },
      fail: reject
    });
  });
}

async function ensureGuest() {
  const session = wx.getStorageSync("office_session_v1");
  if (session?.token) {
    const account = await request("/api/office/guest");
    return { account, token: session.token };
  }
  const saved = getIdentity();
  if (saved?.id && saved?.credential) {
    await request("/api/office/guest");
    if (!wx.getStorageSync("office_display_name")) wx.setStorageSync("office_display_name", createGuestName(saved));
    return saved;
  }
  const identity = await request("/api/office/guest", { method: "POST" });
  if (!identity?.id || !identity?.credential) throw new Error("服务端游客身份响应无效");
  wx.setStorageSync("office_guest_identity_v1", identity);
  wx.setStorageSync("office_display_name", createGuestName(identity));
  return identity;
}

function roomHeaders(roomId, password, displayName) {
  return {
    ...identityHeaders(),
    "X-Office-Room": roomId,
    "X-Office-Password": encodeURIComponent(password || ""),
    "X-Office-Password-Encoding": "uri",
    "X-Office-Display-Name": encodeURIComponent(displayName || "用户")
  };
}

function roomRequest(path, roomId, password, displayName, options = {}) {
  return request(path, {
    ...options,
    header: { ...roomHeaders(roomId, password, displayName), ...(options.header || {}) }
  });
}

function connectRoomSocket(roomId, password, displayName, handlers) {
  const config = getAppConfig();
  const identity = getIdentity();
  const session = wx.getStorageSync("office_session_v1");
  const base = config.wsBaseUrl || config.apiBaseUrl || "";
  const wsBase = base.replace(/^http:/, "ws:").replace(/^https:/, "wss:");
  const query = `roomId=${encodeURIComponent(roomId)}&password=${encodeURIComponent(password || "")}&displayName=${encodeURIComponent(displayName || "用户")}&clientId=${encodeURIComponent(identity?.id || "account")}`;
  const protocols = session?.token
    ? ["office", `office-session.${session.token}`]
    : ["office", `office-id.${identity.id}`, `office-secret.${identity.credential}`];
  const socket = wx.connectSocket({
    url: `${wsBase}/api/office/ws?${query}`,
    protocols,
    fail: (error) => handlers.onError?.(error)
  });
  console.log("Office WebSocket connecting", `${wsBase}/api/office/ws`, roomId);
  socket.onOpen(() => handlers.onOpen?.());
  socket.onMessage((event) => {
    try { handlers.onMessage?.(JSON.parse(event.data)); } catch { handlers.onError?.(new Error("收到无法识别的实时消息")); }
  });
  socket.onClose((event) => handlers.onClose?.(event));
  socket.onError((error) => handlers.onError?.(error));
  return socket;
}

module.exports = { request, ensureGuest, roomHeaders, roomRequest, connectRoomSocket, getIdentity, createGuestName };
