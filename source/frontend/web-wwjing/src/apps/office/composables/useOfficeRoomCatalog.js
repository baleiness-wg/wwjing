import { listRooms, searchRoom } from "../api/rooms.js";
import { useOfficeSession } from "./useOfficeSession.js";

// 维护本机房间列表，与服务端房间状态核对。
export function useOfficeRoomCatalog({ session = useOfficeSession(), activateRoom, forgetRoom } = {}) {
  const {
    rooms, activeRoomId, roomPassword, pendingRoomId, pendingRoom,
    roomDialogMode, roomDialogVisible, roomPasswordInput, roomEntrySequence
  } = session.room;
  const { officeAccount, officeIdentityReady, officeIdentityHeaders } = session.identity;
  const { connectionText } = session.connection;

  async function fetchRoomByName(name) {
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([
        (async () => {
          const response = await searchRoom(name, officeIdentityHeaders(), controller.signal);
          const result = await response.json().catch(() => null);
          return { response, result };
        })(),
        new Promise((_, reject) => {
          timer = window.setTimeout(() => {
            controller.abort();
            reject(new Error("房间查询超时"));
          }, 10000);
        })
      ]);
    } finally { window.clearTimeout(timer); }
  }

  async function lookupRoomStatus(room) {
    if (!room?.id || !room?.name || room.unresolved) return "unknown";
    try {
      const { response, result } = await fetchRoomByName(room.name);
      if (response.status === 404 && result?.msg === "未找到该房间") return "missing";
      if (!response.ok) return "unknown";
      if (!result?.room?.id || result.room.name !== room.name) return "unknown";
      return result.room.id === room.id ? "exists" : "missing";
    } catch { return "unknown"; }
  }

  function removeExpiredRoom(room) {
    if (!room?.id) return;
    if (pendingRoomId.value === room.id) {
      roomEntrySequence.value += 1;
      roomDialogVisible.value = false;
      pendingRoomId.value = "";
      pendingRoom.value = null;
      roomPasswordInput.value = "";
    }
    forgetRoom(room, { discardChanges: true });
  }

  async function reconcileSavedRooms() {
    const savedRooms = [...rooms.value];
    await Promise.all(savedRooms.map(async (room) => {
      const status = await lookupRoomStatus(room);
      if (status !== "missing" || !rooms.value.some((item) => item.id === room.id && item.name === room.name)) return;
      removeExpiredRoom(room);
    }));
  }

  function saveRooms() {
    localStorage.setItem("office_joined_rooms", JSON.stringify(rooms.value.map(({ id, name, protected: protectedRoom, unresolved }) => ({ id, name, protected: protectedRoom, ...(unresolved ? { unresolved: true } : {}) }))));
  }

  function rememberRoom(room) {
    if (!room?.id || !room?.name) return;
    rooms.value = [
      { id: room.id, name: room.name, protected: Boolean(room.protected) },
      ...rooms.value.filter((item) => item.id !== room.id && item.name !== room.name)
    ];
    saveRooms();
  }

  async function syncAccountRooms() {
    if (!officeAccount.value || !officeIdentityReady.value) return;
    try {
      const response = await listRooms(officeIdentityHeaders());
      if (!response.ok) return;
      const result = await response.json().catch(() => null);
      if (!Array.isArray(result?.rooms)) return;
      const merged = [...rooms.value];
      for (const room of result.rooms) {
        if (typeof room?.id !== "string" || typeof room?.name !== "string") continue;
        if (merged.some((item) => item.id === room.id || item.name === room.name)) continue;
        merged.push({ id: room.id, name: room.name, protected: Boolean(room.protected) });
      }
      if (merged.length !== rooms.value.length) { rooms.value = merged; saveRooms(); }
    } catch { /* 网络异常时仅保留本地房间 */ }
  }

  async function loadRooms() {
    try {
      const saved = JSON.parse(localStorage.getItem("office_joined_rooms") || "[]");
      rooms.value = Array.isArray(saved) ? saved.filter((room) => typeof room?.id === "string" && typeof room?.name === "string") : [];
    } catch { rooms.value = []; }
    const savedRoomId = localStorage.getItem("office_active_room");
    const savedRoom = rooms.value.find((room) => room.id === savedRoomId);
    const savedPassword = savedRoomId ? localStorage.getItem(`office_room_password:${savedRoomId}`) || "" : "";
    if (savedRoomId && savedRoom) {
      if (savedPassword) {
        activeRoomId.value = savedRoomId;
        roomPassword.value = savedPassword;
        activateRoom(savedRoomId, savedPassword);
      } else {
        pendingRoomId.value = savedRoomId;
        pendingRoom.value = savedRoom;
        roomDialogMode.value = "enter";
        roomDialogVisible.value = true;
      }
    } else {
      localStorage.removeItem("office_active_room");
      activeRoomId.value = "";
      roomPassword.value = "";
      connectionText.value = "空闲";
    }
    if (rooms.value.length) reconcileSavedRooms();
    syncAccountRooms();
  }

  return { fetchRoomByName, lookupRoomStatus, removeExpiredRoom, saveRooms, rememberRoom, loadRooms };
}
