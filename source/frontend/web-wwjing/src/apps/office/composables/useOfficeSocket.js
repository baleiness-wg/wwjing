import { officeWebSocketUrl } from "../../../shared/api/services.js";
import { useOfficeSession } from "./useOfficeSession.js";

// 只管理连接生命周期；消息交由调用方按业务类型处理。
export function useOfficeSocket({
  session = useOfficeSession(),
  resolveRoomConnectionFailure, clearSnapshotFallbackTimer, loadSnapshotForCurrentRoom, onMessage
} = {}) {
  const { activeRoomId, roomPassword, rooms, pendingRoom } = session.room;
  const { currentDisplayName, officeIdentityReady, officeIdentityError, officeGuestIdentity, officeSessionToken } = session.identity;
  const { socket, connectionText, onlineCount, onlineMembers, cancelledRoomEntries, officeDevice, seq, runtime } = session.connection;
  let reconnectTimer;
  let reconnectDelay = 1000;

  function cancelReconnect() {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
  }

  function scheduleReconnect() {
    cancelReconnect();
    reconnectTimer = window.setTimeout(connect, reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, 10000);
  }

  function connect() {
    const guest = officeGuestIdentity.value;
    const sessionToken = officeSessionToken.value;
    if (!activeRoomId.value || (!guest && !sessionToken)) return;
    if (socket.value?.readyState === WebSocket.OPEN || socket.value?.readyState === WebSocket.CONNECTING) return;
    const connectionRoomId = activeRoomId.value;
    const connectionSequence = seq.room;
    const isCurrent = () => connectionSequence === seq.room && connectionRoomId === activeRoomId.value;
    const protocols = sessionToken ? ["office", `office-session.${sessionToken}`] : ["office", `office-id.${guest.id}`, `office-secret.${guest.credential}`];
    socket.value = new WebSocket(officeWebSocketUrl(`/api/office/ws?displayName=${encodeURIComponent(currentDisplayName.value)}&browser=${encodeURIComponent(officeDevice.browser)}&deviceType=${encodeURIComponent(officeDevice.deviceType)}&roomId=${encodeURIComponent(activeRoomId.value)}&password=${encodeURIComponent(roomPassword.value)}`), protocols);
    socket.value.onopen = () => { if (isCurrent()) { reconnectDelay = 1000; connectionText.value = "已连接"; } };
    socket.value.onerror = () => { if (isCurrent()) connectionText.value = "重连中"; };
    socket.value.onclose = (event) => {
      if (!isCurrent()) return;
      onlineCount.value = null;
      onlineMembers.value = [];
      runtime.renameInFlight = false;
      if (event.code === 4001) {
        if (runtime.identityTransition) return;
        officeIdentityReady.value = false;
        officeIdentityError.value = "游客凭证无效，请恢复原有凭证";
        return;
      }
      if (event.code === 4003) {
        connectionText.value = "连接失败";
        if (cancelledRoomEntries.has(connectionRoomId)) return;
        if (!rooms.value.some((room) => room.id === connectionRoomId) && pendingRoom.value?.id !== connectionRoomId) {
          window.setTimeout(() => { if (isCurrent()) resolveRoomConnectionFailure(connectionRoomId, connectionSequence); }, 0);
        } else {
          resolveRoomConnectionFailure(connectionRoomId, connectionSequence);
        }
        return;
      }
      connectionText.value = "重连中";
      clearSnapshotFallbackTimer();
      loadSnapshotForCurrentRoom();
      scheduleReconnect();
    };
    socket.value.onmessage = ({ data }) => {
      if (isCurrent()) onMessage(JSON.parse(data));
    };
  }

  return { connect, cancelReconnect, scheduleReconnect };
}
