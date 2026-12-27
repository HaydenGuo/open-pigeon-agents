import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  root: ".",
  publicDir: "public",
  server: {
    host: true,
    port: 5173,
    proxy: {
      "/ws": {
        target: "ws://127.0.0.1:3001",
        ws: true,
      },
      "/api": "http://127.0.0.1:3001",
    },
  },
  build: {
    outDir: "dist",
    target: "es2020",
    sourcemap: false,
  },
});
