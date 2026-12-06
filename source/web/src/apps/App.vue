<script setup>
import { computed } from "vue";
import { useRoute } from "vue-router";
import ChatWorkbenchView from "./office/views/ChatWorkbenchView.vue";
import AppLayout from "./whaleland/layouts/AppLayout.vue";
import LoginView from "./whaleland/views/LoginView.vue";
import NotFoundView from "./whaleland/views/NotFoundView.vue";

const route = useRoute();
const isOfficePage = computed(() => window.location.pathname.startsWith(`${import.meta.env.BASE_URL}office/`));
const isLoginPage = computed(() => route.name === "login");
const isNotFoundPage = computed(() => route.name === "not-found");
</script>

<template>
  <ChatWorkbenchView v-if="isOfficePage" />
  <LoginView v-else-if="isLoginPage" />
  <NotFoundView v-else-if="isNotFoundPage" />
  <AppLayout v-else />
</template>
