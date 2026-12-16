<script setup>
defineProps({
  roomDialogVisible: Boolean,
  roomDialogMode: { type: String, default: "enter" },
  roomActionLoading: Boolean,
  roomName: { type: String, default: "" },
  pendingRoom: { type: Object, default: null },
  roomPasswordInput: { type: String, default: "" },
  imagePreviewUrl: { type: String, default: "" },
  officeLoginVisible: Boolean,
  officeLoginLoading: Boolean,
  officeLoginForm: { type: Object, required: true },
  roomPasswordDialogVisible: Boolean,
  roomPasswordLoading: Boolean,
  roomPasswordForm: { type: Object, required: true },
});

defineEmits([
  "update:room-dialog-visible",
  "update:room-name",
  "update:room-password-input",
  "room-dialog-closed",
  "update:image-preview-url",
  "update:office-login-visible",
  "update:room-password-dialog-visible",
  "cancel-room",
  "submit-room",
  "submit-office-login",
  "submit-room-password-change",
]);
</script>

<template>
  <div class="office-dialogs">
    <el-dialog :model-value="roomDialogVisible" @update:model-value="$emit('update:room-dialog-visible', $event)" @closed="$emit('room-dialog-closed')" :title="roomDialogMode === 'create' ? 'Create Chat Room' : roomDialogMode === 'search' ? 'Search Room' : 'Enter Chat Room'" width="min(92vw, 380px)" :show-close="!roomActionLoading" :close-on-click-modal="!roomActionLoading" :close-on-press-escape="!roomActionLoading">
    <el-form label-position="top" @submit.prevent>
      <el-form-item v-if="roomDialogMode !== 'enter'" label="Room Name">
        <el-input :model-value="roomName" maxlength="80" :disabled="roomActionLoading" @update:model-value="$emit('update:room-name', $event)" @keyup.enter="$emit('submit-room')" />
      </el-form-item>
      <p v-if="roomDialogMode === 'enter' && pendingRoom">{{ pendingRoom.name }}</p>
      <el-form-item v-if="roomDialogMode !== 'search'" label="Room Password">
        <el-input :model-value="roomPasswordInput" type="password" show-password :disabled="roomActionLoading" @update:model-value="$emit('update:room-password-input', $event)" @keyup.enter="$emit('submit-room')" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="roomActionLoading" @click="$emit('cancel-room')">Cancel</el-button>
      <el-button type="primary" :loading="roomActionLoading" @click="$emit('submit-room')">{{ roomDialogMode === 'create' ? 'Create' : roomDialogMode === 'search' ? 'Search' : 'Enter' }}</el-button>
    </template>
    </el-dialog>
    <el-dialog :model-value="Boolean(imagePreviewUrl)" title="Image Preview" width="min(92vw, 900px)" @update:model-value="$emit('update:image-preview-url', $event ? imagePreviewUrl : '')">
      <img v-if="imagePreviewUrl" class="office-image-preview" :src="imagePreviewUrl" alt="Pasted Image Preview">
    </el-dialog>
    <el-dialog :model-value="officeLoginVisible" title="Log in to Office" width="min(92vw, 380px)" :close-on-click-modal="!officeLoginLoading" @update:model-value="$emit('update:office-login-visible', $event)">
    <el-form label-position="top" @submit.prevent="$emit('submit-office-login')">
      <el-form-item label="Username"><el-input v-model="officeLoginForm.username" autocomplete="username" :disabled="officeLoginLoading" /></el-form-item>
      <el-form-item label="Password"><el-input v-model="officeLoginForm.password" type="password" show-password autocomplete="current-password" :disabled="officeLoginLoading" @keyup.enter="$emit('submit-office-login')" /></el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="officeLoginLoading" @click="$emit('update:office-login-visible', false)">Cancel</el-button>
      <el-button type="primary" :loading="officeLoginLoading" @click="$emit('submit-office-login')">Log in</el-button>
    </template>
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
