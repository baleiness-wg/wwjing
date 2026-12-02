import { createApp } from "vue";
import ElementPlus from "element-plus";
import "element-plus/dist/index.css";
import App from "./App.vue";
import router from "./router.js";
import "../../shared/styles/index.css";

createApp(App).use(router).use(ElementPlus).mount("#app");

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}office/sw.js`, {
      scope: `${import.meta.env.BASE_URL}office/`,
      updateViaCache: "none"
    }).catch((error) => console.warn("Office 服务注册失败", error));
  });
}
