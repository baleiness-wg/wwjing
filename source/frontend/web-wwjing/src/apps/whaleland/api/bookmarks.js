import { request } from "../../../shared/api/http.js";
import { whalelandUrl } from "../../../shared/api/services.js";

const baseUrl = whalelandUrl("/api/bookmarks");

// 后端统一返回 { code, data, msg } 信封，这里统一取 data；没有 data 的响应（如 204）原样返回。
function unwrap(promise) {
  return promise.then((response) => response && response.data !== undefined ? response.data : response);
}

export function getBookmarkFolders() {
  return unwrap(request(`${baseUrl}/folders`));
}

export function createBookmarkFolder(data) {
  return unwrap(request(`${baseUrl}/folders`, {
    method: "POST",
    body: JSON.stringify(data)
  }));
}

export function updateBookmarkFolder(id, data) {
  return unwrap(request(`${baseUrl}/folders/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data)
  }));
}

export function deleteBookmarkFolder(id) {
  return unwrap(request(`${baseUrl}/folders/${id}`, { method: "DELETE" }));
}

export function shareBookmarkFolder(id, username) {
  return unwrap(request(`${baseUrl}/folders/${id}/shares`, { method: "POST", body: JSON.stringify({ username }) }));
}

export function getBookmarkFolderShares(id) {
  return unwrap(request(`${baseUrl}/folders/${id}/shares`));
}

export function removeBookmarkFolderShare(id, userId) {
  return unwrap(request(`${baseUrl}/folders/${id}/shares/${userId}`, { method: "DELETE" }));
}

export function getBookmarkItems(filters = {}) {
  const query = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (Array.isArray(value)) {
      if (value.length) query.set(key, value.join(","));
    } else if (value !== undefined && value !== null && value !== "") query.set(key, value);
  });
  const queryString = query.toString();
  return unwrap(request(`${baseUrl}/items${queryString ? `?${queryString}` : ""}`));
}

export async function getAllBookmarkItems(filters = {}) {
  const pageSize = 100;
  const all = [];
  let page = 1;
  let totalPages = 1;
  do {
    const result = await getBookmarkItems({ ...filters, page, pageSize });
    all.push(...(result.items || []));
    totalPages = Number(result.totalPages || Math.ceil((result.total || 0) / pageSize) || 1);
    page += 1;
  } while (page <= totalPages);
  return { items: all, total: all.length, page: 1, pageSize: all.length };
}

export function detectBookmarkMetadata(sourceUrl) {
  return unwrap(request(`${baseUrl}/metadata`, {
    method: "POST",
    body: JSON.stringify({ sourceUrl })
  }));
}

export function createBookmarkItem(data) {
  return unwrap(request(`${baseUrl}/items`, {
    method: "POST",
    body: JSON.stringify(data)
  }));
}

export function updateBookmarkItem(id, data) {
  return unwrap(request(`${baseUrl}/items/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data)
  }));
}

export function getBookmarkItem(id) {
  return unwrap(request(`${baseUrl}/items/${id}`));
}

export function pinBookmarkItem(id, folderId, pinned) {
  return unwrap(request(`${baseUrl}/items/${id}/pin`, {
    method: "PATCH",
    body: JSON.stringify({ folderId, pinned })
  }));
}

export function uploadBookmarkImage(id, file) {
  const form = new FormData();
  form.append("image", file);
  return unwrap(request(`${baseUrl}/items/${id}/images`, { method: "POST", body: form }));
}

export function deleteBookmarkItem(id) {
  return unwrap(request(`${baseUrl}/items/${id}`, { method: "DELETE" }));
}

export function getRandomBookmark(folderId = "", folderIds = [], uncategorized = false) {
  const query = new URLSearchParams();
  if (uncategorized) query.set("uncategorized", "true");
  if (folderIds.length) query.set("folderIds", folderIds.join(","));
  else if (folderId) {
    query.set("folderId", folderId);
  }
  return unwrap(request(`${baseUrl}/random?${query.toString()}`));
}
