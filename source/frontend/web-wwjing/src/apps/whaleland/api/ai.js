import { request } from "../../../shared/api/http.js";
import { whalelandUrl } from "../../../shared/api/services.js";

// 后端统一返回 { code, data, msg } 信封，这里统一取 data。
export function chatWithDirectory(context, message, history = []) {
  return request(whalelandUrl("/api/ai/chat"), {
    method: "POST",
    body: JSON.stringify({ context, message, history })
  }).then((response) => response && response.data !== undefined ? response.data : response);
}
