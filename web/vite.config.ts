import { defineConfig } from "vite";

// The Go binary embeds dist/. In development, `npm run dev` proxies the API
// to a running homedash-glance on 127.0.0.1:8080.
export default defineConfig({
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    proxy: { "/api": { target: "http://127.0.0.1:8080", changeOrigin: true } },
  },
});
