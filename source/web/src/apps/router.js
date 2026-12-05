import { createRouter, createWebHistory } from "vue-router";
import ChatWorkbenchView from "./office/views/ChatWorkbenchView.vue";
import LoginView from "./whaleland/views/LoginView.vue";
import TransferView from "./whaleland/views/TransferView.vue";
import BookmarksView from "./whaleland/views/BookmarksView.vue";
import NotFoundView from "./whaleland/views/NotFoundView.vue";

const router = createRouter({
  history: createWebHistory("/wwjing/"),
  routes: [
    { path: "/office", name: "office", component: ChatWorkbenchView },
    { path: "/", redirect: { name: "login" } },
    { path: "/whaleland", redirect: { name: "login" } },
    { path: "/whaleland/", redirect: { name: "login" } },
    { path: "/whaleland/tools/transfer", redirect: { name: "transfer" } },
    { path: "/whaleland/bookmarks", redirect: { name: "bookmarks" } },
    { path: "/whaleland/login", redirect: { name: "login" } },
    { path: "/tools/transfer", name: "transfer", component: TransferView, meta: { requiresAuth: true } },
    { path: "/bookmarks", name: "bookmarks", component: BookmarksView, meta: { requiresAuth: true, space: "star", title: "Whaleland" } },
    { path: "/login", name: "login", component: LoginView },
    { path: "/:pathMatch(.*)*", name: "not-found", component: NotFoundView }
  ]
});

router.beforeEach((to) => {
  const isAuthenticated = Boolean(localStorage.getItem("wwjing_token"));
  if (to.meta.requiresAuth && !isAuthenticated) return { name: "login", query: { redirect: to.fullPath } };
  if (to.name === "login" && isAuthenticated) return { name: "transfer" };
});

export default router;
