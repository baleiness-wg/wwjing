<script setup>
import { reactive, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import { authUrl, officeUrl } from "../../../shared/api/services.js";

const router = useRouter();
const route = useRoute();
const loading = ref(false);
const form = reactive({ username: "", password: "" });
const guestKey = "office_guest_identity_v1";
const sessionKey = "office_account_session_v1";

function redirectToOffice() {
  const redirect = typeof route.query.redirect === "string" && route.query.redirect.startsWith("/")
    ? route.query.redirect
    : "/";
  router.replace(redirect);
}

async function getGuestIdentity() {
  const saved = localStorage.getItem(guestKey);
  if (saved) {
    const identity = JSON.parse(saved);
    if (identity?.id && identity?.credential) return identity;
  }
  const response = await fetch(officeUrl("/api/office/guest"), { method: "POST", cache: "no-store" });
  if (!response.ok) throw new Error("无法创建游客身份，请检查服务连接");
  const identity = await response.json();
  if (!identity?.id || !identity?.credential) throw new Error("服务端游客凭证无效");
  localStorage.setItem(guestKey, JSON.stringify(identity));
  return identity;
}

async function submit() {
  if (loading.value) return;
  if (!form.username.trim() || !form.password) return ElMessage.warning("请输入用户名和密码");
  loading.value = true;
  try {
    const guest = await getGuestIdentity();
    const loginResponse = await fetch(authUrl("/api/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: form.username.trim(), password: form.password })
    });
    const loginResult = await loginResponse.json().catch(() => ({}));
    if (!loginResponse.ok || loginResult.code !== 0) throw new Error(loginResult.msg || "登录失败");
    const loginData = loginResult.data || loginResult;
    const response = await fetch(officeUrl("/api/office/session"), {
      method: "POST",
      headers: {
        Authorization: loginData.accessToken,
        "X-Office-Guest-Id": guest.id,
        "X-Office-Guest-Credential": guest.credential
      }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || "Office 会话创建失败");
    if (!result.user?.id || !result.user?.username || !/^[A-Za-z0-9_-]{43}$/.test(result.token || "")) {
      throw new Error("登录响应无效");
    }
    localStorage.setItem(sessionKey, JSON.stringify({ token: result.token }));
    localStorage.setItem("wwjing_token", loginData.accessToken);
    localStorage.setItem("wwjing_user", JSON.stringify(loginData.user));
    localStorage.removeItem(guestKey);
    localStorage.removeItem("office_pending_renames");
    localStorage.removeItem("office_display_name");
    localStorage.setItem("office_room_list_owner_v1", `user:${result.user.id}`);
    ElMessage.success("登录成功");
    redirectToOffice();
  } catch (error) {
    ElMessage.error(error.message || "登录失败，请检查网络后重试");
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <main class="office-login-page">
    <section class="office-login-card" aria-labelledby="office-login-title">
      <div class="office-login-brand"><span class="office-app-icon">X</span><span>WWJING OFFICE</span></div>
      <p class="eyebrow">在线协作工作台</p>
      <h1 id="office-login-title">登录 Office</h1>
      <p class="office-login-lead">登录后可同步你的房间、表格和协作身份。</p>
      <el-form label-position="top" @submit.prevent="submit">
        <el-form-item label="用户名">
          <el-input v-model="form.username" autocomplete="username" :disabled="loading" />
        </el-form-item>
        <el-form-item label="密码">
          <el-input v-model="form.password" type="password" show-password autocomplete="current-password" :disabled="loading" @keyup.enter="submit" />
        </el-form-item>
        <el-button type="primary" class="full-button" :loading="loading" @click="submit">登录 Office</el-button>
      </el-form>
      <el-button text class="office-login-back" :disabled="loading" @click="redirectToOffice">返回工作台</el-button>
    </section>
  </main>
</template>
import { authUrl, officeUrl } from "../../../shared/api/services.js";
