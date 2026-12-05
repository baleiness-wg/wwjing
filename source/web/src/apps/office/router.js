import { createRouter, createWebHistory } from "vue-router";
import ChatWorkbenchView from "./views/ChatWorkbenchView.vue";

export default createRouter({
  history: createWebHistory("/wwjing/office/"),
  routes: [
    { path: "/", name: "office", component: ChatWorkbenchView },
    { path: "/:pathMatch(.*)*", redirect: { name: "office" } }
  ]
});
