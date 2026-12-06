import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const core = fileURLToPath(new URL("../../packages/core/src/index.ts", import.meta.url));

// Client build: src/ -> dist/client. `pnpm dev` proxies /api to a running server on :8787.
export default defineConfig({
  root: "src",
  publicDir: "../public",
  resolve: { alias: { "@poker/core": core } },
  build: { outDir: "../dist/client", emptyOutDir: true, target: "es2022" },
  server: { proxy: { "/api": "http://localhost:8787" } },
  test: { root: ".", include: ["test/**/*.test.ts"], testTimeout: 20_000 },
});
