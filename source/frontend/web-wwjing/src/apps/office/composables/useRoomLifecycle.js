import { ref } from "vue";
import { officeUrl } from "../../../shared/api/services.js";
import { useOfficeSession } from "./useOfficeSession.js";

// 房间生命周期协调层：切换/进入/退出房间、恢复、登录登出。
// 这里只做跨域编排，具体读写落在五个域仓库与各领域模块上。
export function useRoomLifecycle({
  session = useOfficeSession(),
  flushEditingCell,
  flushFixedCellWrites,
  discardFixedCellWrites,
  resetImageState,
  flushFitColumns,
  locateLatestOtherEdit,
  notifications: notificationService,
  sync: syncService,
  socket: socketService,
  catalog: catalogService,
  identity: identityService,
  activity: activityService
} = {}) {
  const { connect, cancelReconnect, scheduleReconnect } = socketService;
  const { applySnapshot, armSnapshotFallbackTimer, clearSnapshotFallbackTimer, loadSnapshotForCurrentRoom } = syncService;
  const { lookupRoomStatus, removeExpiredRoom, saveRooms, rememberRoom } = catalogService;
  const { initializeOfficeIdentity } = identityService;
  const { invalidateRoomActivity } = activityService;
  const { clearRoomNotifications, showOfficeMessage, clearOfficeMessage, resumeNotifications } = notificationService;

  const {
    rooms, activeRoomId, pendingRoomId, roomPassword, roomPasswordInput,
    pendingRoom, roomDialogMode, roomDialogVisible, roomEntrySequence
  } = session.room;
  const {
    officeAccount, officeIdentityReady, officeSessionToken, officeGuestIdentity, officeClientId,
    guestName, displayName, currentDisplayName, officeIdentityHeaders, officeCredentialKey,
    officeSessionKey, syncPendingRename
  } = session.identity;
  const {
    topics, activeTopicId, roomAttributes, columns, visibleRowCount,
    hideMode, hideSelection
  } = session.sheet;
  const {
    editingCell, editingOriginalValue, editingLockSent, cellLocks, lockOwners, unreadCells,
    roomUnreadCounts, lastOtherEdit, latestOtherEditByRoom, pendingNoticeByRoom, noticeTarget,
    user, drafts, pendingLocalValues, pendingUpdates, failedCellSaves, pendingCellSaves,
    cellSaveAttempts, fixedCellSaves, lastCellUpdateRevisions, notifiedEdits
  } = session.collab;
  const {
    socket, connectionText, onlineCount, onlineMembers, cancelledRoomEntries, seq, runtime, perfMark
  } = session.connection;
  const { failures } = session;

  const officeLoginLoading = ref(false);
  const officeLoginDialogVisible = ref(false);

  // ── 通知定位 ──
  function locateOfficeNotice() {
    const target = noticeTarget.value;
    if (!target) return;
    if (target.roomId !== activeRoomId.value) {
      const room = rooms.value.find((item) => item.id === target.roomId);
      if (!room) {
        failures.report({ level: "info", code: "notice.room-missing", message: "该房间不在当前列表中，请先搜索并进入" });
        return;
      }
      const password = localStorage.getItem(`office_room_password:${room.id}`) || "";
      pendingNoticeByRoom[room.id] = target;
      enterRoom(room);
      return;
    }
    lastOtherEdit.value = target;
    latestOtherEditByRoom[activeRoomId.value] = target;
    locateLatestOtherEdit();
    roomUnreadCounts[activeRoomId.value] = 0;
    delete pendingNoticeByRoom[activeRoomId.value];
    clearOfficeMessage();
  }

  // ── 连接与状态重置 ──
  function resetConnection() {
    seq.room += 1;
    seq.snapshot += 1;
    cancelReconnect();
    socket.value?.close();
    socket.value = null;
  }

  function resetRoomState() {
    onlineCount.value = null;
    onlineMembers.value = [];
    Object.keys(drafts).forEach((key) => delete drafts[key]);
    Object.keys(pendingLocalValues).forEach((key) => delete pendingLocalValues[key]);
    Object.keys(pendingUpdates).forEach((key) => delete pendingUpdates[key]);
    Object.keys(unreadCells.value).forEach((key) => delete unreadCells.value[key]);
    lastCellUpdateRevisions.clear();
    failedCellSaves.clear();
    // 旧房间的在途保存立即收口，避免等待超时后才结束。
    for (const attempt of cellSaveAttempts.values()) {
      if (attempt.timer) globalThis.clearTimeout(attempt.timer);
      attempt.timer = null;
      attempt.ws = "failed";
      attempt.http = "failed";
      attempt.outcome = "failed";
      attempt.resolve(false);
    }
    cellSaveAttempts.clear();
    editingCell.value = null;
    editingOriginalValue.value = "";
    editingLockSent.value = false;
    cellLocks.value = {};
    lockOwners.value = {};
    topics.value = [];
    roomAttributes.value = {};
    activeTopicId.value = "";
    columns.value = [];
    visibleRowCount.value = 15;
    hideMode.value = false;
    Object.keys(hideSelection).forEach((key) => delete hideSelection[key]);
    lastOtherEdit.value = null;
  }

  function resumeOffice() {
    if (document.visibilityState !== "visible") return;
    resumeNotifications();
    if (!officeIdentityReady.value || !activeRoomId.value) return;
    loadSnapshotForCurrentRoom();
    if (!socket.value || socket.value.readyState === WebSocket.CLOSED || socket.value.readyState === WebSocket.CLOSING) {
      cancelReconnect();
      connect();
    }
  }

  async function resolveRoomConnectionFailure(roomId, sequence) {
    const room = rooms.value.find((item) => item.id === roomId) || (pendingRoom.value?.id === roomId ? pendingRoom.value : null);
    const status = await lookupRoomStatus(room);
    if (sequence !== seq.room || roomId !== activeRoomId.value || cancelledRoomEntries.has(roomId)) return;
    if (status === "missing") {
      removeExpiredRoom(room);
      failures.report({ level: "warning", code: "room.expired", message: "房间已失效，已从本地列表移除" });
      return;
    }
    if (status === "unknown") {
      connectionText.value = "连接失败";
      failures.report({ level: "error", code: "room.status-unknown", message: "无法确认房间状态，请检查网络后重试" });
      scheduleReconnect();
      return;
    }
    localStorage.removeItem(`office_room_password:${roomId}`);
    const previous = runtime.previousRoomRef;
    runtime.previousRoomRef = null;
    if (previous?.id && previous.id !== roomId) {
      failures.report({ level: "error", code: "room.password-wrong-back", message: "房间密码错误，已返回原房间" });
      activateRoom(previous.id, previous.password);
      return;
    }
    pendingRoomId.value = roomId;
    pendingRoom.value = room;
    roomPasswordInput.value = "";
    roomDialogMode.value = "enter";
    roomDialogVisible.value = true;
    failures.report({ level: "error", code: "room.password-wrong", message: "房间密码错误，无法进入" });
  }

  // ── 房间切换 ──
  function forgetRoom(room, { discardChanges = false } = {}) {
    rooms.value = rooms.value.filter((item) => item.id !== room.id);
    saveRooms();
    localStorage.removeItem(`office_room_password:${room.id}`);
    if (activeRoomId.value !== room.id) return;
    if (!discardChanges) {
      flushEditingCell();
      flushFixedCellWrites();
    } else {
      discardFixedCellWrites();
    }
    seq.room += 1;
    seq.snapshot += 1;
    cancelReconnect();
    clearSnapshotFallbackTimer();
    socket.value?.close();
    socket.value = null;
    localStorage.removeItem("office_active_room");
    activeRoomId.value = "";
    roomPassword.value = "";
    resetImageState();
    resetRoomState();
  }

  function activateRoom(roomId, password, snapshot = null) {
    flushEditingCell();
    flushFixedCellWrites();
    seq.room += 1;
    invalidateRoomActivity();
    cancelledRoomEntries.delete(roomId);
    runtime.renameInFlight = false;
    cancelReconnect();
    clearSnapshotFallbackTimer();
    flushFitColumns();
    seq.revision = null;
    seq.appliedTopicsRevision = null;
    notifiedEdits.clear();
    runtime.roomSnapshotReady = false;
    connectionText.value = "连接中";
    activeRoomId.value = roomId;
    pendingRoomId.value = "";
    pendingRoom.value = null;
    roomPassword.value = password;
    clearRoomNotifications();
    localStorage.setItem("office_active_room", roomId);
    localStorage.setItem(`office_room_password:${roomId}`, password);
    seq.snapshot += 1;
    resetImageState();
    resetRoomState();
    socket.value?.close();
    socket.value = null;
    perfMark("enter");
    if (snapshot) {
      applySnapshot(snapshot);
    } else {
      // WS 快照优先；2 秒内未收到再用 HTTP 快照兜底。
      armSnapshotFallbackTimer(roomId);
    }
    connect();
  }

  function startRoomSwitch(roomId, password) {
    runtime.previousRoomRef = activeRoomId.value && activeRoomId.value !== roomId
      ? { id: activeRoomId.value, password: roomPassword.value }
      : null;
    rememberRoom(pendingRoom.value?.id === roomId ? pendingRoom.value : rooms.value.find((room) => room.id === roomId));
    roomDialogVisible.value = false;
    activateRoom(roomId, password);
  }

  async function enterRoom(room) {
    if (!room?.id) return;
    if (room.id === activeRoomId.value && !pendingRoomId.value) return;
    cancelledRoomEntries.delete(room.id);
    roomEntrySequence.value += 1;
    // 立即标记为选中/进入中，不等待网络；可随时改点其他房间。
    pendingRoomId.value = room.id;
    pendingRoom.value = room;
    const password = localStorage.getItem(`office_room_password:${room.id}`) || "";
    if (password || !room.protected) {
      startRoomSwitch(room.id, password);
      return;
    }
    roomPasswordInput.value = "";
    roomDialogMode.value = "enter";
    roomDialogVisible.value = true;
  }

  // ── 游客昵称与账号登录 ──
  function renameGuest() {
    if (officeAccount.value) return;
    const next = window.prompt("修改昵称", currentDisplayName.value)?.trim();
    if (!next || next.slice(0, 40) === currentDisplayName.value) return;
    const oldName = currentDisplayName.value;
    displayName.value = next.slice(0, 40);
    localStorage.setItem("office_display_name", displayName.value);
    const pending = JSON.parse(localStorage.getItem("office_pending_renames") || "[]");
    pending.push({ oldName, name: displayName.value });
    localStorage.setItem("office_pending_renames", JSON.stringify(pending));
    syncPendingRename();
    user.value = { ...user.value, name: displayName.value };
  }

  function beginOfficeLogin() {
    officeLoginDialogVisible.value = true;
  }

  function handleOfficeLoggedIn({ user: account, accessToken, sessionToken }) {
    officeAccount.value = {
      id: `user:${account.id}`,
      username: account.username,
      type: "user"
    };
    officeSessionToken.value = sessionToken;
    officeGuestIdentity.value = null;
    officeClientId.value = `user:${account.id}`;
    localStorage.setItem("wwjing_token", accessToken);
    localStorage.setItem("wwjing_user", JSON.stringify(account));
    localStorage.setItem(officeSessionKey, JSON.stringify({ token: sessionToken }));
    localStorage.setItem("office_room_list_owner_v1", `user:${account.id}`);
    localStorage.removeItem(officeCredentialKey);
    seq.room += 1;
    seq.snapshot += 1;
    socket.value?.close();
    socket.value = null;
    initializeOfficeIdentity();
  }

  async function logoutOfficeAccount() {
    if (!officeSessionToken.value || officeLoginLoading.value) return;
    officeLoginLoading.value = true;
    try {
      await flushEditingCell();
      const fixedSaves = flushFixedCellWrites();
      await Promise.all([...pendingCellSaves.values()]);
      if ((await Promise.all([...fixedCellSaves, ...fixedSaves])).some((saved) => !saved)) {
        failures.report({ level: "error", code: "auth.logout-header-save", message: "表头保存失败，请重试后退出" });
        return;
      }
      if (failedCellSaves.size) {
        failures.report({ level: "error", code: "auth.logout-cell-save", message: "请先重试保存失败的单元格" });
        return;
      }
      runtime.identityTransition = true;
      const response = await fetch(officeUrl("/api/office/logout"), { method: "POST", headers: officeIdentityHeaders() });
      const identity = await response.json().catch(() => ({}));
      if (!response.ok || !identity.id || !identity.credential) {
        failures.report({ level: "error", code: "auth.logout-failed", message: identity.msg || "退出失败" });
        return;
      }
      localStorage.setItem(officeCredentialKey, JSON.stringify(identity));
      localStorage.removeItem(officeSessionKey);
      officeSessionToken.value = "";
      officeAccount.value = null;
      officeGuestIdentity.value = identity;
      officeClientId.value = identity.id;
      guestName.value = `游客${identity.id.slice(0, 8)}`;
      localStorage.setItem("office_guest_name", guestName.value);
      localStorage.removeItem("office_pending_renames");
      localStorage.removeItem("office_display_name");
      localStorage.setItem("office_room_list_owner_v1", identity.id);
      displayName.value = "";
      if (activeRoomId.value) activateRoom(activeRoomId.value, roomPassword.value);
      showOfficeMessage("", "已退出登录，已创建新游客身份");
    } catch {
      failures.report({ level: "error", code: "auth.logout-error", message: "退出失败，请检查网络后重试" });
    } finally {
      runtime.identityTransition = false;
      officeLoginLoading.value = false;
    }
  }

  return {
    officeLoginLoading, officeLoginDialogVisible,
    locateOfficeNotice, resetConnection, resumeOffice,
    resolveRoomConnectionFailure, forgetRoom, activateRoom, startRoomSwitch, enterRoom,
    renameGuest, beginOfficeLogin, handleOfficeLoggedIn, logoutOfficeAccount
  };
}
