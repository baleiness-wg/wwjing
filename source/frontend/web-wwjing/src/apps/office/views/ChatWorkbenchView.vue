<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import OfficeRoomSidebar from "../components/OfficeRoomSidebar.vue";
import OfficeSheetTabs from "../components/OfficeSheetTabs.vue";
import OfficeSheetToolbar from "../components/OfficeSheetToolbar.vue";
import OfficeDialogs from "../components/OfficeDialogs.vue";
import OfficeLoginDialog from "../components/OfficeLoginDialog.vue";
import OfficeHeader from "../components/OfficeHeader.vue";
import OfficeRibbon from "../components/OfficeRibbon.vue";
import OfficeEmptyRoom from "../components/OfficeEmptyRoom.vue";
import OfficeRoomDialog from "../components/OfficeRoomDialog.vue";
import OfficeSheet from "../components/OfficeSheet.vue";
import { useOfficeSession } from "../composables/useOfficeSession.js";
import { useOfficeSync } from "../composables/useOfficeSync.js";
import { useOfficeIdentity } from "../composables/useOfficeIdentity.js";
import { useOfficeRooms } from "../composables/useOfficeRooms.js";
import { useOfficeRoomManagement } from "../composables/useOfficeRoomManagement.js";
import { useOfficeRoomCatalog } from "../composables/useOfficeRoomCatalog.js";
import { useSheetLayout } from "../composables/useSheetLayout.js";
import { useSheetActions } from "../composables/useSheetActions.js";
import { useSheetVisibility } from "../composables/useSheetVisibility.js";
import { useOfficeNotifications } from "../composables/useOfficeNotifications.js";
import { useOfficeImages } from "../composables/useOfficeImages.js";
import { useOfficeCellEditing } from "../composables/useOfficeCellEditing.js";
import { useOfficeSocket } from "../composables/useOfficeSocket.js";
import { useFixedCellWrites } from "../composables/useFixedCellWrites.js";
import { useSheetInteraction } from "../composables/useSheetInteraction.js";
import { useOfficeRealtimeSheets } from "../composables/useOfficeRealtimeSheets.js";
import { useSheetDom } from "../composables/useSheetDom.js";
import { useRoomActivity } from "../composables/useRoomActivity.js";
import { useRealtimeCellUpdates } from "../composables/useRealtimeCellUpdates.js";
import { useRoomLifecycle } from "../composables/useRoomLifecycle.js";

// ── 模板绑定：状态只从会话域读取，业务动作由各服务提供 ──
const session = useOfficeSession();
const {
  officeAccount, officeIdentityReady, officeIdentityError, currentDisplayName
} = session.identity;
const {
  rooms, activeRoomId, pendingRoomId, roomListCollapsed, roomPasswordInput,
  roomDialogVisible, roomDialogMode, roomName, pendingRoom, roomActionLoading,
  roomEntrySequence, activeRoomName
} = session.room;
const {
  topics, activeTopic, activeTopicId, columns, sheetColumns, columnWidths, rowHeights,
  rows, title, sheetWidth, statusText, importedSheet, hideMode, hideSelection,
  imagesByCell, selectedCell, locatedLatestCell, visibleRowCount, formatEditedAt, cellKey
} = session.sheet;
const {
  cellLocks, unreadCells, unreadCount, roomUnreadCounts, saveState, user
} = session.collab;
const { socket, connectionText, onlineCount, displayedOnlineMembers, seq, runtime } = session.connection;

const importFileInput = ref(null);
const displayConnectionText = computed(() => activeRoomId.value ? connectionText.value : "空闲");

// ── 服务装配 ──
// 叶子服务先建；存在相互引用的服务通过 services 在运行期取用（闭包只在调用时求值）。
const services = {};
services.layout = useSheetLayout({ session });
services.dom = useSheetDom({ session });
services.visibility = useSheetVisibility({ session });
services.sheetActions = useSheetActions({ session, applyImportedCellStyles: services.dom.applyImportedCellStyles });
services.cellEditing = useOfficeCellEditing({ session, fitColumnWidth: services.layout.fitColumnWidth });
services.images = useOfficeImages({
  session,
  fitColumnWidth: services.layout.fitColumnWidth,
  updateCell: services.cellEditing.updateCell,
  flushEditingCell: services.cellEditing.flushEditingCell
});
services.fixedCells = useFixedCellWrites({ session, scheduleFitAllColumnWidths: services.layout.scheduleFitAllColumnWidths });
services.interaction = useSheetInteraction({
  session,
  selectTopic: services.sheetActions.selectTopic,
  fitColumnWidth: services.layout.fitColumnWidth,
  scheduleImageCellHide: services.images.scheduleImageCellHide,
  flushEditingCell: services.cellEditing.flushEditingCell,
  flushFixedCellWrites: services.fixedCells.flushFixedCellWrites,
  syncCellLockBadges: services.dom.syncCellLockBadges,
  beginCellEdit: services.cellEditing.beginCellEdit
});
services.notifications = useOfficeNotifications({ session, locateOfficeNotice: () => services.lifecycle.locateOfficeNotice() });
services.activity = useRoomActivity({ session, notifyOtherRoom: services.notifications.notifyOtherRoom });

services.sync = useOfficeSync({
  session,
  notifyOffice: services.notifications.notifyOffice,
  notifyOtherRoom: services.notifications.notifyOtherRoom,
  selectTopic: services.sheetActions.selectTopic,
  locateLatestOtherEdit: services.interaction.locateLatestOtherEdit,
  handleCellUpdated: (message) => services.realtimeCells.handleCellUpdated(message),
  handleRealtimeSheetMessage: (message) => services.realtimeSheets.handleRealtimeSheetMessage(message),
  hydrateImageAuthors: services.images.hydrateImageAuthors,
  applyLocalImageWidths: services.layout.applyLocalImageWidths,
  scheduleFitAllColumnWidths: services.layout.scheduleFitAllColumnWidths,
  fillVisibleSheet: services.layout.fillVisibleSheet,
  rememberRoom: (room) => services.catalog.rememberRoom(room),
  resolveRoomConnectionFailure: (roomId, sequence) => services.lifecycle.resolveRoomConnectionFailure(roomId, sequence),
  settleCellSave: (requestId, channel, ok, failure) => services.cellEditing.settleCellSave(requestId, channel, ok, failure)
});
services.realtimeSheets = useOfficeRealtimeSheets({
  session,
  selectTopic: services.sheetActions.selectTopic,
  notifyOffice: services.notifications.notifyOffice,
  applyCellAuthor: services.images.applyCellAuthor,
  clearCellAuthor: services.images.clearCellAuthor,
  applyLocalImageWidths: services.layout.applyLocalImageWidths,
  notifySnapshotUpdate: services.sync.notifySnapshotUpdate
});
services.realtimeCells = useRealtimeCellUpdates({
  session,
  notifyOffice: services.notifications.notifyOffice,
  fitColumnWidth: services.layout.fitColumnWidth,
  loadSnapshotForCurrentRoom: services.sync.loadSnapshotForCurrentRoom,
  selectTopic: services.sheetActions.selectTopic
});
services.socket = useOfficeSocket({
  session,
  resolveRoomConnectionFailure: (roomId, sequence) => services.lifecycle.resolveRoomConnectionFailure(roomId, sequence),
  clearSnapshotFallbackTimer: services.sync.clearSnapshotFallbackTimer,
  loadSnapshotForCurrentRoom: services.sync.loadSnapshotForCurrentRoom,
  onMessage: services.sync.handleSocketMessage
});
services.catalog = useOfficeRoomCatalog({
  session,
  activateRoom: (roomId, password, snapshot) => services.lifecycle.activateRoom(roomId, password, snapshot),
  forgetRoom: (room, options) => services.lifecycle.forgetRoom(room, options)
});
services.rooms = useOfficeRooms({
  session,
  fetchRoomByName: services.catalog.fetchRoomByName,
  startRoomSwitch: (roomId, password) => services.lifecycle.startRoomSwitch(roomId, password)
});
services.roomManagement = useOfficeRoomManagement({
  session,
  saveRooms: services.catalog.saveRooms,
  forgetRoom: (room) => services.lifecycle.forgetRoom(room),
  lookupRoomStatus: services.catalog.lookupRoomStatus,
  removeExpiredRoom: services.catalog.removeExpiredRoom,
  showOfficeMessage: services.notifications.showOfficeMessage
});
services.identity = useOfficeIdentity({
  session,
  onReady: () => services.catalog.loadRooms(),
  onResetConnection: () => services.lifecycle.resetConnection()
});
services.lifecycle = useRoomLifecycle({
  session,
  flushEditingCell: services.cellEditing.flushEditingCell,
  flushFixedCellWrites: services.fixedCells.flushFixedCellWrites,
  discardFixedCellWrites: services.fixedCells.discardFixedCellWrites,
  resetImageState: services.images.resetImageState,
  flushFitColumns: services.layout.flushFitColumns,
  locateLatestOtherEdit: services.interaction.locateLatestOtherEdit,
  notifications: services.notifications,
  sync: services.sync,
  socket: services.socket,
  catalog: services.catalog,
  identity: services.identity,
  activity: services.activity
});

// ── 解构给模板与生命周期钩子使用 ──
const { officeMessage, notificationButtonText, configureOfficeNotifications, clearRoomNotifications, disposeNotifications } = services.notifications;
const { beginResize, beginRowResize, handleOfficeScroll, disposeSheetLayout } = services.layout;
const { cellAuthor, cellEditedAt, fixedCellAuthor, syncCellLockBadges } = services.dom;
const {
  isCellHidden, toggleHideMode, hideSelectionCount, eyeActionIcon, eyeActionLabel,
  toggleHiddenCell, toggleEyeVisibility, displayCellValue
} = services.visibility;
const { selectTopic, addTopic, renameTopic, deleteTopic, importExcel, clearCurrentSheet } = services.sheetActions;
const { flushEditingCell } = services.cellEditing;
const {
  imagePreviewUrl, resetImageState, vCellEditor,
  handleCellEditorInput, handleCellEditorKeydown, handleCellEditorPaste,
  handleCellEditorDblClick, handleCellEditorTouchEnd
} = services.images;
const { flushFixedCellWrites, updateTitle, updateHeader } = services.fixedCells;
const {
  locateLatestOtherEdit, handleCellClick, selectCell, handleOfficePointerDown,
  handleOfficeWindowBlur, handleFocusIn, handleFocusOut
} = services.interaction;
const { clearSnapshotFallbackTimer, loadSnapshotForCurrentRoom } = services.sync;
const { cancelReconnect } = services.socket;
const { openRoomSearch, beginCreateRoom, searchRoom, createRoom, confirmEnterRoom, handleRoomDialogClosed } = services.rooms;
const {
  roomPasswordDialogVisible, roomPasswordLoading, roomPasswordForm,
  changeRoomPassword, submitRoomPasswordChange, changeRoomName, deleteRoom
} = services.roomManagement;
const { initializeOfficeIdentity } = services.identity;
const {
  officeLoginLoading, officeLoginDialogVisible, locateOfficeNotice, resumeOffice,
  forgetRoom, enterRoom, renameGuest, beginOfficeLogin, handleOfficeLoggedIn, logoutOfficeAccount
} = services.lifecycle;
const { pollOtherRoomActivity } = services.activity;

let snapshotTimer;

onMounted(() => {
  document.addEventListener("scroll", handleOfficeScroll, true);
  document.addEventListener("visibilitychange", resumeOffice);
  window.addEventListener("focus", resumeOffice);
  window.addEventListener("blur", handleOfficeWindowBlur);
  document.addEventListener("focusout", handleFocusOut, true);
  document.addEventListener("focusin", handleFocusIn, true);
  document.addEventListener("click", handleCellClick, true);
  document.addEventListener("pointerdown", handleOfficePointerDown, true);
  initializeOfficeIdentity();
  snapshotTimer = window.setInterval(() => {
    if (officeIdentityReady.value && socket.value?.readyState !== WebSocket.OPEN) loadSnapshotForCurrentRoom();
    pollOtherRoomActivity();
  }, 5000);
});

onUnmounted(() => {
  resetImageState();
  runtime.disposed = true;
  clearRoomNotifications();
  disposeNotifications();
  if (officeIdentityReady.value) {
    flushEditingCell();
    flushFixedCellWrites();
  }
  roomEntrySequence.value += 1;
  seq.room += 1;
  seq.snapshot += 1;
  clearSnapshotFallbackTimer();
  disposeSheetLayout();
  document.removeEventListener("scroll", handleOfficeScroll, true);
  document.removeEventListener("visibilitychange", resumeOffice);
  window.removeEventListener("focus", resumeOffice);
  window.removeEventListener("blur", handleOfficeWindowBlur);
  socket.value?.close();
  cancelReconnect();
  window.clearInterval(snapshotTimer);
  document.removeEventListener("focusout", handleFocusOut, true);
  document.removeEventListener("focusin", handleFocusIn, true);
  document.removeEventListener("click", handleCellClick, true);
  document.removeEventListener("pointerdown", handleOfficePointerDown, true);
});

watch(cellLocks, syncCellLockBadges, { deep: true });
watch(unreadCells, syncCellLockBadges, { deep: true });
watch(unreadCells, () => {
  if (activeRoomId.value) roomUnreadCounts[activeRoomId.value] = unreadCount.value;
}, { deep: true });
watch(activeTopicId, syncCellLockBadges);
watch(() => activeTopic.value?.cellAuthors, syncCellLockBadges, { deep: true });
watch(currentDisplayName, syncCellLockBadges);
watch(visibleRowCount, () => syncCellLockBadges());
</script>

<template>
  <div class="office-page">
    <OfficeLoginDialog v-model="officeLoginDialogVisible" @logged-in="handleOfficeLoggedIn" />
    <button v-if="officeMessage" type="button" class="office-notice" role="status" @click="locateOfficeNotice">{{ officeMessage }}</button>
    <OfficeHeader
      :room-name="activeRoomName"
      :title="title"
      :connection-text="pendingRoomId && pendingRoomId !== activeRoomId ? '进入中…' : roomActionLoading && roomDialogMode === 'create' ? '创建中…' : displayConnectionText"
      :display-name="currentDisplayName"
      :logged-in="Boolean(officeAccount)"
      :loading="officeLoginLoading"
      @rename-guest="renameGuest"
      @login="beginOfficeLogin"
      @logout="logoutOfficeAccount"
    />
    <OfficeRibbon />
    <section class="workbench-shell">
      <OfficeRoomSidebar
        :room-list-collapsed="roomListCollapsed"
        :rooms="rooms"
        :active-room-id="activeRoomId"
        :pending-room-id="pendingRoomId"
        :room-unread-counts="roomUnreadCounts"
        :room-action-loading="roomActionLoading"
        @update:room-list-collapsed="roomListCollapsed = $event"
        @search="openRoomSearch"
        @create="beginCreateRoom"
        @enter="enterRoom"
        @forget="forgetRoom"
        @rename="changeRoomName"
        @change-password="changeRoomPassword"
        @delete="deleteRoom"
      />
      <OfficeEmptyRoom v-if="!officeIdentityReady || !activeRoomId" :identity-ready="officeIdentityReady" :identity-error="officeIdentityError" :loading="roomActionLoading" @retry="initializeOfficeIdentity" @search="openRoomSearch" @create="beginCreateRoom" />
      <div v-else class="sheet-panel" :class="{ 'is-imported-sheet': importedSheet }">
        <OfficeSheetToolbar
          :save-state="saveState"
          :hide-mode="hideMode"
          :hide-selection-count="hideSelectionCount"
          :eye-action-label="eyeActionLabel"
          :eye-action-icon="eyeActionIcon"
          :notification-button-text="notificationButtonText"
          :online-count="onlineCount"
          :displayed-online-members="displayedOnlineMembers"
          :room-list-collapsed="roomListCollapsed"
          @clear-sheet="clearCurrentSheet"
          @import-file="importFileInput?.click()"
          @toggle-hide-mode="toggleHideMode"
          @toggle-eye-visibility="toggleEyeVisibility"
          @locate-latest="locateLatestOtherEdit"
          @configure-notifications="configureOfficeNotifications"
          @toggle-room-list="roomListCollapsed = !roomListCollapsed"
        />
        <input ref="importFileInput" class="office-hidden-file-input" type="file" accept=".xlsx,.xlsm" @change="importExcel">
        <OfficeSheet
          :selected-cell="selectedCell" :sheet-width="sheetWidth" :sheet-columns="sheetColumns"
          :column-widths="columnWidths" :row-heights="rowHeights" :active-topic="activeTopic"
          :title="title" :columns="columns" :rows="rows" :located-latest-cell="locatedLatestCell"
          :active-topic-id="activeTopicId" :hide-mode="hideMode" :hide-selection="hideSelection"
          :images-by-cell="imagesByCell" :status-text="statusText" :user="user"
          :editor-directive="vCellEditor" :fixed-cell-author="fixedCellAuthor" :cell-author="cellAuthor"
          :cell-edited-at="cellEditedAt" :format-edited-at="formatEditedAt" :is-cell-hidden="isCellHidden"
          :display-cell-value="displayCellValue" :cell-key="cellKey"
          @resize-column="beginResize" @resize-row="beginRowResize" @update-title="updateTitle"
          @update-header="updateHeader" @select-cell="(row, column) => { selectCell(row, column); toggleHiddenCell(row, column); }"
          @paste="handleCellEditorPaste" @keydown="handleCellEditorKeydown" @input="handleCellEditorInput"
          @dblclick="handleCellEditorDblClick" @touchend="handleCellEditorTouchEnd"
        />
        <OfficeSheetTabs
          :topics="topics"
          :active-topic-id="activeTopicId"
          @select="selectTopic"
          @rename="renameTopic"
          @delete="deleteTopic"
          @add="addTopic"
        />
      </div>
    </section>
    <OfficeRoomDialog
      :visible="roomDialogVisible"
      :mode="roomDialogMode"
      :loading="roomActionLoading"
      :name="roomName"
      :pending-room="pendingRoom"
      :password="roomPasswordInput"
      @update:visible="roomDialogVisible = $event"
      @update:name="roomName = $event"
      @update:password="roomPasswordInput = $event"
      @closed="handleRoomDialogClosed"
      @cancel="roomDialogVisible = false; roomEntrySequence++"
      @submit="roomDialogMode === 'create' ? createRoom() : roomDialogMode === 'search' ? searchRoom() : confirmEnterRoom()"
    />
    <OfficeDialogs
      :image-preview-url="imagePreviewUrl"
      :room-password-dialog-visible="roomPasswordDialogVisible"
      :room-password-loading="roomPasswordLoading"
      :room-password-form="roomPasswordForm"
      @update:image-preview-url="imagePreviewUrl = $event"
      @update:room-password-dialog-visible="roomPasswordDialogVisible = $event"
      @submit-room-password-change="submitRoomPasswordChange"
    />
  </div>
</template>
