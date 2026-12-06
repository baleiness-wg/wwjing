import { createRouter, createWebHistory } from "vue-router";
import ChatWorkbenchView from "./office/views/ChatWorkbenchView.vue";
import LoginView from "./whaleland/views/LoginView.vue";
import TransferView from "./whaleland/views/TransferView.vue";
import BookmarksView from "./whaleland/views/BookmarksView.vue";
import NotFoundView from "./whaleland/views/NotFoundView.vue";

const isOffice = window.location.pathname.startsWith(`${import.meta.env.BASE_URL}office/`);
const historyBase = isOffice ? `${import.meta.env.BASE_URL}office/` : `${import.meta.env.BASE_URL}whaleland/`;
const routes = isOffice
  ? [
      { path: "/", name: "office", component: ChatWorkbenchView },
      { path: "/:pathMatch(.*)*", name: "office-not-found", component: ChatWorkbenchView }
    ]
  : [
      { path: "/", redirect: { name: "login" } },
      { path: "/tools/transfer", name: "transfer", component: TransferView, meta: { requiresAuth: true } },
      { path: "/bookmarks", name: "bookmarks", component: BookmarksView, meta: { requiresAuth: true, title: "Whaleland" } },
      { path: "/login", name: "login", component: LoginView },
      { path: "/:pathMatch(.*)*", name: "not-found", component: NotFoundView }
    ];

const router = createRouter({
  history: createWebHistory(historyBase),
  routes
});

router.beforeEach((to) => {
  const isAuthenticated = Boolean(localStorage.getItem("wwjing_token"));
  if (to.meta.requiresAuth && !isAuthenticated) return { name: "login", query: { redirect: to.fullPath } };
  if (to.name === "login" && isAuthenticated) return { name: "transfer" };
});

export default router;
