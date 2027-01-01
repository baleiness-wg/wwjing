const pool = require("../../../db/index.js");
const BookmarkError = require("./bookmark-errors");

async function random(userId, input = {}) {
  const parameters = [userId];
  const conditions = [`(item.user_id = $1 OR EXISTS (SELECT 1 FROM wj_bookmark_item_folder link WHERE link.item_id = item.id AND link.folder_id IN (
    WITH RECURSIVE visible_folders AS (
       SELECT id FROM wj_bookmark_folder WHERE user_id = $1
      UNION
       SELECT folder_id FROM wj_bookmark_folder_share WHERE user_id = $1
      UNION
      SELECT child.id FROM wj_bookmark_folder child JOIN visible_folders parent ON child.parent_id = parent.id
    ) SELECT id FROM visible_folders
  )) OR item.folder_id IN (
    WITH RECURSIVE visible_folders AS (
       SELECT id FROM wj_bookmark_folder WHERE user_id = $1
       UNION SELECT folder_id FROM wj_bookmark_folder_share WHERE user_id = $1
       UNION SELECT child.id FROM wj_bookmark_folder child JOIN visible_folders parent ON child.parent_id = parent.id
    ) SELECT id FROM visible_folders))`];

  if (input.folderIds) {
    const rawIds = Array.isArray(input.folderIds)
      ? input.folderIds
      : String(input.folderIds).split(",").map((s) => s.trim()).filter(Boolean);
    if (rawIds.length > 0) {
      parameters.push(rawIds);
      conditions.push(`(EXISTS (SELECT 1 FROM wj_bookmark_item_folder link WHERE link.item_id = item.id AND link.folder_id IN (WITH RECURSIVE selected AS (
        SELECT id FROM wj_bookmark_folder WHERE id = ANY($${parameters.length}::varchar[])
        UNION ALL SELECT child.id FROM wj_bookmark_folder child JOIN selected parent ON child.parent_id = parent.id
      ) SELECT id FROM selected)) OR item.folder_id IN (WITH RECURSIVE selected AS (
        SELECT id FROM wj_bookmark_folder WHERE id = ANY($${parameters.length}::varchar[])
        UNION ALL SELECT child.id FROM wj_bookmark_folder child JOIN selected parent ON child.parent_id = parent.id
      ) SELECT id FROM selected))`);
    }
  } else if (input.folderId) {
    parameters.push(input.folderId);
    conditions.push(`(EXISTS (SELECT 1 FROM wj_bookmark_item_folder link WHERE link.item_id = item.id AND link.folder_id = $${parameters.length}) OR item.folder_id = $${parameters.length})`);
  }
  if (input.uncategorized === true || input.uncategorized === "true") {
    conditions.push("item.folder_id IS NULL AND NOT EXISTS (SELECT 1 FROM wj_bookmark_item_folder link WHERE link.item_id = item.id)");
  }
  const result = await pool.query(
     `SELECT item.id, item.folder_id AS "folderId", COALESCE((SELECT array_agg(link.folder_id) FROM wj_bookmark_item_folder link WHERE link.item_id = item.id), ARRAY[]::varchar[]) AS "folderIds", item.title, item.description,
      item.images, item.images->>0 AS "coverUrl", item.source_url AS "sourceUrl", item.source_host AS "sourceHost"
     FROM wj_bookmark_item item WHERE ${conditions.join(" AND ")} ORDER BY RANDOM() LIMIT 1`,
    parameters
  );
  return result.rows[0] || null;
}

module.exports = { random };
