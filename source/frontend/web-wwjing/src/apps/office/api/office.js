import { officeUrl, officeWebSocketUrl } from '../../../shared/api/services.js';

export function getImage(imageId, headers) {
  return fetch(officeUrl(`/api/office/image/${encodeURIComponent(imageId)}`), { headers });
}

export function uploadImage(formData) {
  return fetch(officeUrl('/api/office/image'), {
    method: 'POST',
    body: formData
  });
}

export function getSnapshot(headers) {
  return fetch(officeUrl('/api/office/snapshot'), { headers });
}

export function updateCell(data, headers) {
  return fetch(officeUrl('/api/office/cell'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data)
  });
}

export function updateLock(data, headers) {
  return fetch(officeUrl('/api/office/lock'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data)
  });
}

export function createOfficeSocket(query, protocols) {
  return new WebSocket(officeWebSocketUrl(`/api/office/ws?${query}`), protocols);
}
