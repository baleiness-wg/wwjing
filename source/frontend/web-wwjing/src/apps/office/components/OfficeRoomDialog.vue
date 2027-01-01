<script setup>
defineProps({
  visible: Boolean,
  mode: { type: String, default: "enter" },
  loading: Boolean,
  name: { type: String, default: "" },
  pendingRoom: { type: Object, default: null },
  password: { type: String, default: "" }
});
defineEmits(["update:visible", "update:name", "update:password", "closed", "cancel", "submit"]);
</script>

<template>
  <el-dialog :model-value="visible" @update:model-value="$emit('update:visible', $event)" @closed="$emit('closed')" :title="mode === 'create' ? 'Create Chat Room' : mode === 'search' ? 'Search Room' : 'Enter Chat Room'" width="min(92vw, 380px)" :show-close="!loading" :close-on-click-modal="!loading" :close-on-press-escape="!loading">
    <el-form label-position="top" @submit.prevent>
      <el-form-item v-if="mode !== 'enter'" label="Room Name">
        <el-input :model-value="name" maxlength="80" :disabled="loading" @update:model-value="$emit('update:name', $event)" @keyup.enter="$emit('submit')" />
      </el-form-item>
      <p v-if="mode === 'enter' && pendingRoom">{{ pendingRoom.name }}</p>
      <el-form-item v-if="mode !== 'search'" label="Room Password">
        <el-input :model-value="password" type="password" show-password :disabled="loading" @update:model-value="$emit('update:password', $event)" @keyup.enter="$emit('submit')" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="loading" @click="$emit('cancel')">Cancel</el-button>
      <el-button type="primary" :loading="loading" @click="$emit('submit')">{{ mode === 'create' ? 'Create' : mode === 'search' ? 'Search' : 'Enter' }}</el-button>
    </template>
  </el-dialog>
</template>
