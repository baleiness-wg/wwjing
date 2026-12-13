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
      <strong>我的房间</strong>
      <span>
        <button type="button" title="搜索房间" aria-label="搜索房间" :disabled="roomActionLoading" @click="$emit('search')">⌕</button>
        <button type="button" title="新建房间" :disabled="roomActionLoading" @click="$emit('create')">＋</button>
        <button type="button" class="room-collapse-button" title="收起房间列表" aria-label="收起房间列表" @click="$emit('update:roomListCollapsed', true)">‹</button>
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
            <el-dropdown-item @click="$emit('forget', room)">从列表移除</el-dropdown-item>
            <el-dropdown-item @click="$emit('rename', room)">修改房间名</el-dropdown-item>
            <el-dropdown-item @click="$emit('change-password', room)">修改密码</el-dropdown-item>
            <el-dropdown-item divided @click="$emit('delete', room)">删除房间</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>
  </aside>
  <button v-else type="button" class="office-room-expand" title="展开房间列表" aria-label="展开房间列表" @click="$emit('update:roomListCollapsed', false)">›</button>
</template>
