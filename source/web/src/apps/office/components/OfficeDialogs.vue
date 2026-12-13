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
  passwordDialogVisible: Boolean,
  passwordLoading: Boolean,
  passwordForm: { type: Object, required: true }
});

defineEmits([
  "update:room-dialog-visible",
  "update:room-name",
  "update:room-password-input",
  "room-dialog-closed",
  "update:image-preview-url",
  "update:office-login-visible",
  "update:office-login-form",
  "update:room-password-dialog-visible",
  "update:room-password-form",
  "update:password-dialog-visible",
  "update:password-form",
  "cancel-room",
  "submit-room",
  "submit-office-login",
  "submit-room-password-change",
  "submit-password"
]);
</script>

<template>
  <div class="office-dialogs">
    <el-dialog :model-value="roomDialogVisible" @update:model-value="$emit('update:room-dialog-visible', $event)" @closed="$emit('room-dialog-closed')" :title="roomDialogMode === 'create' ? '新建聊天房间' : roomDialogMode === 'search' ? '搜索房间' : '进入聊天房间'" width="min(92vw, 380px)" :show-close="!roomActionLoading" :close-on-click-modal="!roomActionLoading" :close-on-press-escape="!roomActionLoading">
    <el-form label-position="top" @submit.prevent>
      <el-form-item v-if="roomDialogMode !== 'enter'" label="房间名称">
        <el-input :model-value="roomName" maxlength="80" :disabled="roomActionLoading" @update:model-value="$emit('update:room-name', $event)" @keyup.enter="$emit('submit-room')" />
      </el-form-item>
      <p v-if="roomDialogMode === 'enter' && pendingRoom">{{ pendingRoom.name }}</p>
      <el-form-item v-if="roomDialogMode !== 'search'" label="房间密码">
        <el-input :model-value="roomPasswordInput" type="password" show-password :disabled="roomActionLoading" @update:model-value="$emit('update:room-password-input', $event)" @keyup.enter="$emit('submit-room')" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="roomActionLoading" @click="$emit('cancel-room')">取消</el-button>
      <el-button type="primary" :loading="roomActionLoading" @click="$emit('submit-room')">{{ roomDialogMode === 'create' ? '创建' : roomDialogMode === 'search' ? '搜索' : '进入' }}</el-button>
    </template>
    </el-dialog>
    <el-dialog :model-value="Boolean(imagePreviewUrl)" title="图片预览" width="min(92vw, 900px)" @update:model-value="$emit('update:image-preview-url', $event ? imagePreviewUrl : '')">
      <img v-if="imagePreviewUrl" class="office-image-preview" :src="imagePreviewUrl" alt="粘贴图片预览">
    </el-dialog>
    <el-dialog :model-value="officeLoginVisible" title="登录 Office" width="min(92vw, 380px)" :close-on-click-modal="!officeLoginLoading" @update:model-value="$emit('update:office-login-visible', $event)">
    <el-form label-position="top" @submit.prevent="$emit('submit-office-login')">
      <el-form-item label="用户名"><el-input v-model="officeLoginForm.username" autocomplete="username" :disabled="officeLoginLoading" /></el-form-item>
      <el-form-item label="密码"><el-input v-model="officeLoginForm.password" type="password" show-password autocomplete="current-password" :disabled="officeLoginLoading" @keyup.enter="$emit('submit-office-login')" /></el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="officeLoginLoading" @click="$emit('update:office-login-visible', false)">取消</el-button>
      <el-button type="primary" :loading="officeLoginLoading" @click="$emit('submit-office-login')">登录</el-button>
    </template>
    </el-dialog>
    <el-dialog :model-value="roomPasswordDialogVisible" title="修改房间密码" width="min(92vw, 380px)" :close-on-click-modal="!roomPasswordLoading" @update:model-value="$emit('update:room-password-dialog-visible', $event)">
    <el-form label-position="top" @submit.prevent="$emit('submit-room-password-change')">
      <el-form-item label="旧密码"><el-input v-model="roomPasswordForm.currentPassword" type="password" show-password autocomplete="current-password" :disabled="roomPasswordLoading" /></el-form-item>
      <el-form-item label="新密码"><el-input v-model="roomPasswordForm.newPassword" type="password" show-password autocomplete="new-password" :disabled="roomPasswordLoading" @keyup.enter="$emit('submit-room-password-change')" /></el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="roomPasswordLoading" @click="$emit('update:room-password-dialog-visible', false)">取消</el-button>
      <el-button type="primary" :loading="roomPasswordLoading" @click="$emit('submit-room-password-change')">确认修改</el-button>
    </template>
    </el-dialog>
    <el-dialog :model-value="passwordDialogVisible" title="修改密码" width="min(92vw, 420px)" @update:model-value="$emit('update:password-dialog-visible', $event)">
    <el-form label-position="top" @submit.prevent="$emit('submit-password')">
      <el-form-item label="当前密码"><el-input v-model="passwordForm.currentPassword" type="password" show-password /></el-form-item>
      <el-form-item label="新密码"><el-input v-model="passwordForm.newPassword" type="password" show-password /></el-form-item>
      <el-form-item label="确认新密码"><el-input v-model="passwordForm.confirmPassword" type="password" show-password @keyup.enter="$emit('submit-password')" /></el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="$emit('update:password-dialog-visible', false)">取消</el-button>
      <el-button type="primary" :loading="passwordLoading" @click="$emit('submit-password')">确认修改</el-button>
    </template>
    </el-dialog>
  </div>
</template>
