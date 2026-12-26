import { request } from "./http";
import { authUrl } from "./services.js";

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

export function getProfile() {
  return request(authUrl("/api/auth/user-profile"));
}

export function updateProfile(payload) {
  return request(authUrl("/api/auth/user-profile"), {
    method: "PATCH",
    body: JSON.stringify(payload)
  });
}
