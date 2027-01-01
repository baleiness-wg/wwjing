import { authUrl, officeUrl } from '../../../shared/api/services.js';

export function createGuest() {
  return fetch(officeUrl('/api/office/guest'), {
    method: 'POST',
    cache: 'no-store'
  });
}

export function verifyGuest(identity) {
  return fetch(officeUrl('/api/office/guest'), {
    cache: 'no-store',
    headers: {
      'X-Office-Guest-Id': identity.id,
      'X-Office-Guest-Credential': identity.credential
    }
  });
}

export function verifySession(token) {
  return fetch(officeUrl('/api/office/guest'), {
    cache: 'no-store',
    headers: { 'X-Office-Session': token }
  });
}

export function login(username, password) {
  return fetch(authUrl('/api/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
}

export function register(username, password) {
  return fetch(authUrl('/api/register'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
}

export function createSession(accessToken, identityHeaders) {
  const token = String(accessToken || '').trim();
  if (!token) {
    return Promise.reject(new Error('缺少 Auth Access Token'));
  }
  const authorization = token.startsWith('Bearer ') ? token : `Bearer ${token}`;

  return fetch(officeUrl('/api/office/session'), {
    method: 'POST',
    cache: 'no-store',
    headers: {
      ...identityHeaders,
      Authorization: authorization
    }
  });
}

export function logout(identityHeaders) {
  return fetch(officeUrl('/api/office/logout'), {
    method: 'POST',
    headers: identityHeaders
  });
}
