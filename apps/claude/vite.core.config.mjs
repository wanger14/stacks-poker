import { defineConfig } from "vite";
export default defineConfig({
  logLevel: "warn",
  build: {
    outDir: process.env.OUT,
    emptyOutDir: true,
    minify: true,
    lib: { entry: new URL("../../packages/core/src/index.ts", import.meta.url).pathname, name: "PokerCore", formats: ["iife"], fileName: () => "core.js" },
  },
});
