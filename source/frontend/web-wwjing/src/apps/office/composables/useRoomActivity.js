import { reactive } from "vue";
import { officeUrl } from "../../../shared/api/services.js";
import { useOfficeSession } from "./useOfficeSession.js";

export function useRoomActivity({ session = useOfficeSession(), notifyOtherRoom } = {}) {
  const { rooms, activeRoomId, roomHeaders } = session.room;
  const { officeIdentityReady } = session.identity;
  const markers = reactive({});
  let generation = 0;
  let inFlight = false;

  function invalidateRoomActivity() { generation += 1; }

  async function pollOtherRoomActivity() {
    if (!officeIdentityReady.value || !rooms.value.length || inFlight) return;
    const currentGeneration = generation;
    inFlight = true;
    try {
      await Promise.all(rooms.value
        .filter((room) => room.id !== activeRoomId.value && localStorage.getItem(`office_room_password:${room.id}`))
        .map(async (room) => {
          const password = localStorage.getItem(`office_room_password:${room.id}`);
          const response = await fetch(officeUrl("/api/office/snapshot"), { cache: "no-store", headers: roomHeaders(room.id, password) }).catch(() => null);
          if (!response?.ok) return;
          const snapshot = await response.json().catch(() => null);
          const latest = snapshot?.attributes?.office?.latestActivity || snapshot?.attributes?.office?.latestEdit;
          const activityAt = latest?.at || latest?.editedAt;
          if (!latest || !activityAt) return;
          const marker = `${latest.kind || "edit"}:${latest.topicId}:${latest.row ?? ""}:${latest.column ?? ""}:${activityAt}`;
          const previous = markers[room.id];
          markers[room.id] = marker;
          if (currentGeneration !== generation) return;
          if (previous && previous !== marker) {
            notifyOtherRoom({ roomId: room.id, roomName: room.name, topicId: latest.topicId, row: latest.row, column: latest.column, user: latest.user, clientId: latest.clientId, kind: latest.kind || "edit", text: latest.text });
          }
        }));
    } finally { inFlight = false; }
  }

  return { pollOtherRoomActivity, invalidateRoomActivity };
}
