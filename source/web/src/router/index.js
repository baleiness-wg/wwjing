import { createRouter, createWebHistory } from "vue-router";
import ChatWorkbenchView from "../views/ChatWorkbenchView.vue";
import { getApplicationBase } from "./base";

const LoginView = () => import("../views/LoginView.vue");
const TransferView = () => import("../views/TransferView.vue");
const BookmarksView = () => import("../views/BookmarksView.vue");

const router = createRouter({
  history: createWebHistory(getApplicationBase()),
  routes: [
    // { path: "/", redirect: "/transfer" },
    { path: "/office", name: "office", component: ChatWorkbenchView },
    { path: "/whaleland/tools/transfer", name: "transfer", component: TransferView, meta: { requiresAuth: true } },
    {
      path: "/whaleland/bookmarks",
      name: "bookmarks",
      component: BookmarksView,
      meta: { requiresAuth: true, space: "star", title: "Whaleland" }
    },
    { path: "/login", name: "login", component: LoginView }
  ]
});

router.beforeEach((to) => {
  const isAuthenticated = Boolean(localStorage.getItem("wwjing_token"));

  if (to.meta.requiresAuth && !isAuthenticated) return "/login";
  if (to.name === "login" && isAuthenticated) return "/transfer";
});


export default router;
