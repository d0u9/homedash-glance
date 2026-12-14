import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import legacy from "@vitejs/plugin-legacy";
import { defineConfig, type PluginOption } from "vite";

const entries = {
  react: "/src/plugin-api/react.ts",
  "react/jsx-runtime": "/src/plugin-api/jsx-runtime.ts",
  "@homedash/plugin-api": "/src/plugin-api/index.ts",
};
const filename = (entry: string) => entry.split("/").at(-1)?.replace(".ts", "") ?? "";

// The legacy mode builds a second page for old TV browsers (Samsung Tizen
// 5.0 is Chromium M63): transpiled, polyfilled and with CSS lowered to that
// target. Dashboard routes serve it; plugins need import maps and do not
// load there.
function legacyPage(mode: string): PluginOption[] {
  if (mode !== "legacy") return [];
  return [
    legacy({ targets: ["chrome >= 63"], renderModernChunks: false }),
    // plugin-legacy drops the stylesheet of a legacy-only build, so the
    // legacy page links the main build's, which runs first.
    {
      name: "legacy-stylesheet",
      transformIndexHtml(html: string) {
        const main = readFileSync(new URL("./dist/index.html", import.meta.url), "utf8");
        const link = main.match(/<link rel="stylesheet"[^>]*>/)?.[0];
        if (!link) throw Error("build the main page first: no stylesheet in dist/index.html");
        return html.replace("</head>", `${link}\n</head>`);
      },
    },
  ];
}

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
    ...legacyPage(mode),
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
  base: mode === "legacy" ? "/legacy/" : "/",
  build: {
    outDir: mode === "legacy" ? "dist/legacy" : "dist",
    // CSS is lowered for the old engines too; the legacy page links it.
    cssTarget: mode === "legacy" ? undefined : "chrome63",
    emptyOutDir: true,
    rolldownOptions: {
      input:
        mode === "legacy"
          ? { app: "index.html" }
          : {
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
