export const AUTH_SERVICE_URL = "https://baleine.top/auth";
export const OFFICE_SERVICE_URL = "https://baleine.top/api/office";

export function authUrl(path) {
  return `${AUTH_SERVICE_URL}${path}`;
}

export function officeUrl(path) {
  return `${OFFICE_SERVICE_URL}${path}`;
}

export function officeWebSocketUrl(path) {
  const url = new URL(`${OFFICE_SERVICE_URL}${path}`);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}
