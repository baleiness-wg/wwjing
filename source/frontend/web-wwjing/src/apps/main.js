import { createApp } from "vue";
import ElementPlus from "element-plus";
import "element-plus/dist/index.css";
import App from "./App.vue";
import router from "./router.js";
import "../shared/styles/index.css";
import { getAppContext } from "../shared/utils/app-context.js";

createApp(App).use(router).use(ElementPlus).mount("#app");

const { appName, appBasePath } = getAppContext();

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
    if (!appName) return;
    navigator.serviceWorker.register(`${appBasePath}sw.js`, {
      scope: appBasePath,
      updateViaCache: "none"
    }).catch((error) => console.warn("Wwjing 服务注册失败", error));
  });
}
