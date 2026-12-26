<script setup>
defineProps({
  saveState: { type: String, default: "已同步" },
  hideMode: { type: Boolean, default: false },
  hideSelectionCount: { type: Number, default: 0 },
  eyeActionLabel: { type: String, default: "隐藏已选择单元格" },
  eyeActionIcon: { type: String, default: "⊘" },
  notificationButtonText: { type: String, default: "开启通知" },
  onlineCount: { type: Number, default: null },
  displayedOnlineMembers: { type: Array, default: () => [] },
  roomListCollapsed: { type: Boolean, default: true }
});

defineEmits([
  "clear-sheet",
  "import-file",
  "toggle-hide-mode",
  "toggle-eye-visibility",
  "locate-latest",
  "configure-notifications",
  "toggle-room-list"
]);
</script>

<template>
  <div class="sheet-toolbar">
    <div class="sheet-tab"><span class="sheet-tab-icon">▦</span> 工作表</div>
    <div class="sheet-actions">
      <button type="button" class="sheet-clear-button" @click="$emit('clear-sheet')">初始化</button>
      <button type="button" @click="$emit('import-file')">导入 Excel</button>
    </div>
    <span class="sheet-save-state">{{ saveState }}</span>
    <div class="sheet-toolbar-right">
      <el-dropdown class="office-mobile-actions" trigger="click">
        <button type="button" class="office-mobile-menu-button" aria-label="打开工作表操作菜单">☰</button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item @click="$emit('clear-sheet')">初始化当前页面</el-dropdown-item>
            <el-dropdown-item @click="$emit('toggle-hide-mode')">{{ hideMode ? '取消选择隐藏单元格' : '选择隐藏单元格' }}</el-dropdown-item>
            <el-dropdown-item @click="$emit('toggle-eye-visibility')">{{ hideSelectionCount ? eyeActionLabel : '隐藏/恢复图片' }}</el-dropdown-item>
            <el-dropdown-item @click="$emit('locate-latest')">定位最新编辑</el-dropdown-item>
            <el-dropdown-item @click="$emit('configure-notifications')">{{ notificationButtonText }}</el-dropdown-item>
            <el-dropdown-item @click="$emit('toggle-room-list')">{{ roomListCollapsed ? '展开房间列表' : '收起房间列表' }}</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
      <button type="button" class="office-notification-button" :class="{ 'is-active': hideMode }" @click="$emit('toggle-hide-mode')">{{ hideMode ? '取消选择' : '选择隐藏单元格' }}</button>
      <button type="button" class="office-eye-button" :title="hideSelectionCount ? eyeActionLabel : '请先选择单元格'" :aria-label="hideSelectionCount ? eyeActionLabel : '请先选择单元格'" @click="$emit('toggle-eye-visibility')">{{ hideSelectionCount ? eyeActionIcon : '⊘' }}</button>
      <button type="button" class="office-notification-button" @click="$emit('locate-latest')">定位最新编辑</button>
      <button type="button" class="office-notification-button" @click="$emit('configure-notifications')">{{ notificationButtonText }}</button>
      <el-popover placement="bottom-end" trigger="click" :width="280">
        <template #reference>
          <button type="button" class="office-online-count" aria-label="查看当前房间在线人员">在线{{ onlineCount === null ? '—' : onlineCount }}人</button>
        </template>
        <div class="office-presence-list">
          <strong>当前房间在线人员</strong>
          <p v-if="onlineCount === null">连接中，在线状态暂不可用</p>
          <p v-else-if="!displayedOnlineMembers.length">暂无在线人员详情</p>
          <ul v-else>
            <li v-for="(member, index) in displayedOnlineMembers" :key="member.clientId || index">
              <span>{{ member.label }}</span>
              <small>{{ member.deviceLabel }}</small>
            </li>
          </ul>
        </div>
      </el-popover>
    </div>
  </div>
</template>
