const { WebSocketServer } = require("ws");
const { verifyIdentity } = require("./guest-service");
const { verifyRoom, getRoom, broadcast, removeClient, listOnlineUsers, initializeTopic, defaultColumnWidths, renameClientAuthors, commitRoom, withRoomOperation } = require("./room-manager");
const { validCell, createRateLimiter } = require("./write-limits");

const MAX_IMAGE_DATA = 5_000_000;
const MAX_IMAGE_COUNT = 60;

function attachOfficeWebSocket(server) {
  const wss = new WebSocketServer({ noServer: true, handleProtocols: (protocols) => protocols.has("office") ? "office" : false });
  const allowWrites = createRateLimiter({ limit: 300, windowMs: 10000 });
  // 及时回收断网后无法正常关闭的连接，避免在线人数和编辑锁长期残留。
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (client.readyState !== 1) continue;
      if (client.officeAlive === false) {
        client.terminate();
        continue;
      }
      client.officeAlive = false;
      client.ping();
    }
  }, 30000);
  heartbeat.unref();
  server.on("close", () => clearInterval(heartbeat));
  server.on("upgrade", async (request, socket, head) => {
    if (new URL(request.url, "http://localhost").pathname !== "/api/office/ws") return;
    socket.on("error", () => {});
    if (!String(request.headers["sec-websocket-protocol"] || "").split(",").map((part) => part.trim()).includes("office")) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (client) => wss.emit("connection", client, request));
  });
  wss.on("connection", async (client, request) => {
    client.on("error", () => {});
    const url = new URL(request.url, "http://localhost");
    client.officeAlive = true;
    client.on("pong", () => { client.officeAlive = true; });
    const protocols = String(request.headers["sec-websocket-protocol"] || "").split(",").map((part) => part.trim());
    const id = protocols.find((part) => part.startsWith("office-id."))?.slice(10);
    const credential = protocols.find((part) => part.startsWith("office-secret."))?.slice(14);
    const token = protocols.find((part) => part.startsWith("office-session."))?.slice(15);
    let authenticated = false;
    let earlyClosed = false;
    client.on("close", () => { earlyClosed = true; });
    delete request.headers["sec-websocket-protocol"];
    try { request.user = await verifyIdentity(id, credential, token); }
    catch { client.close(1011, "身份服务不可用"); return; }
    if (!request.user) { client.close(4001, "游客身份无效"); return; }
    authenticated = true;
    withRoomOperation("office", async () => {
    if (!authenticated || earlyClosed || client.readyState !== 1) return;
    if (!await verifyIdentity(id, credential, token)) { client.close(4001, "身份已失效"); return; }
    if (earlyClosed || client.readyState !== 1) return;
    const roomId = url.searchParams.get("roomId");
    const room = roomId ? verifyRoom(roomId, url.searchParams.get("password") || "") : null;
    if (!room) {
      client.close(4003, "房间密码错误");
      return;
    }
    room.locks ||= {};
    if (!(room.lockClients instanceof Map)) room.lockClients = new Map();
    room.columnWidths ||= [58, 58, 180, 380, 58, 58, 58, ...Array(19).fill(58)];
     room.clients.add(client);
     room.columnWidths ||= [58, 58, 180, 380, 58, 58, 58, ...Array(19).fill(58)];
     const displayName = String(request.user.userId ? request.user.username : url.searchParams.get("displayName") || request.user.username || "用户").trim().slice(0, 40);
     const user = { id: String(request.user.sub), name: displayName || "用户" };
      client.officeUser = user;
      client.officeClientId = request.user.identityId;
      const browser = url.searchParams.get("browser");
      const deviceType = url.searchParams.get("deviceType");
      client.officeBrowser = ["Edge", "Chrome", "Firefox", "Safari", "Opera", "Samsung Internet"].includes(browser) ? browser : "未知浏览器";
      client.officeDeviceType = ["desktop", "phone", "tablet"].includes(deviceType) ? deviceType : "unknown";
      const members = listOnlineUsers(room);
      client.send(JSON.stringify({ type: "snapshot", user, topics: room.topics, locks: room.locks, columnWidths: room.columnWidths, revision: room.revision, online: members.length, members }));
     broadcast(room, { type: "presence", count: members.length, members }, client);
    client.on("message", async (raw) => {
      let message;
      try { message = JSON.parse(raw.toString()); } catch { return; }
       if (!message.type) return;
       if (!allowWrites(request.socket.remoteAddress || "unknown")) {
         client.send(JSON.stringify({ type: "write:rate-limited", message: "操作过于频繁，请稍后重试" }));
         client.close(4429, "操作过于频繁");
         return;
       }
       try {
       await withRoomOperation(room.id, async () => {
        if (getRoom(roomId) !== room) return;
        const validIdentity = await verifyIdentity(id, credential, token);
        if (!validIdentity || validIdentity.sub !== request.user.sub) { client.close(4001, "身份已失效"); return; }
      if (message.type === "user:rename") {
          if (request.user.userId) { client.send(JSON.stringify({ type: "office:save-error", message: "登录后不能修改显示 ID" })); return; }
          const nextName = String(message.name || "").trim().slice(0, 40);
          if (!nextName) return;
          const previousName = String(message.oldName || client.officeUser?.name || "用户").trim().slice(0, 40);
          const updatedRooms = await renameClientAuthors(client.officeClientId, previousName, nextName, room);
          client.officeUser.name = nextName;
          if (client.officeClientId) {
            for (const peer of room.clients) {
              if (peer.officeClientId === client.officeClientId && peer.officeUser) peer.officeUser.name = nextName;
            }
          }
          const members = listOnlineUsers(room);
          broadcast(room, { type: "presence", count: members.length, members });
         for (const updatedRoom of updatedRooms) {
           broadcast(updatedRoom, { type: "user:renamed", oldName: previousName, name: nextName, clientId: client.officeClientId, revision: updatedRoom.revision });
         }
         client.send(JSON.stringify({ type: "user:rename:ack", oldName: previousName, name: nextName }));
          client.send(JSON.stringify({ type: "snapshot", user: client.officeUser, topics: room.topics, locks: room.locks, columnWidths: room.columnWidths, revision: room.revision, online: members.length, members }));
         return;
       }
       if (message.type === "column:resize") {
         const index = Number(message.index);
         const width = Math.max(42, Math.min(800, Number(message.width)));
          if (!Number.isInteger(index) || index < 0 || index > 25 || !Number.isFinite(width)) return;
           await commitRoom(room, () => { room.columnWidths[index] = width; });
         broadcast(room, { type: "column:resized", index, width }, client);
         return;
       }
        if (message.type === "cell:lock" || message.type === "cell:unlock") {
          if (!validCell(message.row, message.column) || !room.topics.some((topic) => topic.id === message.topicId)) return;
         const key = `${message.topicId}:${message.row}:${message.column}`;
         if (message.type === "cell:lock") {
           const owner = room.lockClients.get(key);
           if (owner && owner !== client) {
              client.send(JSON.stringify({ type: "cell:lock-rejected", key, user: room.locks[key] }));
             return;
           }
           room.locks[key] = user.name;
           room.lockClients.set(key, client);
            broadcast(room, { type: "cell:editing", key, user: user.name });
         } else if (room.lockClients.get(key) === client) {
           room.lockClients.delete(key);
           delete room.locks[key];
            broadcast(room, { type: "cell:editing-end", key, user: user.name });
         }
         return;
      }
       if (message.type === "sheet:initialize") {
      const topic = room.topics.find((item) => item.id === message.topicId);
         if (!topic) return;
           await commitRoom(room, () => {
          initializeTopic(topic);
         Object.keys(room.locks).filter((key) => key.startsWith(`${topic.id}:`)).forEach((key) => delete room.locks[key]);
         for (const [key, owner] of room.lockClients) {
           if (key.startsWith(`${topic.id}:`)) room.lockClients.delete(key);
         }
         room.columnWidths = [...defaultColumnWidths];
          room.revision = (room.revision || 0) + 1;
          });
         const initialized = { type: "sheet:initialized", topic, columnWidths: room.columnWidths, user: user.name, suppressUnread: true, revision: room.revision };
         broadcast(room, initialized, client);
         client.send(JSON.stringify({ ...initialized, requestId: message.requestId }));
       } else if (message.type === "sheet:replace") {
         const topic = room.topics.find((item) => item.id === message.topicId);
         if (!topic || !Array.isArray(message.cells)) return;
         const cells = message.cells.slice(0, 500).map((row) => (Array.isArray(row) ? row : [])
           .slice(0, 26).map((value) => String(value ?? "").slice(0, 2000)));
         if (!cells.length) return;
           await commitRoom(room, () => {
          topic.cells = cells;
         topic.cellStyles = message.cellStyles && typeof message.cellStyles === "object" ? message.cellStyles : {};
         topic.imported = message.imported === true;
         topic.rowHeights = message.rowHeights && typeof message.rowHeights === "object" ? message.rowHeights : {};
          topic.cellAuthors = {};
          topic.cellAuthorIds = {};
          topic.cellEditedAt = {};
          topic.messages = [];
          topic.images = [];
         Object.keys(room.locks).filter((key) => key.startsWith(`${topic.id}:`)).forEach((key) => delete room.locks[key]);
         for (const [key] of room.lockClients) if (key.startsWith(`${topic.id}:`)) room.lockClients.delete(key);
         room.columnWidths = Array.isArray(message.columnWidths) ? message.columnWidths.slice(0, 26).map((value) => Math.max(42, Math.min(800, Number(value) || 58))) : [...defaultColumnWidths];
          room.revision = (room.revision || 0) + 1;
          });
         const replaced = { type: "sheet:replaced", topic, columnWidths: room.columnWidths, user: user.name, suppressUnread: true, revision: room.revision };
         broadcast(room, replaced, client);
         client.send(JSON.stringify({ ...replaced, requestId: message.requestId }));
       } else if (message.type === "topic:create") {
        const template = room.topics[0];
        const topic = {
          id: `topic-${Date.now()}`,
          name: String(message.name || "未命名话题").slice(0, 80),
          cells: template ? JSON.parse(JSON.stringify(template.cells)) : [["任务记录", "负责人", "状态", "备注"]],
          cellAuthors: {},
          cellEditedAt: {},
          messages: [],
          images: []
        };
          await commitRoom(room, () => { room.topics.push(topic); });
        broadcast(room, { type: "topic:created", topic, user: user.name }, client);
      } else if (message.type === "cell:update") {
        const topic = room.topics.find((item) => item.id === message.topicId);
         if (!topic || !validCell(message.row, message.column)) return;
          const key = `${message.topicId}:${message.row}:${message.column}`;
         if (room.lockClients.get(key) && room.lockClients.get(key) !== client) {
           client.send(JSON.stringify({ type: "cell:update:rejected", requestId: message.requestId, key, user: room.locks[key] }));
           return;
         }
          const nextValue = String(message.value || "").slice(0, 2000);
          const previousValue = String(topic.cells[message.row]?.[message.column] || "");
          if (nextValue === previousValue) {
            client.send(JSON.stringify({ type: "cell:update:ack", requestId: message.requestId, revision: room.revision }));
            return;
          }
          const authorKey = `${message.row}:${message.column}`;
          await commitRoom(room, () => {
          topic.cells[message.row] ||= [];
          topic.cells[message.row][message.column] = nextValue;
           room.revision = (room.revision || 0) + 1;
         topic.cellAuthors ||= {};
         if (nextValue.trim()) {
            topic.cellAuthors[authorKey] = user.name;
            if (client.officeClientId) (topic.cellAuthorIds ||= {})[authorKey] = client.officeClientId;
            else if (topic.cellAuthorIds) delete topic.cellAuthorIds[authorKey];
           topic.cellEditedAt ||= {};
           topic.cellEditedAt[authorKey] = Date.now();
         } else {
            delete topic.cellAuthors[authorKey];
            if (topic.cellAuthorIds) delete topic.cellAuthorIds[authorKey];
           topic.cellEditedAt ||= {};
           delete topic.cellEditedAt[authorKey];
          }
          });
           const update = { ...message, type: "cell:updated", value: topic.cells[message.row][message.column], user: user.name, clientId: client.officeClientId, editedAt: topic.cellEditedAt?.[authorKey] || null, revision: room.revision };
          broadcast(room, update, client);
         client.send(JSON.stringify({ type: "cell:update:ack", requestId: message.requestId, revision: room.revision }));
      } else if (message.type === "cell:draft") {
         if (!validCell(message.row, message.column)) return;
        const key = `${message.topicId}:${message.row}:${message.column}`;
        if (room.lockClients.get(key) !== client) return;
        broadcast(room, { type: "cell:draft", ...message, value: String(message.value || "").slice(0, 2000), user: user.name }, client);
      } else if (message.type === "image:add") {
        const topic = room.topics.find((item) => item.id === message.topicId);
        if (!topic || !validCell(message.row, message.column)) return;
        const id = String(message.id || "").slice(0, 80);
        const data = String(message.data || "");
        const mime = String(message.mime || "").slice(0, 60);
        if (!id || !/^data:image\/[a-z0-9.+-]+;base64,/i.test(data)) return;
        topic.images ||= [];
        if (topic.images.length >= MAX_IMAGE_COUNT) {
          client.send(JSON.stringify({ type: "image:error", id, message: "当前工作表图片数量已达上限" }));
          return;
        }
        if (topic.images.some((image) => image.id === id)) {
          client.send(JSON.stringify({ type: "image:added", topicId: topic.id, image: topic.images.find((image) => image.id === id) }));
          return;
        }
        if (data.length > MAX_IMAGE_DATA) {
          client.send(JSON.stringify({ type: "image:error", id, message: "图片过大，请压缩后再粘贴" }));
          return;
        }
        const image = { id, row: message.row, column: message.column, mime, data, author: client.officeClientId || "", authorName: user.name, at: Date.now() };
        await commitRoom(room, () => {
          topic.images.push(image);
          room.revision = (room.revision || 0) + 1;
        });
        const added = { type: "image:added", topicId: topic.id, image, revision: room.revision };
        broadcast(room, added, client);
        client.send(JSON.stringify(added));
      } else if (message.type === "image:remove") {
        const topic = room.topics.find((item) => item.id === message.topicId);
        const id = String(message.id || "");
        if (!topic || !id) return;
        const index = (topic.images || []).findIndex((image) => image.id === id);
        if (index < 0) return;
        await commitRoom(room, () => {
          topic.images.splice(index, 1);
          room.revision = (room.revision || 0) + 1;
        });
        const removed = { type: "image:removed", topicId: topic.id, id, revision: room.revision };
        broadcast(room, removed, client);
        client.send(JSON.stringify(removed));
      } else if (message.type === "chat:send") {
        const topic = room.topics.find((item) => item.id === message.topicId);
        if (!topic) return;
        const chat = { author: user.name, text: String(message.text || "").slice(0, 2000), at: Date.now() };
        if (!chat.text) return;
        await commitRoom(room, () => { topic.messages.push(chat); });
        broadcast(room, { type: "chat:message", topicId: topic.id, message: chat });
      }
      });
      } catch (error) {
        console.error("房间数据持久化失败", error);
        client.send(JSON.stringify({ type: "office:save-error", requestId: message.requestId, message: "房间保存失败，请检查服务端存储" }));
      }
    });
    client.on("close", () => {
      removeClient(roomId, client);
      const members = listOnlineUsers(room);
      if (room.clients.size) broadcast(room, { type: "presence", count: members.length, members });
    });
    }).catch((error) => { console.error("房间连接失败", error); client.close(1011, "服务错误"); });
  });
}

module.exports = { attachOfficeWebSocket };
