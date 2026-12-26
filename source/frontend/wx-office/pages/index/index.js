const { ensureGuest, request, createGuestName } = require("../../utils/api");

Page({
  data: { roomName: "", password: "", createName: "", createPassword: "", displayName: "", accountName: "", rooms: [], loading: false, creating: false, resultMessage: "", resultError: false, dialogVisible: false, dialogMode: "search", dialogRoomName: "", dialogPassword: "", dialogLoading: false, dialogMessage: "", roomListCollapsed: false, accountDialogVisible: false, loginUsername: "", loginPassword: "", accountLoading: false, accountMessage: "" },
  onLoad(options) {
    this.loadLocalRooms();
    this.setData({ displayName: wx.getStorageSync("office_display_name") || "" });
    ensureGuest().then((identity) => {
      this.setData({ accountName: identity.account?.username || "", displayName: wx.getStorageSync("office_display_name") || createGuestName(identity) });
      if (!options?.dialog) this.enterLastRoom();
    }).catch((error) => this.showResult(error.message, true));
    if (options?.dialog === "enter" && options.roomName) setTimeout(() => this.openSearchDialog(), 100);
    if (options?.dialog === "account") setTimeout(() => this.openAccountDialog(), 100);
  },
  onShow() { this.loadLocalRooms(); },
  loadLocalRooms() { this.setData({ rooms: wx.getStorageSync("office_joined_rooms") || [] }); },
  enterLastRoom() {
    const activeRoomId = wx.getStorageSync("office_active_room");
    if (!activeRoomId) return;
    const room = this.data.rooms.find((item) => item.id === activeRoomId);
    if (!room) {
      wx.removeStorageSync("office_active_room");
      return;
    }
    // 已保存房间和密码足够恢复上次工作区，不再要求用户重新选择房间。
    setTimeout(() => this.openRoom(room, room.password || wx.getStorageSync(`office_room_password:${room.id}`) || ""), 0);
  },
  saveRoom(room, password) {
    const rooms = (wx.getStorageSync("office_joined_rooms") || []).filter((item) => item.id !== room.id);
    rooms.unshift({ id: room.id, name: room.name, protected: room.protected, password });
    wx.setStorageSync("office_joined_rooms", rooms.slice(0, 30));
    this.setData({ rooms: rooms.slice(0, 30) });
  },
  onRoomNameInput(event) { this.setData({ roomName: event.detail.value }); },
  onPasswordInput(event) { this.setData({ password: event.detail.value }); },
  onCreateNameInput(event) { this.setData({ createName: event.detail.value }); },
  onCreatePasswordInput(event) { this.setData({ createPassword: event.detail.value }); },
  onDisplayNameInput(event) {
    const displayName = event.detail.value.slice(0, 40);
    this.setData({ displayName });
    wx.setStorageSync("office_display_name", displayName);
  },
  toggleRoomList() { this.setData({ roomListCollapsed: !this.data.roomListCollapsed }); },
  openSearchDialog() { this.setData({ dialogVisible: true, dialogMode: "search", dialogRoomName: "", dialogPassword: "", dialogMessage: "" }); },
  openCreateDialog() { this.setData({ dialogVisible: true, dialogMode: "create", dialogRoomName: "", dialogPassword: "", dialogMessage: "" }); },
  openEnterDialog(room) { this.setData({ dialogVisible: true, dialogMode: "enter", dialogRoomName: room.name, dialogPassword: room.password || "", dialogRoom: room, dialogMessage: "" }); },
  closeDialog() { if (!this.data.dialogLoading) this.setData({ dialogVisible: false }); },
  stopPropagation() {},
  onDialogRoomName(event) { this.setData({ dialogRoomName: event.detail.value }); },
  onDialogPassword(event) { this.setData({ dialogPassword: event.detail.value }); },
  async submitDialog() {
    const name = this.data.dialogRoomName.trim();
    if (!name) return this.setData({ dialogMessage: "请输入房间名称" });
    this.setData({ dialogLoading: true, dialogMessage: "" });
    try {
      await ensureGuest();
      if (this.data.dialogMode === "create") {
        if (this.data.dialogPassword.length < 4) throw new Error("房间密码至少 4 位");
        const result = await request("/api/office/rooms", { method: "POST", data: { name, password: this.data.dialogPassword } });
        this.saveRoom(result.room, this.data.dialogPassword); this.openRoom(result.room, this.data.dialogPassword); return;
      }
      const result = await request(`/api/office/rooms?name=${encodeURIComponent(name)}`);
      if (this.data.dialogMode === "search") { this.openEnterDialog(result.room); return; }
      this.saveRoom(result.room, this.data.dialogPassword); this.openRoom(result.room, this.data.dialogPassword);
    } catch (error) { this.setData({ dialogMessage: error.message }); }
    finally { this.setData({ dialogLoading: false }); }
  },
  openRoom(room, password) { wx.setStorageSync("office_active_room", room.id); wx.navigateTo({ url: `/pages/office/office?roomId=${encodeURIComponent(room.id)}&roomName=${encodeURIComponent(room.name)}&password=${encodeURIComponent(password || "")}` }); this.setData({ dialogVisible: false }); },
  regenerateGuestName() {
    const displayName = createGuestName(wx.getStorageSync("office_guest_identity_v1"));
    this.setData({ displayName });
    wx.setStorageSync("office_display_name", displayName);
  },
  openAccountDialog() { this.setData({ accountDialogVisible: true, accountMessage: "" }); },
  closeAccountDialog() { if (!this.data.accountLoading) this.setData({ accountDialogVisible: false }); },
  onLoginUsername(event) { this.setData({ loginUsername: event.detail.value }); },
  onLoginPassword(event) { this.setData({ loginPassword: event.detail.value }); },
  async loginAccount() {
    if (!this.data.loginUsername || !this.data.loginPassword) return this.setData({ accountMessage: "请输入用户名和密码" });
    this.setData({ accountLoading: true, accountMessage: "" });
    try {
      // 先通过统一账号接口认证，再使用统一账号令牌创建 Office 会话。
      wx.removeStorageSync("office_session_v1");
      try { await ensureGuest(); }
      catch {
        wx.removeStorageSync("office_guest_identity_v1");
        await ensureGuest();
      }
      const account = await request("/api/auth/login", { method: "POST", data: { username: this.data.loginUsername, password: this.data.loginPassword } });
      const result = await request("/api/office/session", { method: "POST", header: { Authorization: account.token } });
      wx.setStorageSync("wwjing_token", account.token);
      wx.setStorageSync("wwjing_user", account.user);
      wx.setStorageSync("office_session_v1", { token: result.token });
      this.setData({ accountName: account.user.username, accountDialogVisible: false });
    }
    catch (error) { this.setData({ accountMessage: error.message }); }
    finally { this.setData({ accountLoading: false }); }
  },
  async logoutAccount() {
    try { await request("/api/office/logout", { method: "POST" }); } catch { /* 服务端失败时仍保留当前会话，避免误清身份 */ return this.setData({ accountMessage: "退出失败，请重试" }); }
    wx.removeStorageSync("office_session_v1"); wx.removeStorageSync("office_guest_identity_v1");
    this.setData({ accountName: "", accountDialogVisible: false });
  },
  showResult(resultMessage, resultError = false) { this.setData({ resultMessage, resultError }); },
  async searchRoom() {
    if (!this.data.roomName.trim()) return this.showResult("请输入完整房间名称", true);
    this.setData({ loading: true });
    try {
      await ensureGuest();
      const result = await request(`/api/office/rooms?name=${encodeURIComponent(this.data.roomName.trim())}`);
      this.showResult(`${result.room.name} · 在线${result.room.online || 0}人${result.room.protected ? " · 有密码" : ""}`);
    } catch (error) { this.showResult(error.message, true); }
    finally { this.setData({ loading: false }); }
  },
  async enterRoom() {
    if (!this.data.roomName.trim() || !this.data.password) return this.showResult("请输入房间名称和密码", true);
    this.setData({ loading: true });
    try {
      await ensureGuest();
      const result = await request(`/api/office/rooms?name=${encodeURIComponent(this.data.roomName.trim())}`);
      this.saveRoom(result.room, this.data.password);
      wx.setStorageSync(`office_room_password:${result.room.id}`, this.data.password);
      wx.setStorageSync("office_active_room", result.room.id);
      wx.navigateTo({ url: `/pages/office/office?roomId=${encodeURIComponent(result.room.id)}&roomName=${encodeURIComponent(result.room.name)}&password=${encodeURIComponent(this.data.password)}` });
    } catch (error) { this.showResult(error.message, true); this.setData({ loading: false }); }
  },
  async createRoom() {
    if (!this.data.createName.trim() || this.data.createPassword.length < 4) return this.showResult("请输入房间名称和至少 4 位密码", true);
    this.setData({ creating: true });
    try {
      await ensureGuest();
      const result = await request("/api/office/rooms", { method: "POST", data: { name: this.data.createName.trim(), password: this.data.createPassword } });
      this.saveRoom(result.room, this.data.createPassword);
      wx.setStorageSync(`office_room_password:${result.room.id}`, this.data.createPassword);
      wx.setStorageSync("office_active_room", result.room.id);
      wx.navigateTo({ url: `/pages/office/office?roomId=${encodeURIComponent(result.room.id)}&roomName=${encodeURIComponent(result.room.name)}&password=${encodeURIComponent(this.data.createPassword)}` });
    } catch (error) { this.showResult(error.message, true); }
    finally { this.setData({ creating: false }); }
  },
  enterSavedRoom(event) {
    const room = this.data.rooms[Number(event.currentTarget.dataset.index)];
    if (!room) return;
    this.openEnterDialog(room);
  },
  removeSavedRoom(event) {
    const rooms = this.data.rooms.filter((_, index) => index !== Number(event.currentTarget.dataset.index));
    wx.setStorageSync("office_joined_rooms", rooms);
    this.setData({ rooms });
  }
});
