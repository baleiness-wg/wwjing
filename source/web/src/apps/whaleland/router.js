import { createRouter, createWebHistory } from "vue-router";
import LoginView from "../../features/whaleland/views/LoginView.vue";
import TransferView from "../../features/whaleland/views/TransferView.vue";
import BookmarksView from "../../features/whaleland/views/BookmarksView.vue";
import NotFoundView from "../../features/whaleland/views/NotFoundView.vue";

const router = createRouter({
  history: createWebHistory("/wwjing/whaleland/"),
  routes: [
    { path: "/", redirect: { name: "login" } },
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
