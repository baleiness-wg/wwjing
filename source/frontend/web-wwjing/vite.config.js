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
      "/api/": {
        target: "http://127.0.0.1:3000"
      },
      "/auth/": {
        target: "http://127.0.0.1:3007",
        rewrite: (path) => path.replace(/^\/auth/, "")
      },
      "/wwj/": {
        target: "http://127.0.0.1:3008",
        ws: true,
        rewrite: (path) => path.replace(/^\/wwj/, "")
      }
    }
  }
});
