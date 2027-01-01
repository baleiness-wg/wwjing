import { request } from "../../../shared/api/http.js";
import { whalelandUrl } from "../../../shared/api/services.js";

// 后端统一返回 { code, data, msg } 信封，这里统一取 data。
function unwrap(promise) {
  return promise.then((response) => response && response.data !== undefined ? response.data : response);
}

export function getTransferContent() {
  return unwrap(request(whalelandUrl("/api/transfer/content")));
}

export function saveTransferText(text) {
  return unwrap(request(whalelandUrl("/api/transfer/content/text"), {
    method: "POST",
    body: JSON.stringify({ text })
  }));
}

export function uploadTransferFile(file) {
  const body = new FormData();
  body.append("file", file);
  return unwrap(request(whalelandUrl("/api/transfer/content/file"), {
    method: "POST",
    body,
    headers: {}
  }));
}

export async function downloadTransferFile() {
  const response = await fetch(whalelandUrl("/api/transfer/content/file"), {
    headers: { Authorization: localStorage.getItem("wwjing_token") || "" }
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.msg || error.message || "下载失败");
  }
  return response;
}
