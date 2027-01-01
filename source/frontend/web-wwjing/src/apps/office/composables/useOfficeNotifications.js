import { computed, ref } from "vue";
import { ElMessage } from "element-plus";
import { useOfficeSession } from "./useOfficeSession.js";

// 通知层：唯一允许调用 UI 提示库的业务模块。
// 持有失败通道订阅，把业务层上报的失败翻译成用户可见的提示。
export function useOfficeNotifications({ session = useOfficeSession(), locateOfficeNotice } = {}) {
  const { activeRoomId } = session.room;
  const { noticeTarget, roomUnreadCounts, pendingNoticeByRoom } = session.collab;
  const { isOwnEdit } = session.identity;
  const defaultDocumentTitle = document.title || "Whaleland";
  const officeMessage = ref("");
  const notificationPermission = ref("Notification" in window ? Notification.permission : "unsupported");
  const notificationButtonText = computed(() => notificationPermission.value === "granted" ? "测试通知" : notificationPermission.value === "denied" ? "通知已禁用" : notificationPermission.value === "unsupported" ? "通知不可用" : "开启通知");
  let titleFlashTimer;
  let titleFlashIndex = 0;
  let hasUnreadOfficeNotice = false;
  let officeMessageTimer;
  let desktopOfficeMessage;
  let desktopOfficeMessageTimer;
  let lastNotificationError = false;

  const unsubscribeFailures = session.failures.subscribe((failure) => {
    if (failure.level === "info") ElMessage.info(failure.message);
    else if (failure.level === "warning") ElMessage.warning(failure.message);
    else ElMessage.error(failure.message);
  });

  function officeIsBackground() {
    return document.visibilityState !== "visible" || !document.hasFocus();
  }

  function showDesktopOfficeNotification(body, target = null) {
    if (!("Notification" in window) || Notification.permission !== "granted") return false;
    try {
      desktopOfficeMessage = new Notification("Office 协作", { body, tag: "office-update" });
      desktopOfficeMessage.onclick = () => {
        window.focus();
        if (target) {
          noticeTarget.value = target;
          locateOfficeNotice();
        }
      };
      desktopOfficeMessage.onerror = () => { lastNotificationError = true; ElMessage.error("系统通知发送失败，请检查浏览器和系统通知设置"); };
      const currentNotice = desktopOfficeMessage;
      desktopOfficeMessageTimer = window.setTimeout(() => {
        currentNotice.close();
        if (desktopOfficeMessage === currentNotice) desktopOfficeMessage = null;
      }, 5000);
      lastNotificationError = false;
      return true;
    } catch {
      lastNotificationError = true;
      return false;
    }
  }

  function showOfficeMessage(author, body) {
    window.clearTimeout(officeMessageTimer);
    officeMessage.value = author ? `${author}：${body}` : body;
    officeMessageTimer = window.setTimeout(() => { officeMessage.value = ""; }, 3000);
  }

  function clearOfficeMessage() {
    window.clearTimeout(officeMessageTimer);
    officeMessage.value = "";
  }

  function flashDocumentTitle(author, body) {
    if (!officeIsBackground()) return;
    hasUnreadOfficeNotice = true;
    window.clearInterval(titleFlashTimer);
    titleFlashIndex = 0;
    const alertTitle = `● ${author}：${body}`;
    titleFlashTimer = window.setInterval(() => {
      document.title = titleFlashIndex++ % 2 === 0 ? alertTitle : defaultDocumentTitle;
    }, 700);
  }

  function clearOfficeTitleNotice() {
    if (officeIsBackground() || !hasUnreadOfficeNotice) return;
    hasUnreadOfficeNotice = false;
    window.clearInterval(titleFlashTimer);
    document.title = defaultDocumentTitle;
  }

  function clearDesktopNotification() {
    window.clearTimeout(desktopOfficeMessageTimer);
    desktopOfficeMessage?.close?.();
    desktopOfficeMessage = null;
  }

  function clearRoomNotifications() {
    noticeTarget.value = null;
    window.clearTimeout(officeMessageTimer);
    officeMessage.value = "";
    clearDesktopNotification();
    window.clearInterval(titleFlashTimer);
    document.title = defaultDocumentTitle;
  }

  function disposeNotifications() {
    unsubscribeFailures();
  }

  async function configureOfficeNotifications() {
    if (!("Notification" in window)) return ElMessage.warning("当前浏览器不支持桌面通知");
    notificationPermission.value = Notification.permission;
    if (notificationPermission.value === "default") {
      try { notificationPermission.value = await Notification.requestPermission(); }
      catch { return ElMessage.error("无法申请通知权限，请检查浏览器设置"); }
    }
    if (notificationPermission.value === "denied") return ElMessage.warning("浏览器已禁止通知，请在网站权限中允许通知");
    if (notificationPermission.value !== "granted") return ElMessage.warning("尚未允许通知，请在浏览器提示中选择允许");
    clearDesktopNotification();
    if (!showDesktopOfficeNotification("桌面通知已开启")) return ElMessage.error("系统通知发送失败，请检查浏览器和系统通知设置");
    showOfficeMessage("", "已发送测试通知，请检查系统通知设置");
  }

  function notifyOffice(message, body) {
    if (isOwnEdit(message.clientId, message.user)) return;
    if (message.topicId && Number.isInteger(message.row) && Number.isInteger(message.column)) {
      noticeTarget.value = { roomId: activeRoomId.value, topicId: message.topicId, row: message.row, column: message.column };
    }
    window.clearTimeout(officeMessageTimer);
    clearDesktopNotification();
    officeMessage.value = "";
    if (document.visibilityState === "visible") showOfficeMessage(message.user, body);
    if (officeIsBackground()) flashDocumentTitle(message.user, body);
    notificationPermission.value = "Notification" in window ? Notification.permission : "unsupported";
    const errorAlreadyShown = lastNotificationError;
    if (message.topicId && Number.isInteger(message.row) && Number.isInteger(message.column)) {
      pendingNoticeByRoom[activeRoomId.value] = noticeTarget.value;
    }
    if (notificationPermission.value === "granted" && !showDesktopOfficeNotification(`${message.user}：${body}`, noticeTarget.value) && !errorAlreadyShown) {
      ElMessage.error("系统通知发送失败，请检查浏览器和系统通知设置");
    }
  }

  function notifyOtherRoom(message) {
    if (!message.roomId || message.roomId === activeRoomId.value) return;
    const target = { roomId: message.roomId, topicId: message.topicId, row: message.row, column: message.column, user: message.user, text: message.text };
    noticeTarget.value = target;
    roomUnreadCounts[message.roomId] = (roomUnreadCounts[message.roomId] || 0) + 1;
    pendingNoticeByRoom[message.roomId] = target;
    const body = `${message.user || "房间成员"}：${message.kind === "chat" ? message.text : "有新的编辑"}`;
    showOfficeMessage(message.roomName || "其他房间", body);
    flashDocumentTitle(message.roomName || "其他房间", body);
    notificationPermission.value = "Notification" in window ? Notification.permission : "unsupported";
    const errorAlreadyShown = lastNotificationError;
    if (notificationPermission.value === "granted" && !showDesktopOfficeNotification(`${message.roomName || "其他房间"}：${body}`, target) && !errorAlreadyShown) {
      ElMessage.error("系统通知发送失败，请检查浏览器和系统通知设置");
    }
  }

  function resumeNotifications() {
    notificationPermission.value = "Notification" in window ? Notification.permission : "unsupported";
    if (hasUnreadOfficeNotice && !officeMessage.value) showOfficeMessage("房间成员", "后台有新的编辑，请查看表格");
    clearOfficeTitleNotice();
  }

  return {
    officeMessage, notificationButtonText, configureOfficeNotifications, notifyOffice,
    notifyOtherRoom, showOfficeMessage, clearOfficeMessage, clearRoomNotifications,
    resumeNotifications, disposeNotifications
  };
}
