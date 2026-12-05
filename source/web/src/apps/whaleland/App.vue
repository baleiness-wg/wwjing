<script setup>
import { computed } from "vue";
import { useRoute } from "vue-router";
import AppLayout from "./layouts/AppLayout.vue";
import LoginView from "./views/LoginView.vue";
import NotFoundView from "./views/NotFoundView.vue";

const route = useRoute();
const isLoginPage = computed(() => route.name === "login");
const isNotFoundPage = computed(() => route.name === "not-found");
</script>

<template>
  <LoginView v-if="isLoginPage" />
  <NotFoundView v-else-if="isNotFoundPage" />
  <AppLayout v-else />
</template>
