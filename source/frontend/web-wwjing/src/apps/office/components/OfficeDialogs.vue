<script setup>
defineProps({
  imagePreviewUrl: { type: String, default: "" },
  roomPasswordDialogVisible: Boolean,
  roomPasswordLoading: Boolean,
  roomPasswordForm: { type: Object, required: true },
});

defineEmits([
  "update:image-preview-url",
  "update:room-password-dialog-visible",
  "submit-room-password-change",
]);
</script>

<template>
  <div class="office-dialogs">
    <el-dialog :model-value="Boolean(imagePreviewUrl)" title="Image Preview" width="min(92vw, 900px)" @update:model-value="$emit('update:image-preview-url', $event ? imagePreviewUrl : '')">
      <img v-if="imagePreviewUrl" class="office-image-preview" :src="imagePreviewUrl" alt="Pasted Image Preview">
    </el-dialog>
    <el-dialog :model-value="roomPasswordDialogVisible" title="Change Room Password" width="min(92vw, 380px)" :close-on-click-modal="!roomPasswordLoading" @update:model-value="$emit('update:room-password-dialog-visible', $event)">
    <el-form label-position="top" @submit.prevent="$emit('submit-room-password-change')">
      <el-form-item label="Old Password"><el-input v-model="roomPasswordForm.currentPassword" type="password" show-password autocomplete="current-password" :disabled="roomPasswordLoading" /></el-form-item>
      <el-form-item label="New Password"><el-input v-model="roomPasswordForm.newPassword" type="password" show-password autocomplete="new-password" :disabled="roomPasswordLoading" @keyup.enter="$emit('submit-room-password-change')" /></el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="roomPasswordLoading" @click="$emit('update:room-password-dialog-visible', false)">Cancel</el-button>
      <el-button type="primary" :loading="roomPasswordLoading" @click="$emit('submit-room-password-change')">Confirm Change</el-button>
    </template>
    </el-dialog>
  </div>
</template>
