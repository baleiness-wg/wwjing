import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = dirname(fileURLToPath(import.meta.url));
const appsDir = resolve(rootDir, "src/apps");

export default defineConfig({
  root: appsDir,
  base: "/wwjing/",
  publicDir: resolve(rootDir, "public"),
  plugins: [vue()],
  build: {
    outDir: resolve(rootDir, "dist"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        whaleland: resolve(appsDir, "whaleland/index.html"),
        office: resolve(appsDir, "office/index.html")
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
