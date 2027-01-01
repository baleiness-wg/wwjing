import { useOfficeSession } from "./useOfficeSession.js";

// 处理服务端推送的工作表、图片和隐藏状态变更。
export function useOfficeRealtimeSheets({
  session = useOfficeSession(),
  selectTopic, notifyOffice, applyCellAuthor, clearCellAuthor,
  applyLocalImageWidths, notifySnapshotUpdate
} = {}) {
  const { topics, activeTopicId, columnWidths, rowHeights, hideSelection } = session.sheet;
  const { drafts, pendingLocalValues, unreadCells, saveState, cellLocks, lockOwners } = session.collab;
  const { currentDisplayName, isOwnEdit } = session.identity;
  const { failures } = session;

  function handleRealtimeSheetMessage(message) {
    switch (message.type) {
      case "topic:created":
        topics.value.push(message.topic);
        selectTopic(message.topic);
        if (message.user !== currentDisplayName.value) notifyOffice({ user: message.user }, `新建了话题“${message.topic.name}”`);
        break;
      case "image:added": {
        const topic = topics.value.find((item) => item.id === message.topicId);
        if (!topic || !message.image) break;
        topic.images ||= [];
        const isNewImage = !topic.images.some((image) => image.id === message.image.id);
        if (isNewImage) topic.images.push(message.image);
        applyCellAuthor(topic, message.author);
        const author = message.author || {};
        if (isNewImage && author.key && !isOwnEdit(author.clientId, author.name)) {
          notifyOffice({ user: author.name, clientId: author.clientId, topicId: message.topicId, row: message.image.row, column: message.image.column }, "粘贴了图片");
          unreadCells.value[`${message.topicId}:${author.key}`] = true;
        }
        applyLocalImageWidths();
        break;
      }
      case "image:removed":
      case "image:error": {
        const topicId = message.type === "image:error" ? activeTopicId.value : message.topicId;
        const topic = topics.value.find((item) => item.id === topicId);
        const index = topic?.images?.findIndex((image) => image.id === message.id) ?? -1;
        if (topic && index >= 0) topic.images.splice(index, 1);
        if (message.type === "image:removed" && message.clearAuthor) clearCellAuthor(topic, message.authorKey);
        if (message.type === "image:error") {
          failures.report({ level: "warning", code: "image.save-failed", message: message.msg || "图片保存失败" });
        }
        break;
      }
      case "sheet:initialized":
      case "sheet:replaced": {
        const topicIndex = topics.value.findIndex((item) => item.id === message.topic.id);
        if (topicIndex >= 0) topics.value[topicIndex] = message.topic;
        if (message.columnWidths) columnWidths.value = message.columnWidths;
        if (message.type === "sheet:initialized") {
          if (message.topic.cellStyles) delete message.topic.cellStyles;
          if (message.topic.imported) delete message.topic.imported;
          if (message.topic.rowHeights) rowHeights.value = message.topic.rowHeights;
        } else if (message.rowHeights) rowHeights.value = message.rowHeights;
        for (const data of [drafts, pendingLocalValues, unreadCells.value]) {
          Object.keys(data).filter((key) => key.startsWith(`${message.topic.id}:`)).forEach((key) => delete data[key]);
        }
        if (message.topic.id === activeTopicId.value) selectTopic(message.topic);
        notifySnapshotUpdate({ topics: topics.value, revision: message.revision }, true);
        saveState.value = "已同步";
        break;
      }
      case "user:renamed":
        for (const topic of topics.value) {
          for (const [key, author] of Object.entries(topic.cellAuthors || {})) {
            if ((message.clientId && topic.cellAuthorIds?.[key] === message.clientId) || (!topic.cellAuthorIds?.[key] && author === message.oldName)) {
              topic.cellAuthors[key] = message.name;
              if (message.clientId) (topic.cellAuthorIds ||= {})[key] = message.newClientId || message.clientId;
            }
          }
        }
        // 锁只改展示名，归属仍是同一个身份 ID。
        for (const [key, holder] of Object.entries(cellLocks.value)) {
          const ownerId = lockOwners.value[key];
          if ((message.clientId && ownerId === message.clientId) || (!ownerId && holder === message.oldName)) {
            cellLocks.value[key] = message.name;
          }
        }
        break;
      case "topic:renamed": {
        const topic = topics.value.find((item) => item.id === message.topicId);
        if (topic) topic.name = message.name;
        break;
      }
      case "topic:deleted": {
        const deletedIndex = topics.value.findIndex((item) => item.id === message.topicId);
        if (deletedIndex >= 0) topics.value.splice(deletedIndex, 1);
        if (activeTopicId.value === message.topicId) selectTopic(topics.value[0]);
        break;
      }
      case "topic:delete-rejected":
        failures.report({ level: "warning", code: "sheet.topic-delete-rejected", message: message.msg || "页面删除失败" });
        break;
      case "cells:hidden": {
        const topic = topics.value.find((item) => item.id === message.topicId);
        if (topic) {
          topic.hiddenCells ||= {};
          (message.cells || []).forEach((cell) => {
            const key = `${cell.row}:${cell.column}`;
            if (message.hidden === false) delete topic.hiddenCells[key];
            else topic.hiddenCells[key] = true;
          });
        }
        break;
      }
      case "cells:selection":
        if (message.topicId === activeTopicId.value) {
          Object.keys(hideSelection).forEach((key) => delete hideSelection[key]);
          (message.cells || []).forEach((cell) => { hideSelection[`${cell.row}:${cell.column}`] = true; });
        }
        break;
      default:
        return false;
    }
    return true;
  }

  return { handleRealtimeSheetMessage };
}
