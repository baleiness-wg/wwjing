<script setup>
defineProps({ identityReady: Boolean, identityError: String, loading: Boolean });
defineEmits(["retry", "search", "create"]);
</script>

<template>
  <div v-if="!identityReady" class="office-empty-room">
    <h2>加载中</h2>
    <p>{{ identityError || '正在验证身份…' }}</p>
    <button v-if="identityError" type="button" @click="$emit('retry')">重试</button>
  </div>
  <div v-else class="office-empty-room">
    <h2>加入或创建房间</h2>
    <p>搜索房间名称并输入密码，或创建新房间。</p>
    <div class="office-empty-actions">
      <button type="button" :disabled="loading" @click="$emit('search')">搜索房间</button>
      <button type="button" :disabled="loading" @click="$emit('create')">＋ 创建房间</button>
    </div>
  </div>
</template>
