import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const core = fileURLToPath(new URL("../../packages/core/src/index.ts", import.meta.url));

// Server build: one ESM file, Node built-ins stay external.
export default defineConfig({
  resolve: { alias: { "@poker/core": core } },
  build: {
    ssr: "server/main.ts",
    outDir: "dist",
    emptyOutDir: false,
    target: "node22",
    rollupOptions: { output: { entryFileNames: "server.mjs" } },
  },
});
