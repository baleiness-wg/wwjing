<script setup>
defineProps({
  roomName: String,
  title: String,
  connectionText: String,
  displayName: String,
  loggedIn: Boolean,
  loading: Boolean
});

defineEmits(["rename-guest", "login", "logout"]);
</script>

<template>
  <header class="office-titlebar">
    <span class="office-app-icon">X</span>
    <strong>{{ roomName }}</strong>
    <span class="office-save">{{ title }}</span>
    <span class="office-online"><span class="presence-dot"></span>{{ connectionText }}</span>
    <el-dropdown trigger="click">
      <button type="button" class="office-user" :disabled="loading">{{ displayName }}⌄</button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item v-if="!loggedIn" @click="$emit('rename-guest')">修改游客昵称</el-dropdown-item>
          <el-dropdown-item v-if="!loggedIn" @click="$emit('login')">登录</el-dropdown-item>
          <el-dropdown-item v-else @click="$emit('logout')">退出登录</el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </header>
</template>
