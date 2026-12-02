// Builds dist/stacks.html: the Claude Artifact version of Stacks.
// packages/core is bundled (Vite, IIFE global `PokerCore`) and inlined into src/page.html.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const out = join(here, ".build");
execFileSync(join(root, "node_modules/.bin/vite"), ["build", "--config", join(here, "vite.core.config.mjs")], {
  stdio: "inherit", env: { ...process.env, OUT: out },
});
const core = readFileSync(join(out, "core.js"), "utf8").replace(/<\/script/gi, "<\\/script");
const page = readFileSync(join(here, "src/page.html"), "utf8");
if (!page.includes("/*CORE*/")) throw new Error("page.html is missing the /*CORE*/ marker");
mkdirSync(join(here, "dist"), { recursive: true });
writeFileSync(join(here, "dist/stacks.html"), page.replace("/*CORE*/", () => core));
console.log("Wrote apps/claude/dist/stacks.html");
