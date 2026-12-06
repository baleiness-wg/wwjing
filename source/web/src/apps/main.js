import { createApp } from "vue";
import ElementPlus from "element-plus";
import "element-plus/dist/index.css";
import App from "./App.vue";
import router from "./router.js";
import "../shared/styles/index.css";

createApp(App).use(router).use(ElementPlus).mount("#app");

const isOffice = window.location.pathname.startsWith(`${import.meta.env.BASE_URL}office/`);

async function removeLegacyRootWorker() {
  if (!navigator.serviceWorker?.getRegistrations) return;
  const legacyScope = new URL(import.meta.env.BASE_URL, window.location.origin).pathname;
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(
    registrations
      .filter((registration) => new URL(registration.scope).pathname === legacyScope)
      .map((registration) => registration.unregister())
  );
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    removeLegacyRootWorker().catch(() => {});
    const workerName = isOffice ? "office-sw.js" : "whaleland-sw.js";
     const workerScope = isOffice ? "office/" : "whaleland/";
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}${workerName}`, {
      scope: `${import.meta.env.BASE_URL}${workerScope}`,
      updateViaCache: "none"
    }).catch((error) => console.warn("Wwjing 服务注册失败", error));
  });
}
