import { reactive, ref } from "vue";
import { ElMessage } from "element-plus";
import { deleteRoom as deleteRoomRequest, updateRoomName, updateRoomPassword } from "../api/rooms.js";

// 管理房间属性；连接及编辑状态由工作台通过回调处理。
export function useOfficeRoomManagement({
  rooms, activeRoomId, roomPassword, pendingRoom, roomActionLoading,
  officeIdentityHeaders, saveRooms, forgetRoom, lookupRoomStatus,
  removeExpiredRoom, showOfficeMessage
}) {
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
    if (!currentPassword || !newPassword) return ElMessage.warning("请输入旧密码和新密码");
    if (newPassword.length < 4) return ElMessage.warning("房间密码至少 4 位");

    roomPasswordLoading.value = true;
    try {
      const response = await updateRoomPassword(room.id, { currentPassword, password: newPassword }, officeIdentityHeaders());
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) return ElMessage.error(payload.msg || `修改密码失败（${response.status}）`);
      localStorage.setItem(`office_room_password:${room.id}`, newPassword);
      if (activeRoomId.value === room.id) roomPassword.value = newPassword;
      roomPasswordDialogVisible.value = false;
      showOfficeMessage("", "房间密码已修改");
    } catch {
      ElMessage.error("修改密码失败，请检查网络后重试");
    } finally {
      roomPasswordLoading.value = false;
    }
  }

  async function changeRoomName(room) {
    if (!room?.id || roomActionLoading.value) return;
    const name = window.prompt("修改房间名", room.name)?.trim();
    if (!name || name === room.name) return;
    if (name.length > 80) return ElMessage.warning("房间名称不能超过 80 个字符");

    roomActionLoading.value = true;
    try {
      const response = await updateRoomName(room.id, { name }, officeIdentityHeaders());
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) return ElMessage.error(payload.msg || `修改房间名失败（${response.status}）`);
      const updatedName = payload.room?.name || name;
      rooms.value = rooms.value.map((item) => item.id === room.id ? { ...item, name: updatedName } : item);
      saveRooms();
      if (pendingRoom.value?.id === room.id) pendingRoom.value = { ...pendingRoom.value, name: updatedName };
      showOfficeMessage("", "房间名已修改");
    } catch {
      ElMessage.error("修改房间名失败，请检查网络后重试");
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
      return ElMessage.error("删除房间失败，请检查权限或网络");
    }
    forgetRoom(room);
    showOfficeMessage("", "房间已删除");
  }

  return {
    roomPasswordDialogVisible, roomPasswordLoading, roomPasswordForm,
    changeRoomPassword, submitRoomPasswordChange, changeRoomName, deleteRoom
  };
}
