// 将本地未确认编辑覆盖到服务端快照，避免旧快照覆盖正在输入的内容。
export function mergeSnapshotDrafts({ snapshot, topics, drafts, pendingLocalValues, failedCellSaves, clientId }) {
  for (const localKey of new Set([...Object.keys(pendingLocalValues), ...Object.keys(drafts)])) {
    const parts = localKey.split(":");
    const column = Number(parts.pop());
    const row = Number(parts.pop());
    const topicId = parts.join(":");
    const topic = snapshot.topics?.find((item) => item.id === topicId);
    if (!topic || !Array.isArray(topic.cells)) continue;
    const hasDraft = Object.prototype.hasOwnProperty.call(drafts, localKey);
    const value = hasDraft ? drafts[localKey] : pendingLocalValues[localKey];
    const key = `${row}:${column}`;
    const isPending = Object.prototype.hasOwnProperty.call(pendingLocalValues, localKey);
    const serverValue = topic.cells[row]?.[column];
    const serverConfirms = !hasDraft && String(serverValue ?? "") === String(value ?? "") &&
      (!String(value ?? "").trim() || (topic.cellAuthors?.[key] && topic.cellAuthorIds?.[key] === clientId));
    if (serverConfirms) {
      if (!failedCellSaves.has(localKey)) delete pendingLocalValues[localKey];
      continue;
    }
    topic.cells[row] ||= [];
    topic.cells[row][column] = value;
    if (isPending && !serverConfirms) {
      const localTopic = topics.find((item) => item.id === topicId);
      for (const field of ["cellAuthors", "cellAuthorIds", "cellEditedAt"]) {
        const localValue = localTopic?.[field]?.[key];
        if (localValue !== undefined) (topic[field] ||= {})[key] = localValue;
        else if (topic[field]) delete topic[field][key];
      }
    }
  }
}
