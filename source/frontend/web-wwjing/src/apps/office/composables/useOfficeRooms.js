import { ElMessage } from "element-plus";
import { ref } from "vue";
import { createRoom as createRoomRequest } from "../api/rooms.js";

// 房间状态只创建一次，供房间操作和工作台共享。
export function createOfficeRoomState() {
  const activeRoomId = ref(localStorage.getItem("office_active_room") || "");
  return {
    rooms: ref([]),
    activeRoomId,
    pendingRoomId: ref(""),
    roomListCollapsed: ref(true),
    roomPassword: ref(localStorage.getItem(`office_room_password:${activeRoomId.value}`) || ""),
    roomPasswordInput: ref(""),
    roomDialogVisible: ref(false),
    roomDialogMode: ref("enter"),
    roomName: ref(""),
    pendingRoom: ref(null),
    roomActionLoading: ref(false),
    roomEntrySequence: ref(0)
  };
}

// 房间弹窗负责收集输入；这里负责搜索、创建和进入的状态转换。
export function useOfficeRooms({
  officeIdentityReady, pendingRoom, pendingRoomId, activeRoomId,
  roomDialogMode, roomDialogVisible, roomName, roomPasswordInput,
  roomActionLoading, roomEntrySequence, fetchRoomByName,
  officeIdentityHeaders, startRoomSwitch
}) {
  function beginCreateRoom() {
    if (!officeIdentityReady.value) return;
    pendingRoom.value = null;
    pendingRoomId.value = "";
    roomDialogMode.value = "create";
    roomName.value = "";
    roomPasswordInput.value = "";
    roomDialogVisible.value = true;
  }

  function openRoomSearch() {
    if (!officeIdentityReady.value) return;
    roomEntrySequence.value += 1;
    pendingRoomId.value = "";
    pendingRoom.value = null;
    roomName.value = "";
    roomPasswordInput.value = "";
    roomDialogMode.value = "search";
    roomDialogVisible.value = true;
  }

  async function searchRoom() {
    const name = roomName.value.trim();
    if (!name || name.length > 80) return ElMessage.warning("请输入完整房间名称");
    if (roomActionLoading.value) return;
    const sequence = ++roomEntrySequence.value;
    roomActionLoading.value = true;
    try {
      const { response, result } = await fetchRoomByName(name);
      if (sequence !== roomEntrySequence.value) return;
      if (!response.ok) return ElMessage.warning(result?.msg || `搜索房间失败（${response.status}），请检查服务端连接`);
      if (!result?.room?.id || result.room.name !== name) return ElMessage.error("服务端返回的房间信息无效，请检查服务端连接");
      pendingRoom.value = result.room;
      pendingRoomId.value = result.room.id;
      roomPasswordInput.value = "";
      roomDialogMode.value = "enter";
    } catch (error) {
      if (sequence === roomEntrySequence.value) ElMessage.error(error.message === "房间查询超时" ? "搜索房间超时，请检查网络或服务端后重试" : "无法连接服务端，请稍后重试");
    } finally { roomActionLoading.value = false; }
  }

  async function createRoom() {
    if (roomActionLoading.value) return;
    if (!roomName.value.trim() || roomPasswordInput.value.length < 4) return ElMessage.warning("请输入房间名称和至少 4 位密码");
    const password = roomPasswordInput.value;
    roomActionLoading.value = true;
    try {
      const response = await createRoomRequest({ name: roomName.value.trim(), password }, officeIdentityHeaders());
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        return ElMessage.error(payload.msg || "创建房间失败");
      }
      const { room } = await response.json();
      roomEntrySequence.value += 1;
      pendingRoomId.value = room.id;
      pendingRoom.value = room;
      startRoomSwitch(room.id, password);
    } catch {
      ElMessage.error("创建房间失败，请检查网络后重试");
    } finally { roomActionLoading.value = false; }
  }

  function confirmEnterRoom() {
    const roomId = pendingRoomId.value;
    if (!roomId) return;
    roomDialogVisible.value = false;
    startRoomSwitch(roomId, roomPasswordInput.value);
  }

  function handleRoomDialogClosed() {
    if (pendingRoomId.value && pendingRoomId.value !== activeRoomId.value) {
      pendingRoomId.value = "";
      pendingRoom.value = null;
    }
  }

  return { beginCreateRoom, openRoomSearch, searchRoom, createRoom, confirmEnterRoom, handleRoomDialogClosed };
}
