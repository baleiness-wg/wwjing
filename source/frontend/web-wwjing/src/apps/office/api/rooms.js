import { officeUrl } from '../../../shared/api/services.js';

export function searchRoom(name, headers, signal) {
  return fetch(officeUrl(`/api/office/rooms?name=${encodeURIComponent(name)}`), {
    cache: 'no-store',
    headers,
    signal
  });
}

export function listRooms(headers) {
  return fetch(officeUrl('/api/office/rooms/mine'), {
    cache: 'no-store',
    headers
  });
}

export function createRoom(data, headers) {
  return fetch(officeUrl('/api/office/rooms'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data)
  });
}

export function updateRoomName(roomId, data, headers) {
  return fetch(officeUrl(`/api/office/rooms/${encodeURIComponent(roomId)}/name`), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data)
  });
}

export function updateRoomPassword(roomId, data, headers) {
  return fetch(officeUrl(`/api/office/rooms/${encodeURIComponent(roomId)}/password`), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data)
  });
}

export function deleteRoom(roomId, headers) {
  return fetch(officeUrl(`/api/office/rooms/${encodeURIComponent(roomId)}`), {
    method: 'DELETE',
    headers
  });
}
