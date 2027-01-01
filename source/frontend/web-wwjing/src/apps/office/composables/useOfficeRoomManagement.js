import { reactive, ref } from "vue";
import { deleteRoom as deleteRoomRequest, updateRoomName, updateRoomPassword } from "../api/rooms.js";
import { useOfficeSession } from "./useOfficeSession.js";

// 管理房间属性；连接及编辑状态由工作台通过回调处理。
export function useOfficeRoomManagement({
  session = useOfficeSession(),
  saveRooms, forgetRoom, lookupRoomStatus, removeExpiredRoom, showOfficeMessage
} = {}) {
  const { rooms, activeRoomId, roomPassword, pendingRoom, roomActionLoading } = session.room;
  const { officeIdentityHeaders } = session.identity;
  const { failures } = session;
  const roomPasswordDialogVisible = ref(false);
  const roomPasswordLoading = ref(false);
  const roomPasswordTarget = ref(null);
  const roomPasswordForm = reactive({ currentPassword: "", newPassword: "" });

  function changeRoomPassword(room) {
    if (!room?.id || roomPasswordLoading.value) return;
    roomPasswordTarget.value = room;
    Object.assign(roomPasswordForm, { currentPassword: "", newPassword: "" });
    roomPasswordDialogVisible.value = true;
  }

  async function submitRoomPasswordChange() {
    const room = roomPasswordTarget.value;
    const currentPassword = roomPasswordForm.currentPassword;
    const newPassword = roomPasswordForm.newPassword;
    if (!room?.id || roomPasswordLoading.value) return;
    if (!currentPassword || !newPassword) {
      failures.report({ level: "warning", code: "room.password-input", message: "请输入旧密码和新密码" });
      return;
    }
    if (newPassword.length < 4) {
      failures.report({ level: "warning", code: "room.password-short", message: "房间密码至少 4 位" });
      return;
    }

    roomPasswordLoading.value = true;
    try {
      const response = await updateRoomPassword(room.id, { currentPassword, password: newPassword }, officeIdentityHeaders());
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        failures.report({ level: "error", code: "room.password-failed", message: payload.msg || `修改密码失败（${response.status}）` });
        return;
      }
      localStorage.setItem(`office_room_password:${room.id}`, newPassword);
      if (activeRoomId.value === room.id) roomPassword.value = newPassword;
      roomPasswordDialogVisible.value = false;
      showOfficeMessage("", "房间密码已修改");
    } catch {
      failures.report({ level: "error", code: "room.password-error", message: "修改密码失败，请检查网络后重试" });
    } finally {
      roomPasswordLoading.value = false;
    }
  }

  async function changeRoomName(room) {
    if (!room?.id || roomActionLoading.value) return;
    const name = window.prompt("修改房间名", room.name)?.trim();
    if (!name || name === room.name) return;
    if (name.length > 80) {
      failures.report({ level: "warning", code: "room.name-too-long", message: "房间名称不能超过 80 个字符" });
      return;
    }

    roomActionLoading.value = true;
    try {
      const response = await updateRoomName(room.id, { name }, officeIdentityHeaders());
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        failures.report({ level: "error", code: "room.rename-failed", message: payload.msg || `修改房间名失败（${response.status}）` });
        return;
      }
      const updatedName = payload.room?.name || name;
      rooms.value = rooms.value.map((item) => item.id === room.id ? { ...item, name: updatedName } : item);
      saveRooms();
      if (pendingRoom.value?.id === room.id) pendingRoom.value = { ...pendingRoom.value, name: updatedName };
      showOfficeMessage("", "房间名已修改");
    } catch {
      failures.report({ level: "error", code: "room.rename-error", message: "修改房间名失败，请检查网络后重试" });
    } finally {
      roomActionLoading.value = false;
    }
  }

  async function deleteRoom(room) {
    if (!window.confirm(`确定删除房间“${room.name}”吗？`)) return;
    const response = await deleteRoomRequest(room.id, officeIdentityHeaders()).catch(() => null);
    if (!response?.ok) {
      if (await lookupRoomStatus(room) === "missing") {
        removeExpiredRoom(room);
        return showOfficeMessage("", "房间已失效，已从本地列表移除");
      }
      failures.report({ level: "error", code: "room.delete-failed", message: "删除房间失败，请检查权限或网络" });
      return;
    }
    forgetRoom(room);
    showOfficeMessage("", "房间已删除");
  }

  return {
    roomPasswordDialogVisible, roomPasswordLoading, roomPasswordForm,
    changeRoomPassword, submitRoomPasswordChange, changeRoomName, deleteRoom
  };
}
