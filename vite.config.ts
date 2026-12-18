import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  plugins: [tailwindcss()],
  build: {
    rollupOptions: {
      output: { manualChunks: { leaflet: ["leaflet"] } },
    },
  },
  server: {
    proxy: {
      "/api": { target: "http://127.0.0.1:3019", rewrite: (p) => p.slice(4) },
    },
  },
});
