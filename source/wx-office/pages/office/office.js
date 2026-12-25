const { ensureGuest, request, roomRequest, connectRoomSocket, getIdentity } = require("../../utils/api");

const DEFAULT_WIDTHS = [180, 240, 240, 240, 180, 180, 180, 180];

Page({
  data: {
    roomId: "", roomName: "未命名房间", password: "", displayName: "用户", accountName: "", loading: false, emptyState: true,
    connected: false, connectionText: "连接中", onlineCount: null, notice: "", noticeError: false, sheetTitle: "Book1", activeTopicId: "", topics: [], savedRooms: [], roomUnreadCounts: {}, members: [], membersVisible: false, actionMenuVisible: false, hideMode: false, messages: [], chatDraft: "", chatSending: false, chatCollapsed: false, chatHeight: 920, clientId: "", lastMessageId: "", scrollIntoView: "", dialogVisible: false, dialogMode: "search", dialogRoomId: "", dialogRoomName: "", dialogPassword: "", dialogLoading: false, dialogMessage: "",
    headers: [], rows: [], columnWidths: DEFAULT_WIDTHS, titleWidth: 0, sheetWidth: 0, scaledSheetWidth: 0, scaledSheetHeight: 0, statusText: "等待工作表", hasMoreRows: true, roomRailCollapsed: true, zoomScale: 1, zoomPercent: 100
  },
  socket: null,
  socketTimer: null,
  reconnectTimer: null,
  snapshotFallbackTimer: null,
  reconnectDelay: 1000,
  closingSocket: false,
  pendingSocketMessages: [],
  topics: [],
  activeTopic: null,
  rowLimit: 15,
  pendingLocks: {},
  unreadCells: {},
  editingOriginalValues: {},
  cellDrafts: {},
  notificationPromptShown: false,
  noticeTimer: null,
  imageUrls: {},
  imageLoading: {},
  imageUploading: false,
  selectedCell: null,
  roomActivityTimer: null,
  roomActivityMarkers: {},
  roomActivityPolling: false,
  onLoad(options) {
    const app = getApp();
    const systemInfo = wx.getSystemInfoSync();
    const defaultChatHeight = Math.round((Number(systemInfo.windowHeight) || 0) * 750 / (Number(systemInfo.windowWidth) || 375) * 0.6);
    const displayName = wx.getStorageSync("office_display_name") || app.globalData.displayName || `游客${getIdentity()?.id?.slice(0, 8) || ""}`;
    const savedRooms = wx.getStorageSync("office_joined_rooms") || [];
    const savedRoom = savedRooms.find((room) => room.id === wx.getStorageSync("office_active_room")) || savedRooms[0] || null;
    const roomId = options.roomId || savedRoom?.id || "";
    this.setData({
      roomId,
      clientId: getIdentity()?.id ? `guest:${getIdentity().id}` : "",
      savedRooms,
      roomName: decodeURIComponent(options.roomName || savedRoom?.name || "未命名房间"),
      password: decodeURIComponent(options.password || savedRoom?.password || wx.getStorageSync(`office_room_password:${roomId}`) || ""),
      displayName,
      chatHeight: defaultChatHeight || 920,
      chatStyle: "height: 0; flex: 3 1 0; flex-basis: 0;"
    });
    this.notificationTarget = options?.topicId ? { topicId: options.topicId, row: Number(options.row), column: Number(options.column) } : null;
    if (roomId) this.start();
    else this.prepareEmptyState();
  },
  onShow() {
    if (this.data.roomId && this.data.connected) this.send({ type: "client:visibility", background: false });
    else if (this.data.roomId) this.connect();
    this.startRoomActivityPolling();
  },
  onHide() { this.send({ type: "client:visibility", background: true }); },
  onUnload() { this.closingSocket = true; clearInterval(this.roomActivityTimer); this.roomActivityTimer = null; clearTimeout(this.snapshotFallbackTimer); this.snapshotFallbackTimer = null; this.closeSocket(); },
  onPullDownRefresh() { this.reloadSnapshot().finally(() => wx.stopPullDownRefresh()); },
  async start() {
    try {
      const identity = getIdentity();
      const session = wx.getStorageSync("office_session_v1");
      if (!identity && !session?.token) await ensureGuest();
      const verifiedIdentity = getIdentity();
      const account = session?.token ? await request("/api/office/guest") : null;
      const displayName = account?.username || wx.getStorageSync("office_display_name") || `游客${String(verifiedIdentity?.id || "").replace(/[^0-9]/g, "").slice(-4).padStart(4, "0")}`;
      wx.setStorageSync("office_display_name", displayName);
      const clientId = account?.id
        ? (String(account.id).startsWith("user:") ? String(account.id) : `user:${account.id}`)
        : (verifiedIdentity?.id ? (String(verifiedIdentity.id).startsWith("guest:") ? String(verifiedIdentity.id) : `guest:${verifiedIdentity.id}`) : "");
      this.setData({ displayName, accountName: account?.username || "", clientId });
      await this.reloadSnapshot();
      this.setData({ emptyState: false });
      this.connect();
    } catch (error) {
      this.showNotice(error.message, true);
      this.setData({ loading: false, emptyState: true, connectionText: "连接失败" });
    }
  },
  async prepareEmptyState() {
    try { await ensureGuest(); } catch (error) { this.showNotice(error.message, true); }
    this.setData({ savedRooms: wx.getStorageSync("office_joined_rooms") || [], emptyState: true });
  },
  startRoomActivityPolling() {
    if (this.roomActivityTimer) return;
    this.pollOtherRoomActivity();
    this.roomActivityTimer = setInterval(() => this.pollOtherRoomActivity(), 5000);
  },
  async pollOtherRoomActivity() {
    if (this.roomActivityPolling) return;
    const rooms = this.data.savedRooms || [];
    if (!rooms.length || !this.data.clientId) return;
    this.roomActivityPolling = true;
    try {
      await Promise.all(rooms.filter((room) => room.id !== this.data.roomId && room.password).map(async (room) => {
        const snapshot = await roomRequest("/api/office/snapshot", room.id, room.password, this.data.displayName).catch(() => null);
        const activity = snapshot?.attributes?.office?.latestActivity || snapshot?.attributes?.office?.latestEdit;
        const at = activity?.at || activity?.editedAt;
        if (!activity || !at) return;
        const marker = `${activity.kind || "edit"}:${activity.topicId || ""}:${activity.row ?? ""}:${activity.column ?? ""}:${activity.imageId || ""}:${at}`;
        const previous = this.roomActivityMarkers[room.id];
        this.roomActivityMarkers[room.id] = marker;
        if (!previous || previous === marker) return;
        if (this.isSelfClient(activity.clientId) || (!activity.clientId && this.isSelfAuthor(activity.user))) return;
        const body = activity.kind === "chat"
          ? (activity.imageId ? `${activity.user || "成员"}：发送了一张图片` : `${activity.user || "成员"}：${activity.text || "收到新消息"}`)
          : `${activity.user || "成员"} 更新了 ${this.columnLabel(activity.column) || "单元格"}${Number.isInteger(activity.row) ? activity.row - 1 : ""}`;
        const roomUnreadCounts = { ...(this.data.roomUnreadCounts || {}) };
        roomUnreadCounts[room.id] = (roomUnreadCounts[room.id] || 0) + 1;
        this.setData({ roomUnreadCounts });
        this.showNotice(`${room.name || "其他房间"}：${body}`);
      }));
    } finally { this.roomActivityPolling = false; }
  },
  openSearchDialog() { this.setData({ dialogVisible: true, dialogMode: "search", dialogRoomName: "", dialogPassword: "", dialogMessage: "" }); },
  openCreateDialog() { this.setData({ dialogVisible: true, dialogMode: "create", dialogRoomName: "", dialogPassword: "", dialogMessage: "" }); },
  async submitRoomDialog() {
    const name = this.data.dialogRoomName.trim();
    if (!name) return this.setData({ dialogMessage: "请输入房间名称" });
    if (this.data.dialogMode === "create" && this.data.dialogPassword.length < 4) return this.setData({ dialogMessage: "房间密码至少 4 位" });
    this.setData({ dialogLoading: true, dialogMessage: "" });
    try {
      const result = this.data.dialogMode === "create"
        ? await request("/api/office/rooms", { method: "POST", data: { name, password: this.data.dialogPassword } })
        : await request(`/api/office/rooms?name=${encodeURIComponent(name)}`);
      if (this.data.dialogMode === "search") return this.setData({ dialogMode: "enter", dialogRoomId: result.room.id, dialogRoomName: result.room.name, dialogPassword: "", dialogMessage: "" });
      if (this.data.dialogMode === "enter") {
        this.saveLocalRoom(result.room, this.data.dialogPassword);
        return this.switchRoomInPlace(result.room, this.data.dialogPassword);
      }
      this.saveLocalRoom(result.room, this.data.dialogPassword);
      this.switchRoomInPlace(result.room, this.data.dialogPassword);
    } catch (error) { this.setData({ dialogMessage: error.message }); }
    finally { this.setData({ dialogLoading: false }); }
  },
  saveLocalRoom(room, password) {
    const rooms = (wx.getStorageSync("office_joined_rooms") || []).filter((item) => item.id !== room.id);
    rooms.unshift({ id: room.id, name: room.name, protected: room.protected, password });
    wx.setStorageSync("office_joined_rooms", rooms.slice(0, 30));
    this.setData({ savedRooms: rooms.slice(0, 30) });
  },
  switchRoomInPlace(room, password) {
    this.closeSocket();
    this.chatSending = false;
    const roomUnreadCounts = { ...(this.data.roomUnreadCounts || {}) };
    delete roomUnreadCounts[room.id];
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.reconnectDelay = 1000;
    clearTimeout(this.snapshotFallbackTimer);
    this.snapshotFallbackTimer = null;
    wx.setStorageSync("office_active_room", room.id);
    this.topics = [];
    this.activeTopic = null;
    this.cellDrafts = {};
    this.notificationPromptShown = false;
    this.setData({ roomId: room.id, roomName: room.name, password, roomUnreadCounts, emptyState: false, dialogVisible: false, loading: true, connected: false, connectionText: "进入中", topics: [], rows: [], messages: [] });
    this.connect();
    this.snapshotFallbackTimer = setTimeout(() => {
      this.snapshotFallbackTimer = null;
      if (!this.data.connected && this.data.roomId === room.id) this.reloadSnapshot().catch(() => this.setData({ loading: false, emptyState: false, connectionText: "切换失败" }));
    }, 2000);
  },
  async reloadSnapshot() {
    if (!this.data.roomId) return;
    try {
      const snapshot = await roomRequest("/api/office/snapshot", this.data.roomId, this.data.password, this.data.displayName);
      this.applySnapshot(snapshot);
      this.setData({ loading: false, connectionText: this.data.connected ? "已连接" : "等待实时连接" });
    } catch (error) { this.showNotice(error.message, true); throw error; }
  },
  applySnapshot(snapshot) {
    clearTimeout(this.snapshotFallbackTimer);
    this.snapshotFallbackTimer = null;
    this.setData({ loading: false, emptyState: false });
    this.snapshotAttributes = snapshot.attributes || {};
    this.topics = Array.isArray(snapshot.topics) ? snapshot.topics : [];
    this.activeTopic = this.topics.find((topic) => topic.id === this.data.activeTopicId) || this.topics[this.topics.length - 1] || null;
    const persistedLatestEdit = snapshot.attributes?.office?.latestEdit;
    if (persistedLatestEdit?.topicId && Number.isInteger(persistedLatestEdit.row) && Number.isInteger(persistedLatestEdit.column)) this.lastOtherEdit = persistedLatestEdit;
    this.dataLocks = { ...(snapshot.locks || {}) };
    this.hideSelections = {};
    (snapshot.attributes?.office?.hideSelections?.[this.activeTopic?.id] || []).forEach((cell) => { this.hideSelections[`${cell.row}:${cell.column}`] = true; });
    const widths = Array.isArray(snapshot.columnWidths) && snapshot.columnWidths.length ? snapshot.columnWidths : DEFAULT_WIDTHS;
    this.setData({ topics: this.topics, activeTopicId: this.activeTopic?.id || "", onlineCount: Number.isFinite(snapshot.online) ? snapshot.online : null, members: this.formatMembers(snapshot.members || []), columnWidths: widths.map((item) => Math.max(120, Number(item) || 180)) });
    this.renderSheet();
    this.topics.forEach((topic) => (topic.images || []).forEach((image) => this.loadImageUrl(image.id)));
    this.chatMessages = this.topics.flatMap((topic) => (topic.messages || []).map((message) => ({ ...message, clientId: this.normalizeClientId(message.clientId), imageUrl: message.imageId ? this.imageUrls[message.imageId] || "" : "", topicId: message.topicId || topic.id, timeLabel: this.formatChatTime(message.at) })))
      .sort((left, right) => Number(left.at || 0) - Number(right.at || 0));
    const lastMessageId = this.chatMessages.length ? "chat-bottom-anchor" : "";
    this.setData({ messages: this.chatMessages, chatHeight: Math.min(520, Math.max(180, 150 + this.chatMessages.length * 52)), lastMessageId, chatScrollTop: 999999 }, () => {
      if (!lastMessageId) return;
      // 房间切换会同时重建聊天节点和面板高度，分两次等待布局完成后再触底。
      this.scrollChatToBottom();
      setTimeout(() => this.scrollChatToBottom(), 120);
      setTimeout(() => this.scrollChatToBottom(), 320);
    });
    // 快照成功后触发，覆盖手动进入和默认恢复上次房间两条路径。
    if (!this.notificationPromptShown) {
      this.notificationPromptShown = true;
      setTimeout(() => this.promptRoomNotificationsOnce(), 120);
    }
    if (this.notificationTarget?.topicId) {
      const target = this.notificationTarget;
      this.lastOtherEdit = target;
      this.notificationTarget = null;
      setTimeout(() => this.locateLatestEdit(), 100);
    } else if (this.lastOtherEdit?.topicId) {
      setTimeout(() => this.locateLatestEdit(), 100);
    }
  },
  renderSheet() {
    const topic = this.activeTopic;
    if (!topic) return this.setData({ headers: [], rows: [], statusText: "没有工作表" });
    const cells = Array.isArray(topic.cells) ? topic.cells : [];
    const headers = Array.isArray(cells[1]) ? cells[1] : [];
    const columnCount = Math.max(1, headers.length, ...cells.map((row) => Array.isArray(row) ? row.length : 0));
    const widths = this.data.columnWidths.slice(0, columnCount);
    while (widths.length < columnCount) widths.push(180);
    // 小程序没有 Web 端的 canvas 测量能力，按中英文字符宽度估算并只撑宽列，避免内容被截断。
    const measure = (value) => String(value || "").split("\n").reduce((max, line) => {
      const width = [...line].reduce((total, char) => total + (/[^\x00-\xff]/.test(char) ? 26 : 15), 0);
      return Math.max(max, width);
    }, 0);
    for (let column = 0; column < columnCount; column += 1) {
      let required = Math.max(120, measure(headers[column]) + 28);
      for (let row = 0; row < cells.length; row += 1) {
        const value = Array.isArray(cells[row]) ? cells[row][column] : "";
        const author = this.activeTopic?.cellAuthors?.[`${row}:${column}`] || "";
        const editedAt = this.formatCellTime(this.activeTopic?.cellEditedAt?.[`${row}:${column}`]);
        required = Math.max(required, measure(`${author} ${editedAt}`) + measure(value) + 32);
      }
      widths[column] = Math.max(Number(widths[column]) || 180, Math.min(720, required));
    }
    const rows = [];
    for (let row = 2; row < Math.max(this.rowLimit + 2, cells.length); row += 1) {
      const source = Array.isArray(cells[row]) ? cells[row] : [];
        const cellItems = [];
      for (let column = 0; column < columnCount; column += 1) {
        const key = `${topic.id}:${row}:${column}`;
        const author = topic.cellAuthors?.[`${row}:${column}`] || "";
        const authorClientId = this.normalizeClientId(topic.cellAuthorIds?.[`${row}:${column}`]);
        const editedAt = topic.cellEditedAt?.[`${row}:${column}`] || null;
        const unread = Boolean(this.unreadCells[`${topic.id}:${row}:${column}`]);
        const cellKey = `${row}:${column}`;
        const hidden = Boolean(topic.hiddenCells?.[cellKey]);
        const selected = Boolean(this.data.hideMode && this.hideSelections?.[cellKey]);
        const located = Boolean(this.locatedLatestCell === `${topic.id}:${row}:${column}`);
        const lockOwner = this.dataLocks?.[key] || "";
        const ownAuthor = authorClientId ? authorClientId === this.data.clientId : author === this.data.displayName;
        const draftKey = `${topic.id}:${row}:${column}`;
        const value = Object.prototype.hasOwnProperty.call(this.cellDrafts, draftKey) ? this.cellDrafts[draftKey] : source[column] ?? "";
        const images = (topic.images || []).filter((image) => image.row === row && image.column === column).map((image) => ({ ...image, url: this.imageUrls[image.id] || "" }));
        cellItems.push({ row, column, value, images, author, editedAt: this.formatCellTime(editedAt), ownAuthor, unread, hidden, selected, located, locked: Boolean(lockOwner), lockedByOther: Boolean(lockOwner && lockOwner !== this.data.displayName), width: widths[column] });
      }
      rows.push({ rowIndex: row, displayRow: row - 1, cells: cellItems });
    }
    const sheetWidth = widths.reduce((total, width) => total + width, 80);
    const sheetHeight = Math.max(160, rows.length * 56 + 150);
    this.setData({ sheetTitle: cells[0]?.[0] || topic.name || "Book1", headers: Array.from({ length: columnCount }, (_, index) => headers[index] || `列${String.fromCharCode(65 + index)}`), rows, titleWidth: Math.max(0, sheetWidth - 80), sheetWidth, scaledSheetWidth: Math.ceil(sheetWidth * this.data.zoomScale), scaledSheetHeight: Math.ceil(sheetHeight * this.data.zoomScale), statusText: `${Math.max(0, cells.length - 2)} 行 · ${columnCount} 列 · ${this.data.connected ? "实时协作" : "离线缓存"}` });
  },
  connect() {
    this.closeSocket();
    this.setData({ connectionText: "连接中" });
    this.socket = connectRoomSocket(this.data.roomId, this.data.password, this.data.displayName, {
      onOpen: () => {
        clearTimeout(this.socketTimer);
        clearTimeout(this.snapshotFallbackTimer);
        this.snapshotFallbackTimer = null;
        clearTimeout(this.reconnectTimer);
        this.reconnectDelay = 1000;
        this.closingSocket = false;
        const pending = this.pendingSocketMessages.splice(0);
        pending.forEach((message) => this.socket?.send({ data: JSON.stringify(message) }));
        this.setData({ connected: true, connectionText: "已连接" }, () => this.renderSheet());
      },
      onMessage: (message) => this.handleSocketMessage(message),
      onClose: (event) => {
        clearTimeout(this.socketTimer);
        const code = event?.code ? `（${event.code}）` : "";
        const reason = event?.reason ? ` ${event.reason}` : "";
        console.error("Office WebSocket 已关闭", event);
        this.setData({ connected: false, connectionText: `连接断开${code}${reason}` }, () => this.renderSheet());
        if (!this.closingSocket) this.scheduleReconnect();
      },
      onError: (error) => {
        console.error("Office WebSocket 连接失败", error);
        const message = error?.errMsg || error?.message || "连接异常";
        this.setData({ connected: false, connectionText: `连接失败：${message.slice(0, 38)}` });
      }
    });
    this.socketTimer = setTimeout(() => {
      if (!this.data.connected) {
        console.error("Office WebSocket 连接超时");
        this.setData({ connectionText: "连接超时，请检查 socket 合法域名" });
      }
    }, 10000);
  },
  closeSocket() {
    clearTimeout(this.socketTimer);
    this.socketTimer = null;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.socket) { this.socket.close(); this.socket = null; }
    if (!this.data.roomId) this.pendingSocketMessages = [];
  },
  scheduleReconnect() {
    if (this.reconnectTimer || this.closingSocket || !this.data.roomId) return;
    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, 10000);
    this.reconnectTimer = setTimeout(() => { this.reconnectTimer = null; this.connect(); }, delay);
  },
  switchSavedRoom(event) {
    const room = this.data.savedRooms[Number(event.currentTarget.dataset.index)];
    if (room && room.id !== this.data.roomId) this.switchRoomInPlace(room, room.password || wx.getStorageSync(`office_room_password:${room.id}`) || "");
  },
  confirmNotificationBeforeLeaving(continueLeaving) {
    const templateId = getApp().globalData.wechatTemplateId;
    if (!templateId) return continueLeaving();
    wx.showModal({
      title: "消息提醒",
      content: "消息提醒为一次性，退出房间前请确认开启下次消息提醒",
      confirmText: "开启提醒",
      cancelText: "暂不开启",
      success: (result) => {
        if (!result.confirm) return continueLeaving();
        wx.login({
          success: (login) => wx.requestSubscribeMessage({
            tmplIds: [templateId],
            success: async (subscription) => {
              if (subscription[templateId] !== "accept") {
                this.showNotice("未开启下次消息提醒", true);
                return continueLeaving();
              }
              try {
                await request("/api/office/wechat/bind", { method: "POST", data: { code: login.code } });
                await request("/api/office/wechat/subscribe", { method: "POST", data: { roomId: this.data.roomId, templateId, status: "accept" } });
              } catch (error) {
                this.showNotice(error.message || "消息提醒开启失败", true);
              }
              continueLeaving();
            },
            fail: () => continueLeaving()
          }),
          fail: () => continueLeaving()
        });
      }
    });
  },
  send(message) {
    if (this.socket && this.data.connected) {
      this.socket.send({ data: JSON.stringify(message) });
      return true;
    }
    // 首条聊天可能早于 WebSocket onOpen，排队到连接成功后发送，避免静默丢失。
    if (this.pendingSocketMessages.length < 50) this.pendingSocketMessages.push(message);
    return false;
  },
  handleSocketMessage(message) {
    if (message.type === "snapshot") { this.applySnapshot(message); this.setData({ loading: false, emptyState: false, connectionText: this.data.connected ? "已连接" : "等待实时连接" }); return; }
    if (message.type === "presence") { this.setData({ onlineCount: message.count, members: this.formatMembers(message.members || []) }); return; }
    if (message.type === "room:activity") {
      if (this.isSelfClient(message.clientId) || (!message.clientId && this.isSelfAuthor(message.user))) return;
      const body = message.kind === "chat"
        ? `${message.user || "成员"}：${message.text || "收到新消息"}`
        : `${message.user || "成员"} 更新了 ${this.columnLabel(message.column) || "单元格"}${Number.isInteger(message.row) ? message.row - 1 : ""}`;
      const roomUnreadCounts = { ...(this.data.roomUnreadCounts || {}) };
      roomUnreadCounts[message.roomId] = (roomUnreadCounts[message.roomId] || 0) + 1;
      this.setData({ roomUnreadCounts });
      this.showNotice(`${message.roomName || "其他房间"}：${body}`);
      return;
    }
    if (message.type === "cell:editing") { this.setData({}); this.applyLock(message.key, message.user); return; }
    if (message.type === "cell:editing-end") { this.applyLock(message.key, ""); return; }
    if (message.type === "cell:lock-rejected") { this.showNotice(`单元格正在被 ${message.user || "其他用户"} 编辑`, true); return; }
    if (message.type === "cell:updated") { this.applyCellUpdate(message); return; }
    if (message.type === "cell:update:ack" && message.latestEdit?.topicId) { this.lastOtherEdit = message.latestEdit; return; }
    if (message.type === "cell:update:rejected") { this.showNotice(`保存失败，单元格正在被 ${message.user || "其他用户"} 编辑`, true); this.reloadSnapshot().catch(() => {}); return; }
    if (message.type === "office:save-error") { this.showNotice(message.message || "保存失败", true); }
    if (message.type === "sheet:initialized") { this.activeTopic = message.topic; this.topics = this.topics.map((topic) => topic.id === message.topic.id ? message.topic : topic); this.renderSheet(); this.showNotice("当前页面已初始化"); }
    if (message.type === "topic:created") { if (!this.topics.some((topic) => topic.id === message.topic.id)) this.topics.push(message.topic); this.activeTopic = message.topic; this.setData({ topics: this.topics, activeTopicId: message.topic.id }); this.renderSheet(); return; }
    if (message.type === "topic:renamed") { const topic = this.topics.find((item) => item.id === message.topicId); if (topic) { topic.name = message.name; this.setData({ topics: this.topics }); } return; }
    if (message.type === "topic:deleted") { this.topics = this.topics.filter((topic) => topic.id !== message.topicId); if (this.activeTopic?.id === message.topicId) this.activeTopic = this.topics[0]; this.setData({ topics: this.topics, activeTopicId: this.activeTopic?.id || "" }); this.renderSheet(); return; }
    if (message.type === "topic:delete-rejected") { this.showNotice(message.message || "页面删除失败", true); return; }
    if (message.type === "cells:hidden") { this.applyHiddenMessage(message); return; }
    if (message.type === "cells:selection") { this.applySelectionMessage(message); return; }
    if (message.type === "chat:message") {
      this.chatMessages ||= [];
      const incomingMessage = { ...message.message, clientId: this.normalizeClientId(message.message.clientId), topicId: message.message.topicId || message.topicId, imageUrl: message.message.imageId ? this.imageUrls[message.message.imageId] || "" : "", timeLabel: this.formatChatTime(message.message.at) };
      const optimisticIndex = incomingMessage.clientId === this.data.clientId
        ? this.chatMessages.findIndex((item) => item.optimistic && item.clientId === incomingMessage.clientId && item.topicId === incomingMessage.topicId && item.text === incomingMessage.text)
        : -1;
      const existingIndex = incomingMessage.clientId === this.data.clientId
        ? this.chatMessages.findIndex((item) => item.clientId === incomingMessage.clientId && item.topicId === incomingMessage.topicId && item.text === incomingMessage.text)
        : -1;
      if (optimisticIndex >= 0) this.chatMessages.splice(optimisticIndex, 1, incomingMessage);
      else if (existingIndex < 0 && !this.chatMessages.some((item) => item.at === incomingMessage.at && item.clientId === incomingMessage.clientId && item.text === incomingMessage.text)) this.chatMessages.push(incomingMessage);
      if (incomingMessage.imageId) this.loadImageUrl(incomingMessage.imageId);
      this.setData({ messages: this.chatMessages }, () => this.scrollChatToBottom());
      if (message.message.kind === "edit" && !this.isSelfClient(message.message.clientId)) {
        this.lastOtherEdit = message.message;
        setTimeout(() => this.locateLatestEdit(), 80);
      }
      if (!this.isSelfClient(message.message.clientId)) {
        this.setData({ roomUnread: true });
        this.showNotice(`${message.message.author || "成员"}：${message.message.text}`);
      }
      return;
    }
    if (message.type === "user:renamed") {
      const oldClientId = message.clientId;
      const nextClientId = message.newClientId || oldClientId;
      this.topics.forEach((topic) => {
        Object.keys(topic.cellAuthorIds || {}).forEach((key) => {
          if (topic.cellAuthorIds[key] === oldClientId) {
            topic.cellAuthorIds[key] = nextClientId;
            topic.cellAuthors[key] = message.name;
          }
        });
        (topic.messages || []).forEach((item) => {
          if (item.clientId === oldClientId) { item.clientId = nextClientId; item.author = message.name; }
        });
      });
      this.chatMessages = this.chatMessages || [];
      this.chatMessages.forEach((item) => { if (item.clientId === oldClientId) { item.clientId = nextClientId; item.author = message.name; } });
      this.setData({ topics: this.topics, messages: this.chatMessages });
      this.renderSheet();
      return;
    }
    if (message.type === "image:added") {
      const topic = this.topics.find((item) => item.id === message.topicId);
      if (!topic) return;
      topic.images ||= [];
      if (!topic.images.some((item) => item.id === message.image.id)) topic.images.push(message.image);
      this.renderSheet();
      this.loadImageUrl(message.image.id);
      return;
    }
  },
  loadImageUrl(imageId) {
    if (!imageId || this.imageUrls[imageId] || this.imageLoading[imageId] || !this.data.roomId) return;
    this.imageLoading[imageId] = true;
    wx.request({ url: `${getApp().globalData.apiBaseUrl || ""}/api/office/image/${encodeURIComponent(imageId)}`, method: "GET", header: { ...require("../../utils/api").roomHeaders(this.data.roomId, this.data.password, this.data.displayName) }, responseType: "arraybuffer", success: (response) => {
      if (response.statusCode !== 200) return;
      const url = `data:${response.header?.["Content-Type"] || "image/jpeg"};base64,${wx.arrayBufferToBase64(response.data)}`;
      this.imageUrls[imageId] = url;
      this.chatMessages = (this.chatMessages || []).map((item) => item.imageId === imageId ? { ...item, imageUrl: url } : item);
      this.setData({ messages: this.chatMessages });
      this.renderSheet();
    }, complete: () => { delete this.imageLoading[imageId]; } });
  },
  applyLock(key, owner) {
    this.dataLocks = this.dataLocks || {};
    if (owner) this.dataLocks[key] = owner; else delete this.dataLocks[key];
    this.renderSheet();
  },
  applyCellUpdate(message) {
    const topic = this.topics.find((item) => item.id === message.topicId);
    if (!topic) return;
    topic.cells[message.row] ||= [];
    topic.cells[message.row][message.column] = message.value || "";
    topic.cellAuthors ||= {};
    topic.cellEditedAt ||= {};
    const key = `${message.row}:${message.column}`;
    if (message.value) {
      topic.cellAuthors[key] = message.user;
      (topic.cellAuthorIds ||= {})[key] = this.normalizeClientId(message.clientId);
      topic.cellEditedAt[key] = message.editedAt;
    } else {
      delete topic.cellAuthors[key];
      if (topic.cellAuthorIds) delete topic.cellAuthorIds[key];
    }
    this.renderSheet();
    const messageClientId = this.normalizeClientId(message.clientId);
    if (message.latestEdit?.topicId || !this.isSelfClient(message.clientId)) { this.lastOtherEdit = message.latestEdit || { topicId: message.topicId, row: message.row, column: message.column, user: message.user }; }
    const cellKey = `${message.topicId}:${message.row}:${message.column}`;
    if (!this.isSelfClient(message.clientId) && !this.editingCellKey) { this.unreadCells[cellKey] = true; this.showNotice(`${message.user || "成员"} 更新了 ${this.columnLabel(message.column)}${message.row - 1}`); }
  },
  normalizeClientId(clientId) {
    const value = String(clientId || "");
    if (!value) return value;
    if (value.startsWith("user:user:")) return value.slice(5);
    if (value.startsWith("guest:guest:")) return value.slice(6);
    if (value.startsWith("user:") || value.startsWith("guest:")) return value;
    const identity = getIdentity();
    return identity?.id === value ? `guest:${value}` : value;
  },
  isSelfClient(clientId) {
    const text = String(clientId || "");
    if (!text) return false;
    const identity = getIdentity();
    const guestId = String(identity?.id || "");
    const current = String(this.data.clientId || "");
    const guestForms = new Set([guestId, `guest:${guestId}`, `guest:guest:${guestId}`].filter(Boolean));
    if (guestForms.has(text) || guestForms.has(current) && guestForms.has(text)) return true;
    const normalizeAccount = (value) => {
      const source = String(value || "");
      if (source.startsWith("user:user:")) return source.slice(5);
      return source.startsWith("user:") ? source : `user:${source}`;
    };
    return normalizeAccount(text) === normalizeAccount(current);
  },
  isSelfAuthor(author) {
    const name = String(author || "").trim();
    return Boolean(name && name === String(this.data.displayName || "").trim());
  },
  lockCell(event) {
    const row = Number(event.currentTarget.dataset.row);
    const column = Number(event.currentTarget.dataset.column);
    const key = `${this.activeTopic?.id}:${row}:${column}`;
    if (this.dataLocks?.[key] && this.dataLocks[key] !== this.data.displayName) return;
    this.unreadCells = {};
    this.pendingLocks[key] = true;
    this.editingOriginalValues[key] = String(this.activeTopic?.cells?.[row]?.[column] || "");
    this.editingCellKey = key;
    const draftKey = `${this.activeTopic?.id}:${row}:${column}`;
    if (!Object.prototype.hasOwnProperty.call(this.cellDrafts, draftKey)) this.cellDrafts[draftKey] = String(this.activeTopic?.cells?.[row]?.[column] ?? "");
    this.applyLock(key, this.data.displayName);
    this.send({ type: "cell:lock", topicId: this.activeTopic.id, row, column });
  },
  onCellInput(event) {
    const row = Number(event.currentTarget.dataset.row);
    const column = Number(event.currentTarget.dataset.column);
    if (!this.activeTopic?.id || !Number.isInteger(row) || !Number.isInteger(column)) return;
    this.cellDrafts[`${this.activeTopic.id}:${row}:${column}`] = event.detail.value;
  },
  async saveCell(event) {
    const row = Number(event.currentTarget.dataset.row);
    const column = Number(event.currentTarget.dataset.column);
    const value = String(event.detail.value || "");
    const topicId = this.activeTopic?.id;
    if (!topicId) return;
    const key = `${topicId}:${row}:${column}`;
    const draftKey = `${topicId}:${row}:${column}`;
    if (this.editingOriginalValues[key] !== undefined && this.editingOriginalValues[key] === value) {
      this.send({ type: "cell:unlock", topicId, row, column });
      delete this.editingOriginalValues[key];
      delete this.cellDrafts[draftKey];
      this.editingCellKey = "";
      this.applyLock(key, "");
      return;
    }
    const topic = this.activeTopic;
    topic.cells[row] ||= [];
    topic.cells[row][column] = value;
    topic.cellAuthors ||= {};
    topic.cellEditedAt ||= {};
    const authorKey = `${row}:${column}`;
    if (value.trim()) {
      topic.cellAuthors[authorKey] = this.data.displayName;
      topic.cellEditedAt[authorKey] = Date.now();
    } else {
      delete topic.cellAuthors[authorKey];
      delete topic.cellEditedAt[authorKey];
    }
    this.renderSheet();
    this.send({ type: "cell:update", topicId, row, column, value, requestId: `wx-${Date.now()}` });
    try {
      await roomRequest("/api/office/cell", this.data.roomId, this.data.password, this.data.displayName, { method: "POST", data: { topicId, row, column, value } });
    } catch (error) { this.showNotice(error.message, true); }
    this.send({ type: "cell:unlock", topicId, row, column });
    delete this.editingOriginalValues[key];
    delete this.cellDrafts[draftKey];
    this.editingCellKey = "";
    this.applyLock(`${topicId}:${row}:${column}`, "");
  },
  loadMoreRows() { if (this.data.hasMoreRows) { this.rowLimit += 15; this.renderSheet(); } },
  toggleHideMode() { this.setData({ hideMode: !this.data.hideMode }, () => this.renderSheet()); },
  selectHideCell(event) {
    if (!this.data.hideMode) return;
    const key = `${event.currentTarget.dataset.row}:${event.currentTarget.dataset.column}`;
    this.hideSelections ||= {};
    if (this.hideSelections[key]) delete this.hideSelections[key]; else this.hideSelections[key] = true;
    this.send({ type: "cells:selection", topicId: this.activeTopic.id, cells: Object.keys(this.hideSelections).map((value) => { const [row, column] = value.split(":").map(Number); return { row, column }; }) });
    this.renderSheet();
  },
  toggleSelectedHidden() {
    const cells = Object.keys(this.hideSelections || {}).map((value) => { const [row, column] = value.split(":").map(Number); return { row, column }; });
    if (!cells.length) return this.showNotice("请先进入选择模式并选择单元格", true);
    const hidden = cells.some((cell) => !this.activeTopic.hiddenCells?.[`${cell.row}:${cell.column}`]);
    this.send({ type: "cells:hide", topicId: this.activeTopic.id, cells, hidden });
  },
  applyHiddenMessage(message) { const topic = this.topics.find((item) => item.id === message.topicId); if (!topic) return; topic.hiddenCells ||= {}; (message.cells || []).forEach((cell) => { const key = `${cell.row}:${cell.column}`; if (message.hidden === false) delete topic.hiddenCells[key]; else topic.hiddenCells[key] = true; }); this.renderSheet(); },
  applySelectionMessage(message) { if (message.topicId !== this.activeTopic?.id) return; this.hideSelections = {}; (message.cells || []).forEach((cell) => { this.hideSelections[`${cell.row}:${cell.column}`] = true; }); this.renderSheet(); },
  onChatInput(event) { this.setData({ chatDraft: event.detail.value }); },
  selectCellForImage(event) {
    this.selectedCell = { row: Number(event.currentTarget.dataset.row), column: Number(event.currentTarget.dataset.column) };
    if (this.data.hideMode) this.selectHideCell(event);
  },
  chooseOfficeImage() {
    if (!this.activeTopic) return this.showNotice("工作表尚未加载完成，请稍后重试", true);
    if (!this.selectedCell) {
      const latest = this.lastOtherEdit;
      if (!latest || latest.topicId !== this.activeTopic.id || !Number.isInteger(latest.row) || !Number.isInteger(latest.column)) return this.showNotice("暂无最新编辑位置，请先编辑一个单元格", true);
      this.selectedCell = { row: latest.row + 1, column: latest.column };
    }
    const onSuccess = (result) => {
      const file = result?.tempFiles?.[0] || (result?.tempFilePaths?.[0] ? { tempFilePath: result.tempFilePaths[0] } : null);
      if (!file?.tempFilePath) return this.showNotice("没有选择图片", true);
      this.uploadOfficeImage(file);
    };
    if (typeof wx.chooseMedia === "function") {
      wx.chooseMedia({ count: 1, mediaType: ["image"], sourceType: ["album", "camera"], success: onSuccess, fail: (error) => this.showNotice(error?.errMsg || "选择图片失败", true) });
      return;
    }
    if (typeof wx.chooseImage === "function") {
      wx.chooseImage({ count: 1, sizeType: ["compressed"], sourceType: ["album", "camera"], success: onSuccess, fail: (error) => this.showNotice(error?.errMsg || "选择图片失败", true) });
      return;
    }
    this.showNotice("当前微信基础库不支持选择图片，请升级微信或开发者工具", true);
  },
  async uploadOfficeImage(file) {
    if (!file?.tempFilePath || this.imageUploading) return;
    this.imageUploading = true;
    const { row, column } = this.selectedCell;
    this.setData({ statusText: "正在上传图片…" });
    try {
      const upload = await new Promise((resolve, reject) => wx.uploadFile({ url: `${getApp().globalData.apiBaseUrl || ""}/api/office/image`, filePath: file.tempFilePath, name: "file", formData: { topicId: this.activeTopic.id, row: String(row), column: String(column) }, header: require("../../utils/api").roomHeaders(this.data.roomId, this.data.password, this.data.displayName), success: (response) => { let data = {}; try { data = JSON.parse(response.data || "{}"); } catch { data = {}; } response.statusCode >= 200 && response.statusCode < 300 ? resolve(data) : reject(new Error(data.message || `图片上传失败（HTTP ${response.statusCode}）`)); }, fail: (error) => reject(new Error(error?.errMsg || "图片上传失败，请检查小程序 request/uploadFile 合法域名配置")) }));
      const image = upload.image;
      const topic = this.topics.find((item) => item.id === this.activeTopic.id);
      topic.images ||= [];
      if (!topic.images.some((item) => item.id === image.id)) topic.images.push(image);
      this.loadImageUrl(image.id);
      await roomRequest("/api/office/chat", this.data.roomId, this.data.password, this.data.displayName, { method: "POST", data: { topicId: topic.id, text: "", imageId: image.id } });
      const imageMessage = { kind: "chat", author: this.data.displayName, clientId: this.data.clientId, text: "", imageId: image.id, imageUrl: this.imageUrls[image.id] || "", topicId: topic.id, at: Date.now(), timeLabel: this.formatChatTime(Date.now()) };
      this.chatMessages ||= [];
      this.chatMessages.push(imageMessage);
       this.setData({ messages: this.chatMessages }, () => this.scrollChatToBottom());
      this.lastOtherEdit = { topicId: topic.id, row, column, user: this.data.displayName, clientId: this.data.clientId, editedAt: image.at || Date.now() };
      this.selectedCell = { row: row + 1, column };
      this.setData({ statusText: "图片已发送" });
      this.renderSheet();
      setTimeout(() => this.locateLatestEdit(), 80);
    } catch (error) { this.setData({ statusText: "图片上传失败" }); this.showNotice(error.message || "图片上传失败", true); }
    finally { this.imageUploading = false; }
  },
  previewOfficeImage(event) {
    const imageId = event.currentTarget.dataset.imageId;
    const url = this.imageUrls[imageId];
    if (url) wx.previewImage({ current: url, urls: [url] });
    else this.loadImageUrl(imageId);
  },
  formatChatTime(value) {
    const time = Number(value);
    if (!Number.isFinite(time)) return "";
    const date = new Date(time);
    const pad = (number) => String(number).padStart(2, "0");
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  },
  formatCellTime(value) {
    if (!value) return "";
    const date = new Date(Number(value));
    if (Number.isNaN(date.getTime())) return "";
    const pad = (number) => String(number).padStart(2, "0");
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  },
  toggleChat() {
    const chatCollapsed = !this.data.chatCollapsed;
    this.setData({ chatCollapsed, chatStyle: chatCollapsed ? "height: 54rpx; flex: 0 0 54rpx;" : "height: 0; flex: 3 1 0; flex-basis: 0;" });
  },
  scrollChatToBottom() {
    this.setData({ lastMessageId: "chat-bottom-anchor", chatScrollTop: 999999 });
    setTimeout(() => this.setData({ lastMessageId: "chat-bottom-anchor", chatScrollTop: 999999 }), 80);
  },
  startChatResize(event) {
    if (this.data.chatCollapsed) return;
    this.chatResizeStartY = event.touches[0].clientY;
    this.chatResizeStartHeight = this.data.chatHeight;
  },
  moveChatResize(event) {
    if (!this.chatResizeStartY) return;
    const delta = this.chatResizeStartY - event.touches[0].clientY;
    const chatHeight = Math.max(160, Math.min(700, this.chatResizeStartHeight + delta * 2));
    this.setData({ chatHeight, chatStyle: `height: ${chatHeight}rpx; flex: 0 0 ${chatHeight}rpx;` });
  },
  endChatResize() { this.chatResizeStartY = 0; },
  async sendChat() {
    if (this.chatSending) return;
    const text = this.data.chatDraft.trim();
    if (!text) return this.showNotice("请输入消息", true);
    if (!this.data.roomId || !this.activeTopic) return this.showNotice("房间尚未加载完成，请稍后重试", true);
    const roomId = this.data.roomId;
    const topicId = this.activeTopic.id;
    const optimisticMessage = { kind: "chat", author: this.data.displayName, clientId: this.data.clientId, text, at: Date.now(), topicId, optimistic: true, timeLabel: this.formatChatTime(Date.now()) };
    this.chatMessages ||= [];
    this.chatMessages.push(optimisticMessage);
    this.chatSending = true;
     this.setData({ chatDraft: "", messages: this.chatMessages, chatSending: true, statusText: "正在发送…" }, () => this.scrollChatToBottom());
    try {
      const result = await roomRequest("/api/office/chat", roomId, this.data.password, this.data.displayName, { method: "POST", data: { topicId, text } });
      if (roomId !== this.data.roomId) return;
      const savedMessage = result.message ? { ...result.message, clientId: this.normalizeClientId(result.message.clientId), topicId, timeLabel: this.formatChatTime(result.message.at) } : null;
      const optimisticIndex = this.chatMessages.findIndex((item) => item.optimistic && item.clientId === this.data.clientId && item.topicId === topicId && item.text === text);
      if (optimisticIndex >= 0) {
        if (savedMessage) this.chatMessages.splice(optimisticIndex, 1, savedMessage);
        else this.chatMessages[optimisticIndex].optimistic = false;
      }
       this.setData({ messages: this.chatMessages }, () => this.scrollChatToBottom());
      if (result.filledCell) {
        // HTTP 聊天写入成功后，立即定位到实际填充的单元格。
        this.applyCellUpdate(result.filledCell);
        this.lastOtherEdit = result.filledCell;
        setTimeout(() => this.locateLatestEdit(), 80);
      }
      this.setData({ statusText: "已发送" });
    }
    catch (error) {
      const optimisticIndex = this.chatMessages.findIndex((item) => item.optimistic && item.clientId === this.data.clientId && item.text === text);
      if (optimisticIndex >= 0) this.chatMessages.splice(optimisticIndex, 1);
       this.setData({ messages: this.chatMessages }, () => this.scrollChatToBottom());
      this.showNotice(error.message || "消息发送失败，请检查房间连接", true);
    }
    finally {
      this.chatSending = false;
      if (roomId === this.data.roomId) this.setData({ chatSending: false, statusText: this.data.statusText === "正在发送…" ? "发送失败" : this.data.statusText });
    }
  },
  formatMembers(members) {
    const counts = {};
    members.forEach((member) => { counts[member.name] = (counts[member.name] || 0) + 1; });
    const indices = {};
    return members.map((member) => {
      indices[member.name] = (indices[member.name] || 0) + 1;
      const suffix = counts[member.name] > 1 ? `（${indices[member.name]}）` : "";
      const me = member.clientId && member.clientId === getIdentity()?.id ? "（我）" : "";
      const deviceType = { desktop: "电脑", phone: "手机", tablet: "平板", unknown: "未知设备" }[member.deviceType] || "未知设备";
      return { ...member, label: `${member.name}${suffix}${me}`, deviceLabel: `${member.browser || "未知浏览器"} · ${deviceType}` };
    });
  },
  toggleMembers() { this.setData({ membersVisible: !this.data.membersVisible }); },
  addTopic() {
    const date = new Date();
    const prefix = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const count = this.topics.filter((topic) => topic.name?.startsWith(prefix)).length + 1;
    this.send({ type: "topic:create", name: `${prefix}-${count}` });
  },
  topicMenu(event) {
    const topic = this.topics.find((item) => item.id === event.currentTarget.dataset.topicId);
    if (!topic) return;
    wx.showActionSheet({ itemList: ["重命名页面", "删除页面"], success: (result) => result.tapIndex === 0 ? this.renameTopic(topic) : this.deleteTopic(topic) });
  },
  renameTopic(topic) {
    wx.showModal({ title: "重命名页面", editable: true, content: topic.name, success: (result) => { const name = result.content?.trim(); if (result.confirm && name) this.send({ type: "topic:rename", topicId: topic.id, name }); } });
  },
  deleteTopic(topic) {
    if (this.topics.length <= 1) return this.showNotice("至少需要保留一个页面", true);
    wx.showModal({ title: "删除页面", content: `确定删除“${topic.name}”吗？`, success: (result) => { if (result.confirm) this.send({ type: "topic:delete", topicId: topic.id }); } });
  },
  switchTopic(event) {
    const topic = this.topics.find((item) => item.id === event.currentTarget.dataset.topicId);
    if (!topic) return;
    this.activeTopic = topic;
    this.hideSelections = {};
    (this.snapshotAttributes?.office?.hideSelections?.[topic.id] || []).forEach((cell) => { this.hideSelections[`${cell.row}:${cell.column}`] = true; });
    this.rowLimit = 15;
    this.setData({ activeTopicId: topic.id, scrollIntoView: "" });
    this.renderSheet();
    this.activeTopic = topic;
    // 聊天记录属于房间，不随工作表 Tab 切换。
    this.setData({ activeTopicId: topic.id });
  },
  zoomOut() { this.setZoom(this.data.zoomScale - 0.1); },
  zoomIn() { this.setZoom(this.data.zoomScale + 0.1); },
  setZoom(value) {
    const zoomScale = Number(Math.max(0.7, Math.min(1.8, value)).toFixed(2));
    const zoomPercent = Math.round(zoomScale * 100);
    const baseWidth = this.data.sheetWidth || 1;
    const baseHeight = Math.max(160, (this.data.rows?.length || 0) * 56 + 150);
    this.setData({ zoomScale, zoomPercent, scaledSheetWidth: Math.ceil(baseWidth * zoomScale), scaledSheetHeight: Math.ceil(baseHeight * zoomScale) });
  },
  openSearchDialog() { this.setData({ dialogVisible: true, dialogMode: "search", dialogRoomName: "", dialogPassword: "", dialogMessage: "" }); },
  openCreateDialog() { this.setData({ dialogVisible: true, dialogMode: "create", dialogRoomName: "", dialogPassword: "", dialogMessage: "" }); },
  closeDialog() { if (!this.data.dialogLoading) this.setData({ dialogVisible: false }); },
  stopPropagation() {},
  onDialogRoomName(event) { this.setData({ dialogRoomName: event.detail.value }); },
  onDialogPassword(event) { this.setData({ dialogPassword: event.detail.value }); },
  async submitRoomDialog() {
    if (!this.data.dialogRoomName.trim()) return this.setData({ dialogMessage: "请输入房间名称" });
    if (this.data.dialogMode === "create" && this.data.dialogPassword.length < 4) return this.setData({ dialogMessage: "房间密码至少 4 位" });
    this.setData({ dialogLoading: true, dialogMessage: "" });
    try {
      const result = this.data.dialogMode === "create"
        ? await request("/api/office/rooms", { method: "POST", data: { name: this.data.dialogRoomName.trim(), password: this.data.dialogPassword } })
        : await request(`/api/office/rooms?name=${encodeURIComponent(this.data.dialogRoomName.trim())}`);
      if (this.data.dialogMode === "search") return this.setData({ dialogMode: "enter", dialogRoomId: result.room.id, dialogRoomName: result.room.name, dialogPassword: "", dialogMessage: "" });
      const password = this.data.dialogPassword;
      const rooms = (wx.getStorageSync("office_joined_rooms") || []).filter((item) => item.id !== result.room.id);
      rooms.unshift({ id: result.room.id, name: result.room.name, protected: result.room.protected, password });
      wx.setStorageSync("office_joined_rooms", rooms.slice(0, 30));
      wx.setStorageSync(`office_room_password:${result.room.id}`, password);
      this.closeSocket();
      this.setData({ roomId: result.room.id, roomName: result.room.name, password, loading: true, connected: false, connectionText: "进入中", savedRooms: rooms.slice(0, 30), dialogVisible: false, topics: [], rows: [], messages: [] });
      this.topics = [];
      this.activeTopic = null;
      wx.setStorageSync("office_active_room", result.room.id);
      this.start();
      this.setData({ dialogVisible: false });
    } catch (error) { this.setData({ dialogMessage: error.message }); }
    finally { this.setData({ dialogLoading: false }); }
  },
  initializeSheet() {
    if (!this.activeTopic) return;
    wx.showModal({ title: "初始化当前页面", content: "将清除当前页面内容并恢复标准表格，是否继续？", success: (result) => { if (!result.confirm) return; this.send({ type: "sheet:initialize", topicId: this.activeTopic.id, requestId: `wx-init-${Date.now()}` }); this.showNotice("已发送初始化请求"); } });
  },
  locateLatestEdit() {
    if (!this.lastOtherEdit) return this.showNotice("暂无最新编辑");
    const target = this.lastOtherEdit;
    const topic = this.topics.find((item) => item.id === target.topicId);
    if (!topic) return this.showNotice("最新编辑所在工作表已不存在", true);
    const switchRequired = topic.id !== this.activeTopic?.id;
    this.activeTopic = topic;
    this.rowLimit = Math.max(this.rowLimit, target.row - 1);
    this.locatedLatestCell = `${target.topicId}:${target.row}:${target.column}`;
    this.showNotice(`${target.user || "成员"} 的最新编辑：${this.columnLabel(target.column)}${target.row - 1}`);
    this.setData({ activeTopicId: topic.id, scrollIntoView: "" }, () => {
      this.renderSheet();
      setTimeout(() => this.setData({ scrollIntoView: `cell-${target.row}-${target.column}` }), switchRequired ? 80 : 0);
    });
    setTimeout(() => this.setData({ scrollIntoView: "" }), 500);
  },
  distanceBetween(first, second) {
    const dx = first.x - second.x; const dy = first.y - second.y;
    return Math.sqrt(dx * dx + dy * dy);
  },
  handleSheetTouchStart(event) { if (event.touches.length === 2) { this.touchDistance = this.distanceBetween(event.touches[0], event.touches[1]); this.touchZoomScale = this.data.zoomScale; } },
  handleSheetTouchMove(event) {
    if (event.touches.length !== 2 || !this.touchDistance) return;
    const next = this.distanceBetween(event.touches[0], event.touches[1]);
    const scale = Math.max(.7, Math.min(1.8, this.touchZoomScale * next / this.touchDistance));
    this.touchDistance = next;
    this.setZoom(scale);
  },
  handleSheetTouchEnd() { this.touchDistance = 0; this.touchZoomScale = 0; },
  toggleRoomRail() { this.setData({ roomRailCollapsed: !this.data.roomRailCollapsed }); },
  columnLabel(index) { return String.fromCharCode(65 + index); },
  showNotice(notice, error = false) {
    clearTimeout(this.noticeTimer);
    this.setData({ notice: error ? `提示：${notice}` : notice, noticeError: error });
    this.noticeTimer = setTimeout(() => this.setData({ notice: "" }), 3000);
  },
  toggleActionMenu() { this.setData({ actionMenuVisible: !this.data.actionMenuVisible }); },
  enableNotifications(onSuccess) {
    const templateId = getApp().globalData.wechatTemplateId;
    if (!templateId) return this.showNotice("请先在 app.js 配置订阅消息模板 ID", true);
    wx.login({ success: (login) => {
      wx.requestSubscribeMessage({ tmplIds: [templateId], success: async (result) => {
        console.log("Office subscription result", result);
        const status = result[templateId];
        if (status !== "accept") return this.showNotice(status === "reject" ? "你拒绝了消息通知，请在微信设置中重新开启" : `消息通知未开启：${status || "未知状态"}`, true);
        try {
          await request("/api/office/wechat/bind", { method: "POST", data: { code: login.code } });
          await request("/api/office/wechat/subscribe", { method: "POST", data: { roomId: this.data.roomId, templateId, status: "accept" } });
          if (typeof onSuccess === "function") onSuccess();
          this.showNotice("微信消息通知已开启，请等待其他成员编辑后测试");
        } catch (error) { this.showNotice(error.message || "消息通知开启失败", true); }
      }, fail: (error) => this.showNotice(error.errMsg || "消息通知授权失败", true) });
    }, fail: (error) => this.showNotice(error.errMsg || "微信登录失败", true) });
  },
  promptRoomNotificationsOnce() {
    const templateId = getApp().globalData.wechatTemplateId;
    // 一次性订阅额度会被消耗，不能用本地“已提示”标记永久跳过授权入口。
    if (!templateId) return;
    wx.showModal({
      title: "开启消息提醒",
      content: "消息提醒为一次性，开启后退出小程序也可以接收本房间下一次编辑提醒。",
      confirmText: "开启提醒",
      cancelText: "暂不开启",
      success: (result) => {
        if (result.confirm) this.enableNotifications();
      }
    });
  },
  openAccount() {
    const hasSession = Boolean(wx.getStorageSync("office_session_v1")?.token);
    wx.showActionSheet({ itemList: [hasSession ? "退出登录" : "登录 Office"], success: async (result) => {
      if (hasSession) {
        try {
          const guest = await request("/api/office/logout", { method: "POST" });
          wx.removeStorageSync("office_session_v1");
          if (guest?.id && guest?.credential) wx.setStorageSync("office_guest_identity_v1", guest);
          const guestName = guest?.id ? `游客${String(guest.id).replace(/[^0-9]/g, "").slice(-4).padStart(4, "0")}` : `游客${Math.floor(Math.random() * 9000 + 1000)}`;
          wx.setStorageSync("office_display_name", guestName);
          this.closeSocket();
          this.setData({ displayName: guestName, accountName: "", clientId: guest?.id ? `guest:${guest.id}` : "", connected: false, connectionText: "重新连接中" });
          await ensureGuest();
          this.connect();
          this.showNotice("已退出登录，当前使用游客身份");
        }
        catch (error) { this.showNotice(error.message || "退出失败", true); }
        return;
      }
      const username = await this.promptAccountField("登录 Office", "用户名");
      if (!username) return;
      const password = await this.promptAccountField("登录 Office", "密码", true);
      if (!password) return;
      try {
        const previousClientId = this.data.clientId;
        const account = await request("/api/auth/login", { method: "POST", data: { username, password } });
        const result = await request("/api/office/session", { method: "POST", header: { Authorization: account.token } });
        wx.setStorageSync("wwjing_token", account.token);
        wx.setStorageSync("wwjing_user", account.user);
        wx.setStorageSync("office_session_v1", { token: result.token });
        const clientId = `user:${result.user.id}`;
        this.setData({ displayName: result.user.username, accountName: result.user.username, clientId });
        this.topics.forEach((topic) => {
          Object.keys(topic.cellAuthorIds || {}).forEach((key) => {
            if (topic.cellAuthorIds[key] === previousClientId || topic.cellAuthorIds[key] === `guest:${previousClientId}`) {
              topic.cellAuthorIds[key] = clientId;
              topic.cellAuthors[key] = result.user.username;
            }
          });
          (topic.messages || []).forEach((item) => {
            if (item.clientId === previousClientId || item.clientId === `guest:${previousClientId}`) { item.clientId = clientId; item.author = result.user.username; }
          });
        });
        this.chatMessages?.forEach((item) => {
          if (item.clientId === previousClientId || item.clientId === `guest:${previousClientId}`) { item.clientId = clientId; item.author = result.user.username; }
        });
        this.renderSheet();
        this.showNotice("登录成功");
      } catch (error) { this.showNotice(error.message || "登录失败", true); }
    } });
  },
  promptAccountField(title, placeholder, password = false) {
    return new Promise((resolve) => wx.showModal({ title, editable: true, password, placeholderText: placeholder, success: (result) => resolve(result.confirm ? result.content.trim() : "") }));
  },
  leaveRoom() { this.closeSocket(); wx.exitMiniProgram?.(); }
});
