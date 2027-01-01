export const AUTH_SERVICE_URL = "/auth";
export const OFFICE_SERVICE_URL = "/wwj";
export const WHALELAND_SERVICE_URL = "/wwj";

export function authUrl(path) {
  return `${AUTH_SERVICE_URL}${path}`;
}

export function officeUrl(path) {
  return `${OFFICE_SERVICE_URL}${path}`;
}

export function whalelandUrl(path) {
  return `${WHALELAND_SERVICE_URL}${path}`;
}

export function officeWebSocketUrl(path) {
  const url = new URL(`${OFFICE_SERVICE_URL}${path}`, window.location.origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}
