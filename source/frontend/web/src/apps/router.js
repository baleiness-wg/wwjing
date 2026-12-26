import { createRouter, createWebHistory } from "vue-router";
import ChatWorkbenchView from "./office/views/ChatWorkbenchView.vue";
import OfficeLoginView from "./office/views/OfficeLoginView.vue";
import AppLayout from "./whaleland/layouts/AppLayout.vue";
import LoginView from "./whaleland/views/LoginView.vue";
import TransferView from "./whaleland/views/TransferView.vue";
import BookmarksView from "./whaleland/views/BookmarksView.vue";
import NotFoundView from "../shared/components/NotFoundView.vue";
import { getAppContext } from "../shared/utils/app-context.js";

const { appName, appBasePath } = getAppContext();
const appRoutes = {
  office: [
    { path: "/", name: "office", component: ChatWorkbenchView },
    { path: "/login", name: "office-login", component: OfficeLoginView },
    { path: "/:pathMatch(.*)*", name: "office-not-found", component: NotFoundView }
  ],
  whaleland: [
    {
      path: "/",
      component: AppLayout,
      children: [
        { path: "", redirect: { name: "login" } },
        { path: "tools/transfer", name: "transfer", component: TransferView, meta: { requiresAuth: true } },
        { path: "bookmarks", name: "bookmarks", component: BookmarksView, meta: { requiresAuth: true, title: "Whaleland" } }
      ]
    },
    { path: "/login", name: "login", component: LoginView },
    { path: "/:pathMatch(.*)*", name: "not-found", component: NotFoundView }
  ]
};
const routes = appRoutes[appName] || [];
const router = createRouter({
  history: createWebHistory(appBasePath),
  routes
});

router.beforeEach((to) => {
  const isAuthenticated = Boolean(localStorage.getItem("wwjing_token"));
  if (to.meta.requiresAuth && !isAuthenticated) return { name: "login", query: { redirect: to.fullPath } };
  if (to.name === "login" && isAuthenticated) return { name: "transfer" };
});

export default router;
