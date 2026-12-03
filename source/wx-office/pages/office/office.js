const { ensureGuest, request, roomRequest, connectRoomSocket, getIdentity } = require("../../utils/api");

const DEFAULT_WIDTHS = [180, 240, 240, 240, 180, 180, 180, 180];

Page({
  data: {
    roomId: "", roomName: "未命名房间", password: "", displayName: "用户", loading: true,
    connected: false, connectionText: "连接中", onlineCount: null, notice: "", sheetTitle: "Book1", activeTopicId: "", topics: [], scrollIntoView: "", dialogVisible: false, dialogMode: "search", dialogRoomId: "", dialogRoomName: "", dialogPassword: "", dialogLoading: false, dialogMessage: "",
    headers: [], rows: [], columnWidths: DEFAULT_WIDTHS, sheetWidth: 0, scaledSheetWidth: 0, scaledSheetHeight: 0, statusText: "等待工作表", hasMoreRows: true, roomRailCollapsed: false, zoomScale: 1, zoomPercent: 100
  },
  socket: null,
  socketTimer: null,
  topics: [],
  activeTopic: null,
  rowLimit: 15,
  pendingLocks: {},
  unreadCells: {},
  noticeTimer: null,
  onLoad(options) {
    const app = getApp();
    const displayName = wx.getStorageSync("office_display_name") || app.globalData.displayName || `游客${getIdentity()?.id?.slice(0, 8) || ""}`;
    this.setData({
      roomId: options.roomId || wx.getStorageSync("office_active_room"),
      roomName: decodeURIComponent(options.roomName || "未命名房间"),
      password: decodeURIComponent(options.password || wx.getStorageSync(`office_room_password:${options.roomId}`) || ""),
      displayName
    });
    this.start();
  },
  onUnload() { this.closeSocket(); },
  onPullDownRefresh() { this.reloadSnapshot().finally(() => wx.stopPullDownRefresh()); },
  async start() {
    try {
      const identity = await ensureGuest();
      const displayName = identity.account?.username || wx.getStorageSync("office_display_name") || `游客${String(identity.id).replace(/[^0-9]/g, "").slice(-6).padStart(6, "0")}`;
      wx.setStorageSync("office_display_name", displayName);
      this.setData({ displayName });
      await this.reloadSnapshot();
      this.connect();
    } catch (error) {
      this.showNotice(error.message, true);
      this.setData({ loading: false, connectionText: "连接失败" });
    }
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
    this.topics = Array.isArray(snapshot.topics) ? snapshot.topics : [];
    this.activeTopic = this.topics.find((topic) => topic.id === this.data.activeTopicId) || this.topics[this.topics.length - 1] || null;
    const persistedLatestEdit = snapshot.attributes?.office?.latestEdit;
    if (persistedLatestEdit?.topicId && Number.isInteger(persistedLatestEdit.row) && Number.isInteger(persistedLatestEdit.column)) this.lastOtherEdit = persistedLatestEdit;
    this.dataLocks = { ...(snapshot.locks || {}) };
    const widths = Array.isArray(snapshot.columnWidths) && snapshot.columnWidths.length ? snapshot.columnWidths : DEFAULT_WIDTHS;
    this.setData({ topics: this.topics, activeTopicId: this.activeTopic?.id || "", onlineCount: Number.isFinite(snapshot.online) ? snapshot.online : null, columnWidths: widths.map((item) => Math.max(120, Number(item) || 180)) });
    this.renderSheet();
  },
  renderSheet() {
    const topic = this.activeTopic;
    if (!topic) return this.setData({ headers: [], rows: [], statusText: "没有工作表" });
    const cells = Array.isArray(topic.cells) ? topic.cells : [];
    const headers = Array.isArray(cells[1]) ? cells[1] : [];
    const columnCount = Math.max(1, headers.length, ...cells.map((row) => Array.isArray(row) ? row.length : 0));
    const widths = this.data.columnWidths.slice(0, columnCount);
    while (widths.length < columnCount) widths.push(180);
    const rows = [];
    for (let row = 2; row < Math.max(this.rowLimit + 2, cells.length); row += 1) {
      const source = Array.isArray(cells[row]) ? cells[row] : [];
      const cellItems = [];
      for (let column = 0; column < columnCount; column += 1) {
        const key = `${topic.id}:${row}:${column}`;
        const author = topic.cellAuthors?.[`${row}:${column}`] || "";
        const unread = Boolean(this.unreadCells[`${topic.id}:${row}:${column}`]);
        const lockOwner = this.dataLocks?.[key] || "";
        cellItems.push({ row, column, value: source[column] || "", author, ownAuthor: author === this.data.displayName, unread, locked: Boolean(lockOwner), lockedByOther: Boolean(lockOwner && lockOwner !== this.data.displayName), width: widths[column] });
      }
      rows.push({ rowIndex: row, displayRow: row - 1, cells: cellItems });
    }
    const sheetWidth = widths.reduce((total, width) => total + width, 80);
    const sheetHeight = Math.max(160, rows.length * 56 + 150);
    this.setData({ sheetTitle: cells[0]?.[0] || topic.name || "Book1", headers: Array.from({ length: columnCount }, (_, index) => headers[index] || `列${String.fromCharCode(65 + index)}`), rows, sheetWidth, scaledSheetWidth: Math.ceil(sheetWidth * this.data.zoomScale), scaledSheetHeight: Math.ceil(sheetHeight * this.data.zoomScale), statusText: `${Math.max(0, cells.length - 2)} 行 · ${columnCount} 列 · ${this.data.connected ? "实时协作" : "离线缓存"}` });
  },
  connect() {
    this.closeSocket();
    this.setData({ connectionText: "连接中" });
    this.socket = connectRoomSocket(this.data.roomId, this.data.password, this.data.displayName, {
      onOpen: () => {
        clearTimeout(this.socketTimer);
        this.setData({ connected: true, connectionText: "已连接" }, () => this.renderSheet());
      },
      onMessage: (message) => this.handleSocketMessage(message),
      onClose: (event) => {
        clearTimeout(this.socketTimer);
        const code = event?.code ? `（${event.code}）` : "";
        const reason = event?.reason ? ` ${event.reason}` : "";
        console.error("Office WebSocket 已关闭", event);
        this.setData({ connected: false, connectionText: `连接断开${code}${reason}` }, () => this.renderSheet());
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
    if (this.socket) { this.socket.close(); this.socket = null; }
  },
  send(message) {
    if (this.socket && this.data.connected) this.socket.send({ data: JSON.stringify(message) });
  },
  handleSocketMessage(message) {
    if (message.type === "snapshot") { this.applySnapshot(message); return; }
    if (message.type === "presence") { this.setData({ onlineCount: message.count }); return; }
    if (message.type === "cell:editing") { this.setData({}); this.applyLock(message.key, message.user); return; }
    if (message.type === "cell:editing-end") { this.applyLock(message.key, ""); return; }
    if (message.type === "cell:lock-rejected") { this.showNotice(`单元格正在被 ${message.user || "其他用户"} 编辑`, true); return; }
    if (message.type === "cell:updated") { this.applyCellUpdate(message); return; }
    if (message.type === "cell:update:ack" && message.latestEdit?.topicId) { this.lastOtherEdit = message.latestEdit; return; }
    if (message.type === "cell:update:rejected") { this.showNotice(`保存失败，单元格正在被 ${message.user || "其他用户"} 编辑`, true); this.reloadSnapshot().catch(() => {}); return; }
    if (message.type === "office:save-error") { this.showNotice(message.message || "保存失败", true); }
    if (message.type === "sheet:initialized") { this.activeTopic = message.topic; this.topics = this.topics.map((topic) => topic.id === message.topic.id ? message.topic : topic); this.renderSheet(); this.showNotice("当前页面已初始化"); }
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
    if (message.value) { topic.cellAuthors[key] = message.user; topic.cellEditedAt[key] = message.editedAt; } else delete topic.cellAuthors[key];
    this.renderSheet();
    if (message.latestEdit?.topicId || message.clientId !== getIdentity()?.id) { this.lastOtherEdit = message.latestEdit || { topicId: message.topicId, row: message.row, column: message.column, user: message.user }; }
    if (message.clientId !== getIdentity()?.id) { this.unreadCells[`${message.topicId}:${message.row}:${message.column}`] = true; this.showNotice(`${message.user || "成员"} 更新了 ${this.columnLabel(message.column)}${message.row - 1}`); }
  },
  lockCell(event) {
    const row = Number(event.currentTarget.dataset.row);
    const column = Number(event.currentTarget.dataset.column);
    const key = `${this.activeTopic?.id}:${row}:${column}`;
    delete this.unreadCells[key];
    if (this.dataLocks?.[key] && this.dataLocks[key] !== this.data.displayName) return;
    this.pendingLocks[key] = true;
    this.applyLock(key, this.data.displayName);
    this.send({ type: "cell:lock", topicId: this.activeTopic.id, row, column });
  },
  async saveCell(event) {
    const row = Number(event.currentTarget.dataset.row);
    const column = Number(event.currentTarget.dataset.column);
    const value = String(event.detail.value || "");
    const topicId = this.activeTopic?.id;
    if (!topicId) return;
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
    this.applyLock(`${topicId}:${row}:${column}`, "");
  },
  loadMoreRows() { if (this.data.hasMoreRows) { this.rowLimit += 15; this.renderSheet(); } },
  switchTopic(event) {
    const topic = this.topics.find((item) => item.id === event.currentTarget.dataset.topicId);
    if (!topic) return;
    this.activeTopic = topic;
    this.rowLimit = 15;
    this.setData({ activeTopicId: topic.id, scrollIntoView: "" });
    this.renderSheet();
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
      wx.navigateTo({ url: `/pages/office/office?roomId=${encodeURIComponent(result.room.id)}&roomName=${encodeURIComponent(result.room.name)}&password=${encodeURIComponent(password)}` });
      this.setData({ dialogVisible: false });
    } catch (error) { this.setData({ dialogMessage: error.message }); }
    finally { this.setData({ dialogLoading: false }); }
  },
  initializeSheet() {
    if (!this.activeTopic) return;
    wx.showModal({ title: "初始化当前页面", content: "将清除当前页面内容并恢复标准表格，是否继续？", success: (result) => { if (!result.confirm) return; this.send({ type: "sheet:initialize", topicId: this.activeTopic.id, requestId: `wx-init-${Date.now()}` }); this.showNotice("已发送初始化请求"); } });
  },
  locateLatestEdit() {
    if (!this.lastOtherEdit) return this.showNotice("暂无其他人的最新编辑");
    const target = this.lastOtherEdit;
    const topic = this.topics.find((item) => item.id === target.topicId);
    if (!topic) return this.showNotice("最新编辑所在工作表已不存在", true);
    const switchRequired = topic.id !== this.activeTopic?.id;
    this.activeTopic = topic;
    this.rowLimit = Math.max(this.rowLimit, target.row - 1);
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
    this.setData({ notice: error ? `提示：${notice}` : notice });
    this.noticeTimer = setTimeout(() => this.setData({ notice: "" }), 3000);
  },
  leaveRoom() { this.closeSocket(); wx.navigateBack(); }
});
