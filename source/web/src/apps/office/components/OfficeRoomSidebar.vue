<script setup>
defineProps({
  rooms: { type: Array, default: () => [] },
  activeRoomId: { type: String, default: "" },
  pendingRoomId: { type: String, default: "" },
  roomUnreadCounts: { type: Object, default: () => ({}) },
  roomListCollapsed: { type: Boolean, default: true },
  roomActionLoading: { type: Boolean, default: false }
});

defineEmits(["update:roomListCollapsed", "search", "create", "enter", "forget", "rename", "change-password", "delete"]);
</script>

<template>
  <aside v-if="!roomListCollapsed" class="office-room-list">
    <div class="office-room-head">
      <strong>My Room</strong>
      <span>
        <button type="button" title="Search" aria-label="Search" :disabled="roomActionLoading" @click="$emit('search')">⌕</button>
        <button type="button" title="New" :disabled="roomActionLoading" @click="$emit('create')">＋</button>
        <button type="button" class="room-collapse-button" title="Collapse" aria-label="Collapse" @click="$emit('update:roomListCollapsed', true)">‹</button>
      </span>
    </div>
    <div v-for="room in rooms" :key="room.id" class="office-room-row">
      <button type="button" class="office-room-item" :class="{ 'is-active': room.id === activeRoomId || room.id === pendingRoomId }" @click="$emit('enter', room)">
        <span class="office-room-name">{{ room.name }}<small>{{ room.protected ? '🔒' : '' }}</small></span>
        <strong v-if="roomUnreadCounts[room.id]" class="office-room-unread">{{ roomUnreadCounts[room.id] > 99 ? '99+' : roomUnreadCounts[room.id] }}</strong>
      </button>
      <el-dropdown trigger="click">
        <button type="button" class="office-room-more">⋯</button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item @click="$emit('forget', room)">Remove Room</el-dropdown-item>
            <el-dropdown-item @click="$emit('rename', room)">Change Name</el-dropdown-item>
            <el-dropdown-item @click="$emit('change-password', room)">Change Password</el-dropdown-item>
            <el-dropdown-item divided @click="$emit('delete', room)">Delete Room</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>
  </aside>
  <button v-else type="button" class="office-room-expand" title="Expand Room List" aria-label="Expand Room List" @click="$emit('update:roomListCollapsed', false)">›</button>
</template>
