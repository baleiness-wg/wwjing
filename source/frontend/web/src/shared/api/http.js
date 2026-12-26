import { getAppContext } from "../utils/app-context.js";

export async function request(url, options = {}) {
  const headers = new Headers(options.headers);
  const token = localStorage.getItem("wwjing_token");

  if (token) headers.set("Authorization", token);
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(url, { ...options, headers });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));

    if (response.status === 401 && !window.location.pathname.endsWith("/login")) {
      localStorage.removeItem("wwjing_token");
      localStorage.removeItem("wwjing_user");
      const { appBasePath } = getAppContext();
      if (window.location.pathname !== appBasePath) window.location.replace(appBasePath);
    }

    const details = payload;
    const error = new Error(details.msg || "请求失败");
    error.status = response.status;
    error.code = details.errorCode || details.code;
    error.errorCode = details.errorCode;
    error.data = details.data;
    Object.assign(error, details);
    throw error;
  }

  if (response.status === 204) return null;
  return response.json();
}
