<script setup>
import { computed, onMounted, onBeforeUnmount, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  ArrowLeft,
  ArrowRight,
  DArrowLeft,
  DArrowRight,
  Close,
  ChatDotRound,
  Cpu,
  Folder,
  FolderOpened,
  Menu,
  Star,
  SwitchButton,
  Switch,
  User
} from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";
import { changePassword, getProfile, updateProfile } from "../../../shared/api/auth";
import { getAllBookmarkItems } from "../../../shared/api/bookmarks";
import AiChatPanel from "../../../shared/components/AiChatPanel.vue";

const router = useRouter();
const route = useRoute();
const assetBase = import.meta.env.BASE_URL;
const isMobile = () => window.matchMedia("(max-width: 640px)").matches;
const menuVisible = ref(!isMobile());
const toolsExpanded = ref(route.path.startsWith("/tools"));
const user = JSON.parse(localStorage.getItem("wwjing_user") || "null");
const passwordDialogVisible = ref(false);
const passwordLoading = ref(false);
const passwordForm = reactive({ currentPassword: "", newPassword: "", confirmPassword: "" });
const profileDialogVisible = ref(false);
const profileLoading = ref(false);
const profileDescription = ref("");
const bookmarkLocation = ref("");
const aiChatVisible = ref(false);
const aiItems = ref([]);
const whalePosition = reactive({ right: 24, top: 140 });
const draggingWhale = ref(false);
let whaleStart = null;
let whaleMoved = false;

const navigationItems = [
  {
    path: "/tools",
    label: "Tools",
    icon: Folder,
    children: [{ path: "/tools/transfer", label: "Transfer", icon: Switch }]
  },
  { path: "/bookmarks", label: "Bookmarks", icon: Star }
];

function buildAiItems(items) {
  const compact = items.map((item) => ({
    id: String(item.id || ""),
    title: String(item.title || "").slice(0, 300),
    description: String(item.description || "").slice(0, 300),
    sourceHost: String(item.sourceUrl || "").slice(0, 120),
    sourceUrl: String(item.sourceUrl || "").slice(0, 800),
    folderPath: String(item.folderPath || "").slice(0, 200)
  }));
  while (compact.length && JSON.stringify(compact).length > 70000) compact.pop();
  return compact;
}

const isToolsActive = computed(() => route.path === "/tools");
const isTransferActive = computed(() => route.path === "/tools/transfer");
const isBookmarksActive = computed(() => route.path.startsWith("/bookmarks"));
const aiSpace = computed(() => route.meta.space || "star");
const aiContext = computed(() => ({
  space: aiSpace.value,
  directoryId: null,
  directoryName: "全部收藏",
  directoryPath: "全部收藏",
  loadedItemCount: aiItems.value.length,
  items: buildAiItems(aiItems.value)
}));

watch(
  () => route.path,
  (path) => {
    if (path.startsWith("/tools")) toolsExpanded.value = true;
  }
);

function go(path) {
  router.push(path);
  if (isMobile()) menuVisible.value = false;
}

function openOffice() {
  window.location.assign(`${assetBase}office/`);
}

function toggleMenu() {
  menuVisible.value = !menuVisible.value;
}

function toggleTools() {
  toolsExpanded.value = !toolsExpanded.value;
}

function logout() {
  localStorage.removeItem("wwjing_token");
  localStorage.removeItem("wwjing_user");
  router.replace({ name: "login" });
}

function handleUserCommand(command) {
  if (command === "change-password") openPasswordDialog();
  if (command === "profile") openProfileDialog();
  if (command === "logout") logout();
}

async function openProfileDialog() {
  profileLoading.value = true;
  try {
    const result = await getProfile();
    profileDescription.value = result?.user?.profileDescription || "";
    profileDialogVisible.value = true;
  } catch (error) {
    ElMessage.error(error.message);
  } finally {
    profileLoading.value = false;
  }
}

async function submitProfile() {
  profileLoading.value = true;
  try {
    await updateProfile({ description: profileDescription.value });
    ElMessage.success("个人信息已保存");
    profileDialogVisible.value = false;
  } catch (error) {
    ElMessage.error(error.message);
  } finally {
    profileLoading.value = false;
  }
}

function updateBookmarkLocation(event) {
  bookmarkLocation.value = event.detail || "";
}

function openGlobalAiChat() {
  aiChatVisible.value = !aiChatVisible.value;
}

async function loadAiItems() {
  if (!localStorage.getItem("wwjing_token")) return;
  try {
    const result = await getAllBookmarkItems({}, aiSpace.value);
    aiItems.value = result.items || [];
  } catch {
    aiItems.value = [];
  }
}

onMounted(() => {
  window.addEventListener("wwjing:bookmark-location", updateBookmarkLocation);
  window.addEventListener("wwjing:open-ai-chat", openGlobalAiChat);
  loadAiItems();
});
onBeforeUnmount(() => {
  window.removeEventListener("wwjing:bookmark-location", updateBookmarkLocation);
  window.removeEventListener("wwjing:open-ai-chat", openGlobalAiChat);
});
watch(aiSpace, loadAiItems);

function beginWhaleDrag(event) {
  event.currentTarget?.setPointerCapture?.(event.pointerId);
  draggingWhale.value = true;
  whaleMoved = false;
  whaleStart = { x: event.clientX, y: event.clientY, right: whalePosition.right, top: whalePosition.top };
  window.addEventListener("pointermove", moveWhale);
  window.addEventListener("pointerup", endWhaleDrag, { once: true });
  window.addEventListener("pointercancel", endWhaleDrag, { once: true });
}
function moveWhale(event) {
  if (!whaleStart) return;
  if (Math.abs(event.clientX - whaleStart.x) + Math.abs(event.clientY - whaleStart.y) > 4) whaleMoved = true;
  whalePosition.right = Math.max(8, whaleStart.right + whaleStart.x - event.clientX);
  whalePosition.top = Math.max(8, whaleStart.top + event.clientY - whaleStart.y);
}
function endWhaleDrag() {
  draggingWhale.value = false;
  whaleStart = null;
  window.removeEventListener("pointermove", moveWhale);
  window.removeEventListener("pointercancel", endWhaleDrag);
  localStorage.setItem("wwjing_whale_position", JSON.stringify(whalePosition));
}
function openWhale(event) {
  if (whaleMoved) {
    event.preventDefault();
    return;
  }
  window.dispatchEvent(new CustomEvent("wwjing:open-ai-chat"));
}
try {
  const saved = JSON.parse(localStorage.getItem("wwjing_whale_position") || "null");
  if (saved) {
    Object.assign(whalePosition, saved);
    if (typeof saved.top !== "number" && typeof saved.bottom === "number") {
      whalePosition.top = Math.max(8, window.innerHeight - saved.bottom - 72);
    }
  }
} catch { /* ignore invalid saved position */ }

function openPasswordDialog() {
  Object.assign(passwordForm, { currentPassword: "", newPassword: "", confirmPassword: "" });
  passwordDialogVisible.value = true;
}

async function submitPassword() {
  if (!passwordForm.currentPassword || !passwordForm.newPassword || !passwordForm.confirmPassword) {
    ElMessage.warning("请填写完整密码信息");
    return;
  }
  if (passwordForm.newPassword !== passwordForm.confirmPassword) {
    ElMessage.warning("两次输入的新密码不一致");
    return;
  }
  passwordLoading.value = true;
  try {
    await changePassword(passwordForm);
    ElMessage.success("密码修改成功，请重新登录");
    passwordDialogVisible.value = false;
    logout();
  } catch (error) {
    ElMessage.error(error.message);
  } finally {
    passwordLoading.value = false;
  }
}
</script>

<template>
  <el-container class="app-shell" :class="{ 'menu-open': menuVisible }">
    <div v-if="menuVisible && isMobile()" class="menu-backdrop" @click="menuVisible = false"></div>

    <el-aside :width="menuVisible ? '220px' : '64px'" class="app-aside">
      <div class="aside-brand" :class="{ 'is-collapsed': !menuVisible }" role="link" tabindex="0" title="Whaleland" @click="go('/tools/transfer')" @keydown.enter="go('/tools/transfer')">
        <img class="brand-mark-image" :src="`${assetBase}whale.svg`" alt="Whaleland" />
        <div v-if="menuVisible" class="aside-brand-copy">
          <strong>Whaleland</strong>
        </div>
        <el-button
          v-if="isMobile()"
          class="mobile-close"
          text
          circle
          :icon="Close"
          aria-label="关闭菜单"
          @click="menuVisible = false"
        />
      </div>

      <nav class="side-menu" aria-label="主导航">
        <div v-for="item in navigationItems" :key="item.path" class="side-menu-entry">
          <button
            v-if="!item.children"
            class="side-menu-item"
            :class="{ 'is-active': item.path === '/bookmarks' ? isBookmarksActive : route.path === item.path }"
            :title="item.label"
            @click="go(item.path)"
          >
            <el-icon><component :is="item.icon" /></el-icon>
            <span v-if="menuVisible">{{ item.label }}</span>
          </button>

          <button
            v-else
            class="side-menu-item side-menu-group"
            :class="{ 'is-active': isToolsActive }"
            :title="item.label"
            :aria-expanded="toolsExpanded"
            aria-controls="tools-submenu"
            @click="toggleTools"
          >
            <el-icon><component :is="toolsExpanded ? FolderOpened : item.icon" /></el-icon>
            <span v-if="menuVisible">{{ item.label }}</span>
            <el-icon v-if="menuVisible" class="group-chevron"><ArrowLeft v-if="toolsExpanded" /><ArrowRight v-else /></el-icon>
          </button>

          <div v-if="item.children && menuVisible && toolsExpanded" id="tools-submenu" class="side-submenu">
            <button
              v-for="child in item.children"
              :key="child.path"
              class="side-menu-item side-submenu-item"
              :class="{ 'is-active': child.path === '/tools/transfer' ? isTransferActive : route.path === child.path }"
              @click="go(child.path)"
            >
              <el-icon><component :is="child.icon" /></el-icon>
              <span>{{ child.label }}</span>
            </button>
          </div>
        </div>
      </nav>
    </el-aside>

    <el-container>
      <el-header class="app-header">
        <div class="header-brand">
          <el-button text circle class="menu-toggle" :icon="menuVisible ? DArrowLeft : DArrowRight" :aria-label="menuVisible ? '收起菜单' : '展开菜单'" :title="menuVisible ? '收起菜单' : '展开菜单'" @click="toggleMenu" />
          <el-breadcrumb v-if="route.path === '/tools/transfer' || route.path.startsWith('/bookmarks')" class="header-breadcrumb" separator="/">
            <el-breadcrumb-item v-if="route.path === '/tools/transfer'">Tools</el-breadcrumb-item>
            <el-breadcrumb-item>{{ route.path === '/tools/transfer' ? 'Transfer' : 'Bookmarks' }}</el-breadcrumb-item>
            <el-breadcrumb-item v-if="route.path.startsWith('/bookmarks') && bookmarkLocation" class="is-current">{{ bookmarkLocation }}</el-breadcrumb-item>
          </el-breadcrumb>
        </div>
        <div class="header-actions">
          <el-button text circle :icon="ChatDotRound" title="Office 协作" aria-label="Office 协作" @click="openOffice" />
          <el-dropdown @command="handleUserCommand">
            <el-button text class="user-button">
              <el-icon><User /></el-icon>
              {{ user?.username || "用户" }}
            </el-button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="profile" :icon="User">个人信息</el-dropdown-item>
                <el-dropdown-item command="change-password" :icon="User">修改密码</el-dropdown-item>
                <el-dropdown-item command="logout" :icon="SwitchButton">退出登录</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </el-header>
      <el-main class="app-main" :class="{ 'bookmark-main': route.path.startsWith('/bookmarks') }">
        <router-view />
      </el-main>
    </el-container>
    <button class="global-whale-button" :class="{ 'is-dragging': draggingWhale }" :style="{ right: `${whalePosition.right}px`, top: `${whalePosition.top}px` }" title="和 AI 讨论收藏" @pointerdown="beginWhaleDrag" @click="openWhale">
      <img :src="`${assetBase}whale.svg`" alt="" />
    </button>
    <button class="global-ai-button" :class="{ 'is-active': aiChatVisible }" type="button" title="打开 AI Chat" aria-label="打开 AI Chat" @click="openGlobalAiChat">
      <el-icon><Cpu /></el-icon>
      <span>AI</span>
    </button>
    <el-dialog v-model="passwordDialogVisible" title="修改密码" width="min(92vw, 420px)">
      <el-form label-position="top" @submit.prevent="submitPassword">
        <el-form-item label="当前密码">
          <el-input v-model="passwordForm.currentPassword" type="password" show-password />
        </el-form-item>
        <el-form-item label="新密码">
          <el-input v-model="passwordForm.newPassword" type="password" show-password />
        </el-form-item>
        <el-form-item label="确认新密码">
          <el-input v-model="passwordForm.confirmPassword" type="password" show-password @keyup.enter="submitPassword" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="passwordDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="passwordLoading" @click="submitPassword">确认修改</el-button>
      </template>
    </el-dialog>
    <el-dialog v-model="profileDialogVisible" title="个人信息" width="min(92vw, 680px)">
      <el-input
        v-model="profileDescription"
        type="textarea"
        :rows="12"
        maxlength="4000"
        show-word-limit
        placeholder="告诉 AI 你的兴趣、习惯、目标和偏好"
      />
      <template #footer>
        <el-button @click="profileDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="profileLoading" @click="submitProfile">保存</el-button>
      </template>
    </el-dialog>
    <AiChatPanel v-model="aiChatVisible" :context="aiContext" />
  </el-container>
 
</template>

<style scoped>
.global-whale-button { position: fixed; z-index: 20; width: 132px; height: 132px; border: 0; border-radius: 50%; background: transparent; color: #006b5f; cursor: grab; user-select: none; touch-action: none; filter: drop-shadow(0 3px 8px rgb(0 107 95 / 24%)); }
.global-whale-button img { width: 120px; height: 120px; display: block; margin: auto; object-fit: contain; pointer-events: none; filter: none; }
.global-whale-button.is-dragging { cursor: grabbing; }
.global-ai-button { position: fixed; right: 34px; bottom: 34px; z-index: 21; display: inline-flex; width: 58px; height: 58px; flex-direction: column; align-items: center; justify-content: center; gap: 1px; border: 1px solid #cfe2d9; border-radius: 50%; background: #fff; color: #155e56; cursor: pointer; font: inherit; font-size: 11px; font-weight: 700; box-shadow: 0 8px 20px rgb(21 94 86 / 18%); }
.global-ai-button .el-icon { font-size: 21px; }
.global-ai-button:hover, .global-ai-button.is-active { border-color: #9dc8b6; background: #eef7f2; }
</style>
