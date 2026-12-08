const { WebSocketServer } = require("ws");
const { verifyIdentity } = require("../services/guest-service");
const { verifyRoom, getRoom, broadcast, removeClient, listOnlineUsers, initializeTopic, defaultColumnWidths, renameClientAuthors, commitRoom, withRoomOperation, snapshotTopics } = require("../services/room-manager");
const { validCell, createRateLimiter } = require("./write-limits");
const oss = require("../services/oss.service");
const wechatOffice = require("../services/wechat-office.service");
const officeMembers = require("../services/office-members.service");

// 身份复查周期：连接时验证一次，之后每分钟复查，避免每条消息都查询数据库。
const IDENTITY_CHECK_INTERVAL = 60000;

function removeObjects(keys) {
  for (const key of keys) {
    if (!key) continue;
    oss.removeObject(key).catch((error) => console.error("Office 图片清理失败", error));
  }
}

function attachOfficeWebSocket(server) {
  const wss = new WebSocketServer({ noServer: true, handleProtocols: (protocols) => protocols.has("office") ? "office" : false });
  const connectedClients = new Set();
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
    let earlyClosed = false;
    client.on("close", () => { earlyClosed = true; });
    delete request.headers["sec-websocket-protocol"];
    try { request.user = await verifyIdentity(id, credential, token); }
    catch { client.close(1011, "身份服务不可用"); return; }
    if (!request.user) { client.close(4001, "游客身份无效"); return; }
    if (earlyClosed || client.readyState !== 1) return;
    client.officeIdentityCheckedAt = Date.now();
    const roomId = url.searchParams.get("roomId");
    const room = roomId ? verifyRoom(roomId, url.searchParams.get("password") || "") : null;
    if (!room) {
      client.close(4003, "房间密码错误");
      return;
    }
    room.locks ||= {};
    if (!(room.lockClients instanceof Map)) room.lockClients = new Map();
    room.clients.add(client);
    room.columnWidths ||= [58, 58, 180, 380, 58, 58, 58, ...Array(19).fill(58)];
    const displayName = String(request.user.userId ? request.user.username : url.searchParams.get("displayName") || request.user.username || "用户").trim().slice(0, 40);
    const user = { id: String(request.user.sub), name: displayName || "用户" };
    client.officeUser = user;
    client.officeUserId = request.user.userId ? `user:${request.user.userId}` : `guest:${request.user.guestId || ""}`;
    client.officeBackground = false;
    client.officeClientId = request.user.identityId;
    client.officeRoomId = room.id;
    await officeMembers.joinRoom(room.id, request.user);
    connectedClients.add(client);
    client.on("close", () => connectedClients.delete(client));
    const browser = url.searchParams.get("browser");
    const deviceType = url.searchParams.get("deviceType");
    client.officeBrowser = ["Edge", "Chrome", "Firefox", "Safari", "Opera", "Samsung Internet"].includes(browser) ? browser : "未知浏览器";
    client.officeDeviceType = ["desktop", "phone", "tablet"].includes(deviceType) ? deviceType : "unknown";
    const members = listOnlineUsers(room);
    client.send(JSON.stringify({ type: "snapshot", user, topics: snapshotTopics(room), locks: room.locks, columnWidths: room.columnWidths, attributes: room.attributes || {}, revision: room.revision, online: members.length, members }));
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
          const now = Date.now();
          if (!client.officeIdentityCheckedAt || now - client.officeIdentityCheckedAt > IDENTITY_CHECK_INTERVAL) {
            const validIdentity = await verifyIdentity(id, credential, token);
            if (!validIdentity || validIdentity.sub !== request.user.sub) { client.close(4001, "身份已失效"); return; }
            client.officeIdentityCheckedAt = now;
          }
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
            const roster = listOnlineUsers(room);
            broadcast(room, { type: "presence", count: roster.length, members: roster });
            for (const updatedRoom of updatedRooms) {
              broadcast(updatedRoom, { type: "user:renamed", oldName: previousName, name: nextName, clientId: client.officeClientId, revision: updatedRoom.revision });
            }
            client.send(JSON.stringify({ type: "user:rename:ack", oldName: previousName, name: nextName }));
            client.send(JSON.stringify({ type: "snapshot", user: client.officeUser, topics: snapshotTopics(room), locks: room.locks, columnWidths: room.columnWidths, revision: room.revision, online: roster.length, members: roster }));
             return;
           }
           if (message.type === "client:visibility") {
             client.officeBackground = message.background === true;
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
            const removedKeys = (topic.images || []).map((image) => image.key);
            await commitRoom(room, () => {
              initializeTopic(topic);
              Object.keys(room.locks).filter((key) => key.startsWith(`${topic.id}:`)).forEach((key) => delete room.locks[key]);
              for (const [key] of room.lockClients) {
                if (key.startsWith(`${topic.id}:`)) room.lockClients.delete(key);
              }
              room.columnWidths = [...defaultColumnWidths];
               room.revision = (room.revision || 0) + 1;
            });
            removeObjects(removedKeys);
            const initialized = { type: "sheet:initialized", topic, columnWidths: room.columnWidths, user: user.name, suppressUnread: true, revision: room.revision };
            broadcast(room, initialized, client);
            client.send(JSON.stringify({ ...initialized, requestId: message.requestId }));
          } else if (message.type === "sheet:replace") {
            const topic = room.topics.find((item) => item.id === message.topicId);
            if (!topic || !Array.isArray(message.cells)) return;
            const cells = message.cells.slice(0, 500).map((row) => (Array.isArray(row) ? row : [])
              .slice(0, 26).map((value) => String(value ?? "").slice(0, 2000)));
            if (!cells.length) return;
            const removedKeys = (topic.images || []).map((image) => image.key);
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
              topic.hiddenCells = {};
              Object.keys(room.locks).filter((key) => key.startsWith(`${topic.id}:`)).forEach((key) => delete room.locks[key]);
              for (const [key] of room.lockClients) if (key.startsWith(`${topic.id}:`)) room.lockClients.delete(key);
              room.columnWidths = Array.isArray(message.columnWidths) ? message.columnWidths.slice(0, 26).map((value) => Math.max(42, Math.min(800, Number(value) || 58))) : [...defaultColumnWidths];
               room.revision = (room.revision || 0) + 1;
            });
            removeObjects(removedKeys);
            const replaced = { type: "sheet:replaced", topic, columnWidths: room.columnWidths, user: user.name, suppressUnread: true, revision: room.revision };
            broadcast(room, replaced, client);
            client.send(JSON.stringify({ ...replaced, requestId: message.requestId }));
          } else if (message.type === "topic:create") {
            const topic = {
              id: `topic-${Date.now()}`,
              name: String(message.name || "未命名话题").slice(0, 80),
              cells: [],
              cellAuthors: {},
              cellEditedAt: {},
              messages: [],
               images: [],
              hiddenCells: {}
            };
            initializeTopic(topic);
            await commitRoom(room, () => { room.topics.push(topic); });
            broadcast(room, { type: "topic:created", topic, user: user.name }, client);
            client.send(JSON.stringify({ type: "topic:created", topic, user: user.name }));
          } else if (message.type === "topic:rename") {
            const topic = room.topics.find((item) => item.id === message.topicId);
            const name = String(message.name || "").trim().slice(0, 80);
            if (!topic || !name) return;
            await commitRoom(room, () => { topic.name = name; room.revision = (room.revision || 0) + 1; });
            broadcast(room, { type: "topic:renamed", topicId: topic.id, name, user: user.name, revision: room.revision });
          } else if (message.type === "topic:delete") {
            const topicIndex = room.topics.findIndex((item) => item.id === message.topicId);
            if (topicIndex < 0 || room.topics.length <= 1) {
              client.send(JSON.stringify({ type: "topic:delete-rejected", message: "至少需要保留一个页面" }));
              return;
            }
            const topic = room.topics[topicIndex];
            const removedKeys = (topic.images || []).map((image) => image.key);
            await commitRoom(room, () => {
              room.topics.splice(topicIndex, 1);
              Object.keys(room.locks).filter((key) => key.startsWith(`${topic.id}:`)).forEach((key) => delete room.locks[key]);
              for (const [key] of room.lockClients) if (key.startsWith(`${topic.id}:`)) room.lockClients.delete(key);
              room.revision = (room.revision || 0) + 1;
            });
            removeObjects(removedKeys);
            const deleted = { type: "topic:deleted", topicId: topic.id, user: user.name, revision: room.revision };
            broadcast(room, deleted, client);
            client.send(JSON.stringify(deleted));
          } else if (message.type === "cells:hide") {
            const topic = room.topics.find((item) => item.id === message.topicId);
            const cells = Array.isArray(message.cells) ? message.cells.filter((cell) => validCell(cell?.row, cell?.column)).slice(0, 500) : [];
            if (!topic || !cells.length) return;
            const hidden = message.hidden !== false;
            await commitRoom(room, () => {
              topic.hiddenCells ||= {};
              for (const cell of cells) {
                const key = `${cell.row}:${cell.column}`;
                if (hidden) topic.hiddenCells[key] = true;
                else delete topic.hiddenCells[key];
              }
              room.revision = (room.revision || 0) + 1;
            });
            broadcast(room, { type: "cells:hidden", topicId: topic.id, cells, hidden, user: user.name, revision: room.revision });
          } else if (message.type === "cells:selection") {
            const topic = room.topics.find((item) => item.id === message.topicId);
            const cells = Array.isArray(message.cells) ? message.cells.filter((cell) => validCell(cell?.row, cell?.column)).slice(0, 500) : [];
            if (!topic) return;
            await commitRoom(room, () => {
              room.attributes ||= {};
              room.attributes.office ||= {};
              room.attributes.office.hideSelections ||= {};
              room.attributes.office.hideSelections[topic.id] = cells;
              room.revision = (room.revision || 0) + 1;
            });
            broadcast(room, { type: "cells:selection", topicId: topic.id, cells, revision: room.revision });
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
                const hasImages = (topic.images || []).some((image) => image.row === message.row && image.column === message.column);
                if (!hasImages) {
                  delete topic.cellAuthors[authorKey];
                  if (topic.cellAuthorIds) delete topic.cellAuthorIds[authorKey];
                  topic.cellEditedAt ||= {};
                  delete topic.cellEditedAt[authorKey];
                }
               }
               room.attributes ||= {};
               room.attributes.office ||= {};
               room.attributes.office.latestEdit = { topicId: message.topicId, row: message.row, column: message.column, user: user.name, clientId: client.officeClientId || "", editedAt: topic.cellEditedAt?.[authorKey] || Date.now() };
             });
             const latestEdit = room.attributes?.office?.latestEdit || null;
             const update = { ...message, type: "cell:updated", value: topic.cells[message.row][message.column], user: user.name, clientId: client.officeClientId, editedAt: topic.cellEditedAt?.[authorKey] || null, latestEdit, revision: room.revision };
              broadcast(room, update, client);
              notifySameIdentityOtherRooms(client, room, { kind: "edit", topicId: message.topicId, row: message.row, column: message.column, user: user.name, clientId: client.officeClientId, editedAt: update.editedAt });
             const editValue = nextValue.trim() ? nextValue : "清空内容";
             const editChat = { kind: "edit", topicId: message.topicId, row: message.row, column: message.column, value: nextValue, author: user.name, clientId: client.officeClientId || "", text: `编辑了 ${String.fromCharCode(65 + message.column)}${message.row - 1}：${editValue}`, at: Date.now() };
             await commitRoom(room, () => { topic.messages.push(editChat); });
             broadcast(room, { type: "chat:message", topicId: topic.id, message: editChat });
             client.send(JSON.stringify({ type: "chat:message", topicId: topic.id, message: editChat }));
             wechatOffice.notifyEdit({
               roomId: room.id,
               excludeIdentityIds: [...new Set([...room.clients].filter((peer) => peer.officeBackground !== true).map((peer) => peer.officeUserId).filter(Boolean))],
               roomName: room.name,
               author: user.name,
               position: `${String.fromCharCode(65 + message.column)}${message.row - 1}`,
               content: editValue,
               page: `pages/office/office?roomId=${encodeURIComponent(room.id)}&topicId=${encodeURIComponent(message.topicId)}&row=${message.row}&column=${message.column}`
             }).catch((error) => console.warn("微信编辑订阅消息发送失败", error.message));
             client.send(JSON.stringify({ type: "cell:update:ack", requestId: message.requestId, latestEdit, revision: room.revision }));
          } else if (message.type === "cell:draft") {
            if (!validCell(message.row, message.column)) return;
            const key = `${message.topicId}:${message.row}:${message.column}`;
            if (room.lockClients.get(key) !== client) return;
            broadcast(room, { type: "cell:draft", ...message, value: String(message.value || "").slice(0, 2000), user: user.name }, client);
          } else if (message.type === "image:remove") {
            const topic = room.topics.find((item) => item.id === message.topicId);
            const id = String(message.id || "");
            if (!topic || !id) return;
            const removedImage = (topic.images || []).find((image) => image.id === id);
            if (!removedImage) return;
            const authorKey = `${removedImage.row}:${removedImage.column}`;
            let clearAuthor = false;
            await commitRoom(room, () => {
              topic.images = topic.images.filter((image) => image.id !== id);
              const stillHasImages = topic.images.some((image) => image.row === removedImage.row && image.column === removedImage.column);
              const hasText = String(topic.cells?.[removedImage.row]?.[removedImage.column] || "").trim();
              if (!stillHasImages && !hasText) {
                delete topic.cellAuthors[authorKey];
                if (topic.cellAuthorIds) delete topic.cellAuthorIds[authorKey];
                if (topic.cellEditedAt) delete topic.cellEditedAt[authorKey];
                clearAuthor = true;
              }
              room.revision = (room.revision || 0) + 1;
            });
            if (removedImage.key) removeObjects([removedImage.key]);
            const removed = { type: "image:removed", topicId: topic.id, id, authorKey, clearAuthor, revision: room.revision };
            broadcast(room, removed, client);
            client.send(JSON.stringify(removed));
           } else if (message.type === "chat:send") {
             const topic = room.topics.find((item) => item.id === message.topicId);
             if (!topic) return;
             const chat = { kind: "chat", author: user.name, clientId: client.officeClientId || "", text: String(message.text || "").slice(0, 2000), at: Date.now() };
             if (!chat.text) return;
             console.info("Office chat received", { roomId: room.id, topicId: topic.id, clientId: client.officeClientId, textLength: chat.text.length });
             const latest = room.attributes?.office?.latestEdit;
             let filledCell = null;
             await commitRoom(room, () => {
               topic.messages.push(chat);
               // 聊天输入作为最新编辑的下一条同列内容，便于连续记录协作结果。
               if (latest?.topicId === topic.id && validCell(Number(latest.row) + 1, latest.column)) {
                 const row = Number(latest.row) + 1;
                 const column = Number(latest.column);
                 topic.cells[row] ||= [];
                 topic.cells[row][column] = chat.text;
                 topic.cellAuthors ||= {};
                 topic.cellAuthorIds ||= {};
                 topic.cellEditedAt ||= {};
                 const key = `${row}:${column}`;
                 topic.cellAuthors[key] = user.name;
                 topic.cellAuthorIds[key] = client.officeClientId || "";
                 topic.cellEditedAt[key] = Date.now();
                 room.revision = (room.revision || 0) + 1;
                 room.attributes ||= {};
                 room.attributes.office ||= {};
                 room.attributes.office.latestEdit = { topicId: topic.id, row, column, user: user.name, clientId: client.officeClientId || "", editedAt: topic.cellEditedAt[key] };
                  filledCell = { source: "chat", topicId: topic.id, row, column, value: chat.text, user: user.name, clientId: client.officeClientId || "", editedAt: topic.cellEditedAt[key], latestEdit: room.attributes.office.latestEdit, revision: room.revision };
               }
             });
             if (filledCell) {
               broadcast(room, { type: "cell:updated", ...filledCell });
               // 发送者不在 broadcast 的接收范围内，也要收到本次聊天填充的单元格更新。
               client.send(JSON.stringify({ type: "cell:updated", ...filledCell }));
             }
               broadcast(room, { type: "chat:message", topicId: topic.id, message: { ...chat, topicId: topic.id } });
               client.send(JSON.stringify({ type: "chat:message", topicId: topic.id, message: { ...chat, topicId: topic.id } }));
                notifySameIdentityOtherRooms(client, room, { kind: "chat", topicId: topic.id, user: user.name, clientId: client.officeClientId, text: chat.text });
             wechatOffice.notifyEdit({
               roomId: room.id,
                excludeIdentityIds: [],
               roomName: room.name,
               author: user.name,
               position: latest?.topicId === topic.id ? `${String.fromCharCode(65 + Number(latest.column))}${Number(latest.row) - 1}` : "聊天",
               content: chat.text,
               page: `pages/office/office?roomId=${encodeURIComponent(room.id)}&topicId=${encodeURIComponent(topic.id)}`
             }).catch((error) => console.warn("微信聊天订阅消息发送失败", error.message));
           }
        });
      } catch (error) {
        console.error("房间数据持久化失败", error);
        client.send(JSON.stringify({ type: "office:save-error", requestId: message.requestId, message: "房间保存失败，请检查服务端存储" }));
      }
    });
    client.on("close", () => {
      removeClient(roomId, client);
      const roster = listOnlineUsers(room);
      if (room.clients.size) broadcast(room, { type: "presence", count: roster.length, members: roster });
    });
  });

  function notifySameIdentityOtherRooms(sourceClient, room, message) {
    if (!sourceClient.officeClientId) return;
    officeMembers.listRoomMemberKeys(room.id).then((members) => {
      for (const peer of connectedClients) {
        if (peer === sourceClient || peer.readyState !== 1 || peer.officeRoomId === room.id) continue;
        const sameIdentity = peer.officeClientId === sourceClient.officeClientId;
        const memberIdentity = members?.has(peer.officeUserId);
        if (!sameIdentity && !memberIdentity) continue;
        peer.send(JSON.stringify({ type: "room:activity", roomId: room.id, roomName: room.name, ...message }));
      }
    }).catch(() => {});
  }
}

module.exports = { attachOfficeWebSocket };
