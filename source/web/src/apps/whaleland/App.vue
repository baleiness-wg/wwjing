<script setup>
import { computed } from "vue";
import { useRoute } from "vue-router";
import AppLayout from "../../features/whaleland/layouts/AppLayout.vue";
import LoginView from "../../features/whaleland/views/LoginView.vue";
import NotFoundView from "../../features/whaleland/views/NotFoundView.vue";

const route = useRoute();
const isLoginPage = computed(() => route.name === "login");
const isNotFoundPage = computed(() => route.name === "not-found");
</script>

<template>
  <LoginView v-if="isLoginPage" />
  <NotFoundView v-else-if="isNotFoundPage" />
  <AppLayout v-else />
</template>
