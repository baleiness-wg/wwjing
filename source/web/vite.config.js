import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: "/wwjing/",
  plugins: [vue()],
  build: {
    rollupOptions: {
      input: {
        whaleland: resolve(rootDir, "whaleland/index.html"),
        office: resolve(rootDir, "office/index.html")
      }
    }
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    proxy: {
      "/api": "http://8.141.0.36:3000"
    }
  }
});
