import { createApp } from "vue";
import ElementPlus from "element-plus";
import "element-plus/dist/index.css";
import App from "./App.vue";
import router from "./router.js";
import "../shared/styles/index.css";

createApp(App).use(router).use(ElementPlus).mount("#app");

const isOffice = window.location.pathname.startsWith(`${import.meta.env.BASE_URL}office`);
const manifestLink = document.querySelector('link[rel="manifest"]');
const faviconLink = document.querySelector('link[rel="icon"]');
if (isOffice) {
  manifestLink?.setAttribute("href", `${import.meta.env.BASE_URL}office-manifest.webmanifest`);
  faviconLink?.setAttribute("href", `${import.meta.env.BASE_URL}office-excel.svg`);
  document.title = "Wwjing Office";
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const workerName = isOffice ? "office-sw.js" : "whaleland-sw.js";
    const workerScope = isOffice ? "office/" : "whaleland/";
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}${workerName}`, {
      scope: `${import.meta.env.BASE_URL}${workerScope}`,
      updateViaCache: "none"
    }).catch((error) => console.warn("Wwjing 服务注册失败", error));
  });
}
