import { request } from "../../../shared/api/http.js";
import { authUrl } from "../../../shared/api/services.js";

export function register(payload) {
  return request(authUrl("/api/register"), {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function login(payload) {
  return request(authUrl("/api/login"), {
    method: "POST",
    body: JSON.stringify(payload)
  }).then(response => response.data || response);
}

export function changePassword(payload) {
  return request(authUrl("/api/password"), {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

// 后端统一返回 { code, data, msg } 信封，这里统一取 data。
function unwrap(promise) {
  return promise.then((response) => response && response.data !== undefined ? response.data : response);
}

export function getProfile() {
  return unwrap(request(authUrl("/api/user-profile")));
}

export function updateProfile(payload) {
  return unwrap(request(authUrl("/api/user-profile"), {
    method: "PATCH",
    body: JSON.stringify(payload)
  }));
}
