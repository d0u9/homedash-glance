import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const entries = {
  react: "/src/plugin-api/react.ts",
  "react/jsx-runtime": "/src/plugin-api/jsx-runtime.ts",
  "@homedash/plugin-api": "/src/plugin-api/index.ts",
};
const filename = (entry: string) => entry.split("/").at(-1)?.replace(".ts", "") ?? "";

export default defineConfig(({ command, mode }) => ({
  resolve: {
    dedupe: ["react", "react-dom"],
    alias:
      mode === "test"
        ? {
            "@homedash/plugin-api": fileURLToPath(
              new URL("./src/plugin-api/index.ts", import.meta.url),
            ),
          }
        : undefined,
  },
  plugins: [
    {
      name: "plugin-host-map",
      transformIndexHtml: {
        order: "pre",
        handler(html) {
          const imports = Object.fromEntries(
            Object.entries(entries).map(([key, file]) => [
              key,
              command === "serve" ? file : `/host/${filename(file)}.js`,
            ]),
          );
          return html.replace(
            "<!-- plugin-imports -->",
            `<script type="importmap">${JSON.stringify({ imports })}</script>`,
          );
        },
      },
    },
  ],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        app: "index.html",
        ...Object.fromEntries(
          Object.values(entries).map((file) => [filename(file), file.slice(1)]),
        ),
      },
      preserveEntrySignatures: "strict",
      output: {
        entryFileNames: (chunk) =>
          chunk.name === "app" ? "assets/[name]-[hash].js" : "host/[name].js",
      },
    },
  },
  server: {
    proxy: Object.fromEntries(
      ["/api", "/plugins", "/files"].map((prefix) => [
        prefix,
        { target: "http://127.0.0.1:8080", changeOrigin: true },
      ]),
    ),
  },
}));
