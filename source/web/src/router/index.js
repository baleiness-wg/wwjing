import { createRouter, createWebHistory } from "vue-router";
import ChatWorkbenchView from "../views/ChatWorkbenchView.vue";

const LoginView = () => import("../views/LoginView.vue");
const TransferView = () => import("../views/TransferView.vue");
const BookmarksView = () => import("../views/BookmarksView.vue");
const NotFoundView = () => import("../views/NotFoundView.vue");

const router = createRouter({
  history: createWebHistory("/wwjing/"),
  routes: [
    { path: "/office", name: "office", component: ChatWorkbenchView },
    { path: "/whaleland/", redirect: { name: "login" } },
    { path: "/whaleland/tools/transfer", name: "transfer", component: TransferView, meta: { requiresAuth: true } },
    {
      path: "/whaleland/bookmarks",
      name: "bookmarks",
      component: BookmarksView,
      meta: { requiresAuth: true, space: "star", title: "Whaleland" }
    },
    { path: "/whaleland/login", name: "login", component: LoginView },
    { path: "/:pathMatch(.*)*", name: "not-found", component: NotFoundView }
  ]
});

router.beforeEach((to) => {
  const isAuthenticated = Boolean(localStorage.getItem("wwjing_token"));

  if (to.meta.requiresAuth && !isAuthenticated) {
    return { name: "login", query: { redirect: to.fullPath } };
  }
  if (to.name === "login" && isAuthenticated) return { name: "transfer" };
});


export default router;
