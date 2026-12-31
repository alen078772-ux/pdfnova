import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { defineConfig } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const projRoot = resolve(root, "..", "..");

export default defineConfig({
  root,
  build: {
    outDir: resolve(root, "dist"),
    emptyOutDir: true,
    lib: {
      entry: resolve(root, "entry.ts"),
      name: "g665Harness",
      formats: ["iife"],
      fileName: "g665-harness.js",
    },
  },
  resolve: {
    alias: {
      "@": resolve(projRoot, "src"),
    },
  },
  server: {
    port: 3163,
  },
});
