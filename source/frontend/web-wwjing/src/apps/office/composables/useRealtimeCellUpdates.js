import { useOfficeSession } from "./useOfficeSession.js";

// 按修订号处理实时单元格更新，并保留本机尚未确认的草稿。
export function useRealtimeCellUpdates({
  session = useOfficeSession(),
  notifyOffice, fitColumnWidth, loadSnapshotForCurrentRoom, selectTopic
} = {}) {
  const { activeRoomId } = session.room;
  const { activeTopicId, topics } = session.sheet;
  const {
    editingCell, unreadCells, drafts, pendingLocalValues, lastOtherEdit,
    latestOtherEditByRoom, notifiedEdits, lastCellUpdateRevisions, rememberEdit
  } = session.collab;
  const { officeClientId, isOwnEdit } = session.identity;
  const { seq } = session.connection;

  function handleCellUpdated(message) {
    if (message.latestEdit?.topicId) {
      lastOtherEdit.value = { ...message.latestEdit, roomId: activeRoomId.value };
      latestOtherEditByRoom[activeRoomId.value] = lastOtherEdit.value;
    }
    const eventKey = `${message.row}:${message.column}`;
    const updateKey = `${message.topicId}:${eventKey}`;
    const wasNotified = message.editedAt && notifiedEdits.get(updateKey) === message.editedAt;
    const duplicateUpdate = Number.isFinite(message.revision)
      ? lastCellUpdateRevisions.get(updateKey) === message.revision
      : Boolean(wasNotified);
    const snapshotRevision = seq.revision;
    const staleRealtimeUpdate = Number.isFinite(message.revision) && Number.isFinite(snapshotRevision) && message.revision <= snapshotRevision;
    if (Number.isFinite(message.revision)) lastCellUpdateRevisions.set(updateKey, message.revision);
    if (message.editedAt) rememberEdit(message.topicId, eventKey, message.editedAt);
    else notifiedEdits.delete(updateKey);
    const shouldNotify = !message.suppressUnread && (message.source === "chat" || !staleRealtimeUpdate) &&
      !duplicateUpdate && !editingCell.value && !isOwnEdit(message.clientId, message.user);
    if (shouldNotify) {
      lastOtherEdit.value = { roomId: activeRoomId.value, topicId: message.topicId, row: message.row, column: message.column, editedAt: message.editedAt };
      latestOtherEditByRoom[activeRoomId.value] = lastOtherEdit.value;
      notifyOffice(message, "已完成编辑");
    }
    const topic = topics.value.find((item) => item.id === message.topicId);
    if (!topic) return;
    const localKey = `${message.topicId}:${message.row}:${message.column}`;
    if (message.clientId === officeClientId.value && Object.prototype.hasOwnProperty.call(pendingLocalValues, localKey) && (Object.prototype.hasOwnProperty.call(drafts, localKey) || pendingLocalValues[localKey] !== message.value)) return;
    topic.cells[message.row] ||= [];
    topic.cells[message.row][message.column] = message.value;
    if (shouldNotify) unreadCells.value[updateKey] = true;
    fitColumnWidth(message.column, false);
    topic.cellAuthors ||= {};
    topic.cellAuthorIds ||= {};
    if (String(message.value || "").trim()) topic.cellAuthors[eventKey] = message.user;
    else delete topic.cellAuthors[eventKey];
    if (message.clientId && String(message.value || "").trim()) topic.cellAuthorIds[eventKey] = message.clientId;
    else delete topic.cellAuthorIds[eventKey];
    topic.cellEditedAt ||= {};
    if (message.editedAt) topic.cellEditedAt[eventKey] = message.editedAt;
    else delete topic.cellEditedAt[eventKey];
    if (message.clientId === officeClientId.value && !Object.prototype.hasOwnProperty.call(drafts, localKey) && pendingLocalValues[localKey] === message.value && (!String(message.value ?? "").trim() || (message.user && message.editedAt))) delete pendingLocalValues[localKey];
    if (Number.isFinite(message.revision) && snapshotRevision !== null && message.revision > snapshotRevision + 1) loadSnapshotForCurrentRoom();
    else if (Number.isFinite(message.revision)) seq.revision = Math.max(snapshotRevision ?? 0, message.revision);
    if (topic.id === activeTopicId.value && editingCell.value !== localKey) selectTopic(topic);
  }

  return { handleCellUpdated };
}
