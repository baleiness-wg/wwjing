import { computed, reactive, ref } from "vue";
import { officeUrl } from "../../../shared/api/services.js";
import { identifyOfficeDevice, officeDeviceLabel } from "../utils/device.js";
import { createFailureChannel } from "../utils/failure-channel.js";

// 连接未就绪时 send 会被忽略；这里兼容测试环境没有 WebSocket 全局对象的情况。
const WS_OPEN = typeof WebSocket !== "undefined" ? WebSocket.OPEN : 1;

function readLocal(key) {
  try { return typeof localStorage === "undefined" ? null : localStorage.getItem(key); } catch { return null; }
}

function writeLocal(key, value) {
  try { if (typeof localStorage !== "undefined") localStorage.setItem(key, value); } catch { /* 存储不可用时忽略 */ }
}

// 房间协作会话：按五个域组织全部共享状态与动作。
// 约定：
//   1. 每个域只导出自己拥有的状态；跨域读取可以，跨域写入必须调用该域的动作。
//   2. 业务失败通过 failures 通道上报，不在这里接触任何 UI。
//   3. 三层序号（room / snapshot / revision）是唯一允许的竞态判定依据。
export function createOfficeSession() {
  const failures = createFailureChannel();

  // ── 身份：账号、游客凭证、显示名 ──
  const guestName = ref(readLocal("office_guest_name") || `游客${Math.floor(100000 + Math.random() * 900000)}`);
  writeLocal("office_guest_name", guestName.value);
  const displayName = ref(readLocal("office_display_name") || "");
  const officeAccount = ref(null);
  const officeIdentityReady = ref(false);
  const officeIdentityError = ref("");
  const officeGuestIdentity = ref(null);
  const officeSessionToken = ref("");
  const officeClientId = ref("");
  const officeCredentialKey = "office_guest_identity_v1";
  const officeSessionKey = "office_account_session_v1";
  const officeResetKey = "office_guest_identity_reset_v1";
  const currentDisplayName = computed(() => officeAccount.value?.username || displayName.value || guestName.value);

  // ── 房间：当前房间、本地列表、房间弹窗 ──
  const activeRoomId = ref(readLocal("office_active_room") || "");
  const rooms = ref([]);
  const pendingRoomId = ref("");
  const roomListCollapsed = ref(true);
  const roomPassword = ref(readLocal(`office_room_password:${activeRoomId.value}`) || "");
  const roomPasswordInput = ref("");
  const roomDialogVisible = ref(false);
  const roomDialogMode = ref("enter");
  const roomName = ref("");
  const pendingRoom = ref(null);
  const roomActionLoading = ref(false);
  const roomEntrySequence = ref(0);
  const activeRoomName = computed(() => {
    const roomId = pendingRoomId.value || activeRoomId.value;
    return rooms.value.find((room) => room.id === roomId)?.name || "未进入房间";
  });

  // ── 工作表：页签、列、选区与派生视图 ──
  const topics = ref([]);
  const activeTopicId = ref("");
  const columns = ref([]);
  const roomAttributes = ref({});
  const visibleRowCount = ref(15);
  const columnWidths = ref([58, 58, 180, 380, 58, 58, 58, ...Array(19).fill(58)]);
  const rowHeights = ref({});
  const hideMode = ref(false);
  const hideSelection = reactive({});
  const selectedCell = ref("A1");
  const locatedLatestCell = ref("");
  const activeTopic = computed(() => topics.value.find((topic) => topic.id === activeTopicId.value));
  const imagesByCell = computed(() => {
    const map = {};
    for (const topic of topics.value) {
      for (const image of topic.images || []) {
        const key = `${topic.id}:${image.row}:${image.column}`;
        (map[key] ||= []).push(image);
      }
    }
    return map;
  });
  const title = computed(() => activeTopic.value?.cells[0]?.[0] || "Book1");
  const dataRows = computed(() => activeTopic.value?.cells?.slice(2) || []);
  const rows = computed(() => {
    const data = dataRows.value.slice(0, visibleRowCount.value);
    return [...data, ...Array.from({ length: Math.max(0, visibleRowCount.value - data.length) }, () => [])];
  });
  const sheetColumns = computed(() => Array.from(
    { length: Math.max(26, columns.value.length) },
    (_, index) => columns.value[index] || `列${String.fromCharCode(65 + index)}`
  ));
  const importedSheet = computed(() => Boolean(activeTopic.value?.imported));
  const sheetWidth = computed(() => 34 + sheetColumns.value.reduce((sum, _, index) => sum + (Number(columnWidths.value[index]) || 58), 0));
  const statusText = computed(() => `${dataRows.value.length} 行 · ${columns.value.length} 列 · 实时协作`);
  const editedTimeFormatter = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" });

  // ── 协作：编辑锁、草稿、保存队列、未读与通知目标 ──
  const editingCell = ref(null);
  const editingOriginalValue = ref("");
  const editingLockSent = ref(false);
  const cellLocks = ref({});
  // 锁归属身份 ID（与服务端 snapshot.lockOwners 对应）；cellLocks 的显示名只用于展示。
  const lockOwners = ref({});
  const unreadCells = ref({});
  const unreadCount = computed(() => Object.keys(unreadCells.value).length);
  const roomUnreadCounts = reactive({});
  const lastOtherEdit = ref(null);
  const latestOtherEditByRoom = reactive({});
  const pendingNoticeByRoom = reactive({});
  const noticeTarget = ref(null);
  const user = ref({ name: "用户" });
  const saveState = ref("已同步");
  const drafts = reactive({});
  const pendingLocalValues = reactive({});
  const pendingUpdates = reactive({});
  const failedCellSaves = new Set();
  const pendingCellSaves = new Map();
  const cellSaveVersions = new Map();
  // 一次保存允许 WebSocket 与 HTTP 两条通道回报结果，合并结论保存在这里。
  const cellSaveAttempts = new Map();
  const lastCellUpdateRevisions = new Map();
  const notifiedEdits = new Map();
  const fixedCellWriteTimers = new Map();
  const fixedCellSaves = new Set();

  // ── 连接与同步：套接字、在线成员、三层序号与运行标记 ──
  const socket = ref(null);
  const connectionText = ref("空闲");
  const onlineCount = ref(null);
  const onlineMembers = ref([]);
  const cancelledRoomEntries = new Set();
  const officeDevice = identifyOfficeDevice(typeof navigator === "undefined" ? null : navigator);
  const displayedOnlineMembers = computed(() => {
    const counts = new Map();
    const indices = new Map();
    onlineMembers.value.forEach((member) => counts.set(member.name, (counts.get(member.name) || 0) + 1));
    return onlineMembers.value.map((member) => {
      const index = (indices.get(member.name) || 0) + 1;
      indices.set(member.name, index);
      return {
        ...member,
        label: `${member.name}${counts.get(member.name) > 1 ? `（${index}）` : ""}${member.clientId && member.clientId === officeClientId.value ? "（我）" : ""}`,
        deviceLabel: officeDeviceLabel(member)
      };
    });
  });

  // 三层序号：room 房间连接代际 / snapshot 快照请求代际 / revision 快照修订号。
  const seq = { room: 0, snapshot: 0, revision: null, appliedTopicsRevision: null };
  // 非响应式运行标记：不参与渲染、但需要跨模块共享的状态。
  const runtime = {
    renameInFlight: false,
    disposed: false,
    identityTransition: false,
    roomSnapshotReady: false,
    previousRoomRef: null
  };

  // ── identity 动作 ──
  function officeHeaderName() {
    return encodeURIComponent(currentDisplayName.value);
  }

  function officeIdentityHeaders(identity = officeGuestIdentity.value) {
    if (officeSessionToken.value && identity === officeGuestIdentity.value) return { "X-Office-Session": officeSessionToken.value };
    return identity ? { "X-Office-Guest-Id": identity.id, "X-Office-Guest-Credential": identity.credential } : {};
  }

  function isOwnAuthor(author) {
    if (!author) return true;
    return author === currentDisplayName.value;
  }

  function isOwnEdit(clientId, author) {
    return clientId ? clientId === officeClientId.value : isOwnAuthor(author);
  }

  // 游客改名的待确认队列：连接就绪后按序发送 user:rename，收到 ack 后出队。
  function syncPendingRename() {
    if (officeAccount.value) return;
    if (socket.value?.readyState !== WS_OPEN || runtime.renameInFlight) return;
    const pending = JSON.parse(localStorage.getItem("office_pending_renames") || "[]");
    if (pending.length) {
      runtime.renameInFlight = true;
      send({ type: "user:rename", ...pending[0] });
    }
  }

  // ── room 动作 ──
  function roomHeaders(roomId, password) {
    return {
      ...officeIdentityHeaders(),
      "X-Office-Room": roomId,
      "X-Office-Password": encodeURIComponent(password),
      "X-Office-Password-Encoding": "uri"
    };
  }

  // ── sheet 动作 ──
  function formatEditedAt(value) {
    return value ? editedTimeFormatter.format(new Date(value)) : "";
  }

  function cellKey(row, column) {
    return `${activeTopicId.value}:${row}:${column}`;
  }

  // ── collab 动作 ──
  function rememberEdit(topicId, key, editedAt) {
    if (editedAt) notifiedEdits.set(`${topicId}:${key}`, editedAt);
  }

  // 该单元格是否被其他身份占用：优先比较锁归属身份，旧服务端没有 lockOwners 时退回显示名比较。
  function isLockedByOther(key) {
    const holder = cellLocks.value[key];
    if (!holder) return false;
    const ownerId = lockOwners.value[key];
    if (ownerId) return ownerId !== officeClientId.value;
    return holder !== currentDisplayName.value;
  }

  // 本机开始编辑时先本地占锁，等服务端确认或广播覆盖。
  function setLocalLock(key) {
    cellLocks.value[key] = currentDisplayName.value;
    lockOwners.value[key] = officeClientId.value;
  }

  function clearLocalLock(key) {
    delete cellLocks.value[key];
    delete lockOwners.value[key];
  }

  // 应用服务端广播的锁状态；旧服务端缺少 clientId 时清掉本地归属，让判断退回显示名。
  function applyRemoteLock(key, name, clientId) {
    if (!name) {
      clearLocalLock(key);
      return;
    }
    cellLocks.value[key] = name;
    if (clientId) lockOwners.value[key] = clientId;
    else delete lockOwners.value[key];
  }

  // ── connection 动作 ──
  function send(message) {
    if (socket.value?.readyState !== WS_OPEN) return false;
    socket.value.send(JSON.stringify(message));
    return true;
  }

  async function updateCellFallback(topicId, row, column, value, roomId = activeRoomId.value, password = roomPassword.value) {
    const response = await fetch(officeUrl("/api/office/cell"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...roomHeaders(roomId, password),
        "X-Office-Display-Name": officeHeaderName()
      },
      body: JSON.stringify({ topicId, row, column, value })
    }).catch(() => null);
    return Boolean(response?.ok);
  }

  function updateLockFallback(row, column, locked, topicId = activeTopicId.value, roomId = activeRoomId.value, password = roomPassword.value) {
    return fetch(officeUrl("/api/office/lock"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...roomHeaders(roomId, password),
        "X-Office-Display-Name": officeHeaderName()
      },
      body: JSON.stringify({ topicId, row, column, locked })
    }).catch(() => {});
  }

  function perfMark(name) {
    if (typeof performance !== "undefined" && performance.mark) performance.mark(`office:${name}`);
  }

  return {
    identity: {
      guestName, displayName, officeAccount, officeIdentityReady, officeIdentityError,
      officeGuestIdentity, officeSessionToken, officeClientId,
      officeCredentialKey, officeSessionKey, officeResetKey, currentDisplayName,
      officeHeaderName, officeIdentityHeaders, isOwnAuthor, isOwnEdit, syncPendingRename
    },
    room: {
      activeRoomId, rooms, pendingRoomId, roomListCollapsed, roomPassword,
      roomPasswordInput, roomDialogVisible, roomDialogMode, roomName,
      pendingRoom, roomActionLoading, roomEntrySequence, activeRoomName, roomHeaders
    },
    sheet: {
      topics, activeTopicId, columns, roomAttributes, visibleRowCount, columnWidths,
      rowHeights, hideMode, hideSelection, selectedCell, locatedLatestCell,
      activeTopic, imagesByCell, title, dataRows, rows, sheetColumns, importedSheet,
      sheetWidth, statusText, formatEditedAt, cellKey
    },
    collab: {
      editingCell, editingOriginalValue, editingLockSent, cellLocks, lockOwners, unreadCells,
      unreadCount, roomUnreadCounts, lastOtherEdit, latestOtherEditByRoom,
      pendingNoticeByRoom, noticeTarget, user, saveState, drafts, pendingLocalValues,
      pendingUpdates, failedCellSaves, pendingCellSaves, cellSaveVersions, cellSaveAttempts,
      lastCellUpdateRevisions, notifiedEdits, fixedCellWriteTimers, fixedCellSaves,
      rememberEdit, isLockedByOther, setLocalLock, clearLocalLock, applyRemoteLock
    },
    connection: {
      socket, connectionText, onlineCount, onlineMembers, cancelledRoomEntries,
      officeDevice, displayedOnlineMembers, seq, runtime,
      send, updateCellFallback, updateLockFallback, perfMark
    },
    failures
  };
}

let singleton = null;

// 页面使用单例；测试用 createOfficeSession() 创建独立会话。
export function useOfficeSession() {
  return (singleton ??= createOfficeSession());
}

export function resetOfficeSession() {
  singleton = null;
}
