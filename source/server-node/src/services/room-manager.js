const crypto = require("node:crypto");

const rooms = new Map();
const ROOM_VERSION = 7;
let repository = null;
const operationQueues = new Map();

function roomData(room) {
  return { version: room.version, id: room.id, name: room.name, password: room.password, ownerId: room.ownerId, ownerName: room.ownerName, columnWidths: room.columnWidths, revision: room.revision, attributes: room.attributes || {}, topics: room.topics };
}

async function initializeRoomStorage(store) {
  const saved = await store.load();
  const loaded = new Map();
  for (const data of saved) {
    if (!data || typeof data.id !== "string" || !data.id || typeof data.name !== "string" || typeof data.password !== "string" || !Array.isArray(data.topics) || !Array.isArray(data.columnWidths) || loaded.has(data.id) || [...loaded.values()].some((room) => room.name === data.name)) {
      throw new Error("数据库中的房间数据无效");
    }
    loaded.set(data.id, { ...data, attributes: data.attributes || { office: { hideSelections: {}, latestEdit: null } }, locks: {}, lockClients: new Map(), clients: new Set() });
  }
  rooms.clear();
  for (const [id, room] of loaded) rooms.set(id, room);
  repository = store;
}

function withRoomOperation(_key, operation) {
  // 所有持久化操作串行，跨房间改名不会造成锁顺序死锁。
  const key = "office";
  const previous = operationQueues.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(operation);
  operationQueues.set(key, current);
  return current.finally(() => { if (operationQueues.get(key) === current) operationQueues.delete(key); });
}

async function commitRoom(room, change) {
  const previous = JSON.parse(JSON.stringify(roomData(room)));
  const previousLocks = { ...room.locks };
  const previousLockClients = new Map(room.lockClients);
  try {
    const result = change();
    if (repository && room.id !== "main") await repository.save(roomData(room));
    return result;
  } catch (error) {
    Object.assign(room, previous, { locks: previousLocks, lockClients: previousLockClients });
    throw error;
  }
}

const defaultColumnWidths = [58, 58, 180, 380, 58, 58, 58, ...Array(19).fill(58)];

function createRoom(roomId = "main", name = "默认房间", password = "", ownerId = null, ownerName = null) {
  const rows = [
    ["周报素材整理", "进行中", "下午再看一下"],
    ["页面间距调整", "已完成", "视觉更紧凑"],
    ["下次会议准备", "待处理", "先列三个要点"],
    ["首页数据核对", "完成", ""],
    ["用户反馈整理", "进行中", "等截图"],
    ["接口响应检查", "", ""],
    ["移动端布局复核", "进行中", "横屏也看一下，尤其是表格这里"],
    ["文案版本确认", "已完成", "已同步"],
    ["图片资源归档", "待处理", "放共享目录"],
    ["登录流程测试", "已完成", "测试账号通过"],
    ["搜索体验优化", "进行中", "补空状态提示"],
    ["表格字段确认", "已完成", ""],
    ["演示数据准备", "进行中", "本周样例还差一些"],
    ["权限边界检查", "待处理", "共享目录需要复核"],
    ["服务日志查看", "完成", "暂无异常请求"],
    ["发布说明草拟", "进行中", "周五前？"],
    ["数据库连接验证", "已完成", ""],
    ["收藏卡片检查", "进行中", "长标题要截断"],
    ["目录树交互复核", "待处理", "关注选中状态"],
    ["浏览器兼容测试", "进行中", "补测 Safari / Edge"],
    ["备份文件清理", "已完成", "保留最近两份"],
    ["工作流文档更新", "待处理", ""],
    ["接口错误提示统一", "进行中", "统一 401 文案"],
    ["随机推荐复核", "已完成", "递归目录正常"],
    ["文件传输测试", "进行中", "100 MB 文件还没测"],
    ["协作页面初始化", "已完成", "加入临时工作表"],
    ["在线编辑冲突检查", "待处理", "准备两端测试"],
    ["用户名显示确认", "进行中", ""],
    ["导航入口整理", "已完成", "保留必要图标"],
    ["生产配置复核", "待处理", "确认数据库网络"],
    ["本周事项收尾", "进行中", "下午统一检查"],
    ["临时记录", "", "先放这里"],
    ["会议室预定", "已完成", "周四 15:00"],
    ["资料链接补充", "待处理", ""],
    ["旧页面截图", "已完成", "不用删，留着对比"],
    ["跟进设计反馈", "进行中", "明天再确认一轮"],
    ["报销单", "", ""]
  ];
  return {
    version: ROOM_VERSION,
    id: roomId,
    name,
    password,
    ownerId,
    ownerName,
    locks: {},
    lockClients: new Map(),
    columnWidths: [...defaultColumnWidths],
    revision: 0,
    attributes: { office: { hideSelections: {}, latestEdit: null } },
    topics: [{
      id: "topic-1",
      name: "今日记录",
      cells: [["System添加新测试站的流程"], ["No", "系统", "步骤", "详细信息", "RD", "时间", "结果"], ...rows.map((row, index) => [index + 1, "TEST", row[0], row[2], "", "", row[1]])],
      cellAuthors: {},
      cellAuthorIds: {},
      cellEditedAt: {},
      messages: [],
      images: [],
      hiddenCells: {}
    }],
    clients: new Set()
  };
}

function initializeTopic(topic) {
  const template = createRoom("template").topics[0];
  topic.cells = JSON.parse(JSON.stringify(template.cells));
  topic.cellStyles = {};
  topic.imported = false;
  delete topic.rowHeights;
  topic.cellAuthors = {};
  topic.cellAuthorIds = {};
  topic.cellEditedAt = {};
  topic.messages = [];
  topic.images = [];
  topic.hiddenCells = {};
}

function getRoom(roomId = "main") {
  if (roomId === "main" && !rooms.has(roomId)) {
    rooms.set(roomId, createRoom(roomId));
  }
  const room = rooms.get(roomId);
  if (!room) return null;
  room.locks ||= {};
  if (!(room.lockClients instanceof Map)) room.lockClients = new Map();
  room.revision ||= 0;
  room.attributes ||= { office: { hideSelections: {}, latestEdit: null } };
  room.attributes.office ||= {};
  room.attributes.office.hideSelections ||= {};
  if (room.attributes.office.latestEdit !== null && typeof room.attributes.office.latestEdit !== "object") room.attributes.office.latestEdit = null;
  room.columnWidths ||= [58, 58, 180, 380, 58, 58, 58, ...Array(19).fill(58)];
  room.columnWidths ||= [58, 58, 180, 380, 58, 58, 58, ...Array(19).fill(58)];
  room.topics.forEach((topic) => { topic.cellAuthors ||= {}; topic.cellEditedAt ||= {}; topic.images ||= []; topic.hiddenCells ||= {}; });
  return room;
}

function listOnlineUsers(room) {
  const identities = new Map();
  for (const client of room.clients) {
    const identity = client.officeClientId || client;
    if (!identities.has(identity)) identities.set(identity, { clientId: client.officeClientId || "", name: client.officeUser?.name || "用户", browser: client.officeBrowser || "未知浏览器", deviceType: client.officeDeviceType || "unknown" });
  }
  return [...identities.values()];
}

function countOnlineUsers(room) {
  return listOnlineUsers(room).length;
}

function listConnectedRooms() {
  return [...rooms.values()].filter((room) => room.clients instanceof Set && room.clients.size);
}

function listRooms() {
  return [...rooms.values()].map((room) => ({ id: room.id, name: room.name, online: countOnlineUsers(room), protected: Boolean(room.password) }));
}

function listRoomsByOwner(ownerId) {
  if (!ownerId) return [];
  return [...rooms.values()]
    .filter((room) => room.ownerId === ownerId)
    .map((room) => ({ id: room.id, name: room.name, online: countOnlineUsers(room), protected: Boolean(room.password) }));
}

async function createNamedRoom(name, password, ownerId, ownerName) {
  if (findRoomByName(name)) return null;
  const id = `room-${crypto.randomUUID()}`;
  const room = createRoom(id, name, password, ownerId, ownerName);
  if (repository) await repository.create(roomData(room));
  rooms.set(id, room);
  return room;
}

function findRoomByName(name) {
  return [...rooms.values()].find((room) => room.name === name) || null;
}

function verifyRoom(roomId, password) {
  const room = rooms.get(roomId);
  return room && room.password === password ? room : null;
}

async function renameClientAuthors(clientId, previousName, nextName, currentRoom) {
  const updatedRooms = [];
  for (const room of rooms.values()) {
    const matches = [];
    const images = [];
    for (const topic of room.topics) {
      for (const [key, author] of Object.entries(topic.cellAuthors || {})) {
        const owner = topic.cellAuthorIds?.[key];
        if ((clientId && owner === clientId) || (room === currentRoom && !owner && author === previousName)) matches.push([topic, key]);
      }
      for (const image of topic.images || []) {
        if (clientId && image.author === clientId) images.push(image);
        else if (!clientId && room === currentRoom && image.authorName === previousName) images.push(image);
      }
      for (const message of topic.messages || []) {
        if (message.clientId !== `guest:${guestId}` && message.clientId !== guestId) continue;
        message.clientId = accountId;
        message.author = user.username;
        changed = true;
      }
      if (data.attributes?.office?.latestEdit?.clientId === `guest:${guestId}` || data.attributes?.office?.latestEdit?.clientId === guestId) {
        data.attributes.office.latestEdit.clientId = accountId;
        data.attributes.office.latestEdit.user = user.username;
        changed = true;
      }
    }
    if (matches.length || images.length) {
      await commitRoom(room, () => {
        for (const [topic, key] of matches) {
          topic.cellAuthors[key] = nextName;
          if (clientId) (topic.cellAuthorIds ||= {})[key] = clientId;
        }
        for (const image of images) image.authorName = nextName;
        room.revision = (room.revision || 0) + 1;
      });
      updatedRooms.push(room);
    }
  }
  return updatedRooms;
}

async function migrateGuestIdentity(guestId, user, tokenHash) {
  if (!repository?.migrateIdentity) throw new Error("房间持久化不可用");
  const accountId = `user:${user.id}`;
  const changes = [];
  for (const room of rooms.values()) {
    const data = JSON.parse(JSON.stringify(roomData(room)));
    let changed = false;
    if (data.ownerId === `guest:${guestId}`) {
      data.ownerId = accountId;
      data.ownerName = user.username;
      changed = true;
    }
    for (const topic of data.topics) {
      for (const [key, owner] of Object.entries(topic.cellAuthorIds || {})) {
        if (owner !== guestId) continue;
        topic.cellAuthorIds[key] = accountId;
        (topic.cellAuthors ||= {})[key] = user.username;
        changed = true;
      }
      for (const image of topic.images || []) {
        if (image.author !== guestId) continue;
        image.author = accountId;
        image.authorName = user.username;
        changed = true;
      }
    }
    if (changed) {
      data.revision = (data.revision || 0) + 1;
      changes.push({ room, data });
    }
  }
  await repository.migrateIdentity(guestId, user, tokenHash, changes.map(({ data }) => data));
  for (const { room, data } of changes) {
    Object.assign(room, data);
    broadcast(room, { type: "user:renamed", oldName: "", name: user.username, clientId: guestId, newClientId: accountId, revision: room.revision });
  }
  // 撤销游客凭证后，旧连接不得继续使用该身份。
  for (const room of rooms.values()) {
    for (const client of room.clients) {
      if (client.officeClientId !== guestId) continue;
      removeClient(room.id, client);
      client.close(4001, "游客身份已转换");
    }
  }
}

async function removeRoom(roomId) {
  if (roomId === "main") return false;
  if (repository && rooms.has(roomId)) await repository.remove(roomId);
  const room = rooms.get(roomId);
  const removed = rooms.delete(roomId);
  if (room) {
    for (const client of room.clients) client.close(4003, "房间已删除");
  }
  return removed;
}

function broadcast(room, message, except) {
  const payload = JSON.stringify(message);
  room.clients.forEach((client) => {
    if (client !== except && client.readyState === 1) client.send(payload);
  });
}

// 快照只下发图片元数据，图片二进制由独立接口按需加载，避免切换房间时传输大体积数据。
function snapshotTopics(room) {
  return room.topics.map((topic) => {
    if (!Array.isArray(topic.images) || !topic.images.length) return topic;
    return { ...topic, images: topic.images.map(({ data, key, ...meta }) => meta) };
  });
}

function listRoomImageKeys(roomId) {
  const room = rooms.get(roomId);
  if (!room) return [];
  const keys = [];
  for (const topic of room.topics) {
    for (const image of topic.images || []) {
      if (image.key) keys.push(image.key);
    }
  }
  return keys;
}

function removeClient(roomId, client) {
  const room = rooms.get(roomId);
  if (!room) return;
  if (!(room.lockClients instanceof Map)) room.lockClients = new Map();
  room.locks ||= {};
  room.clients.delete(client);
  for (const [key, owner] of room.lockClients) {
    if (owner === client) {
      room.lockClients.delete(key);
      delete room.locks[key];
      broadcast(room, { type: "cell:unlock", key, user: client.officeUser?.name || "用户", reason: "disconnect" });
    }
  }
  // 连接和编辑锁是临时状态，断线时释放，不写入数据库。
}

module.exports = { getRoom, listRooms, listRoomsByOwner, findRoomByName, createNamedRoom, verifyRoom, removeRoom, countOnlineUsers, listOnlineUsers, listConnectedRooms, broadcast, removeClient, initializeTopic, defaultColumnWidths, renameClientAuthors, migrateGuestIdentity, initializeRoomStorage, commitRoom, withRoomOperation, snapshotTopics, listRoomImageKeys };
