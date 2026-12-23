#!/usr/bin/env node
// Share Stacks from this computer: starts the app privately on this machine and opens a free
// Cloudflare Tunnel so friends anywhere get an https:// link. Stop with Ctrl+C.
//
//   pnpm --filter @poker/web share
//
// Needs `cloudflared` (free, no account): macOS `brew install cloudflared`,
// Windows `winget install --id Cloudflare.cloudflared`, Linux: see the README.
// For a link that never changes, set TUNNEL_TOKEN to a named tunnel's token (see the README).
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const serverFile = join(here, "..", "dist", "server.mjs");
const port = process.env.PORT || "8787";
const children = [];
let stopping = false;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill();
  setTimeout(() => process.exit(code), 300);
}
process.on("SIGINT", () => { console.log("\nStopping Stacks. Your data is saved in apps/web/data/."); stop(0); });
process.on("SIGTERM", () => stop(0));

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 5)) {
  console.error(`Stacks needs Node.js 22.5 or newer (you have ${process.versions.node}). Get the LTS version from nodejs.org.`);
  process.exit(1);
}
if (!existsSync(serverFile)) {
  console.error("The app isn't built yet. Run: pnpm --filter @poker/web build");
  process.exit(1);
}

// 1. The app, reachable only from this computer. The tunnel is the only way in from outside,
//    so it's safe to trust the visitor details the tunnel passes along.
const app = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", serverFile], {
  env: { ...process.env, HOST: "127.0.0.1", PORT: port, TRUST_PROXY: "1" },
  stdio: ["ignore", "pipe", "inherit"],
});
children.push(app);
app.on("exit", (code) => { if (!stopping) { console.error(`The app stopped (code ${code}).`); stop(1); } });

await new Promise((resolve) => {
  app.stdout.on("data", (d) => {
    const text = String(d);
    process.stdout.write(text);
    if (text.includes("Stacks running")) resolve();
  });
});

// 2. The tunnel.
const named = !!process.env.TUNNEL_TOKEN;
const args = named ? ["tunnel", "--no-autoupdate", "run"] : ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${port}`];
console.log(named ? "Connecting your named Cloudflare Tunnel…" : "Opening a free Cloudflare Tunnel…");
const tunnel = spawn("cloudflared", args, { stdio: ["ignore", "pipe", "pipe"] });
children.push(tunnel);

tunnel.on("error", (e) => {
  if (e.code === "ENOENT") {
    console.error([
      "",
      "cloudflared isn't installed. It's free and needs no account:",
      "  macOS:   brew install cloudflared",
      "  Windows: winget install --id Cloudflare.cloudflared   (then open a new terminal)",
      "  Linux:   https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/",
      "Then run this again.",
    ].join("\n"));
  } else console.error("Couldn't start cloudflared:", e.message);
  stop(1);
});
tunnel.on("exit", (code) => { if (!stopping) { console.error(`The tunnel closed (code ${code}). Run this again to reopen it.`); stop(1); } });

let announced = false;
const announce = (url) => {
  if (announced) return;
  announced = true;
  const line = "─".repeat(Math.max(48, url.length + 4));
  console.log([
    "", line, "  Stacks is online. Send this link to your friends:", "", `  ${url}`, "",
    "  Keep this window open and your computer awake; closing it takes the app offline.",
    named ? "  This link stays the same every time." : "  The link changes each time you start this, so share the new one.",
    "  Press Ctrl+C to stop.", line, "",
  ].join("\n"));
};
const watch = (stream) => stream.on("data", (d) => {
  const text = String(d);
  const quick = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (quick) announce(quick[0]);
  else if (named && /Registered tunnel connection/.test(text)) announce(process.env.STACKS_URL || "your tunnel's hostname (set in Cloudflare)");
  if (/ERR|error/i.test(text) && !/no such host|context canceled/i.test(text) && process.env.DEBUG_TUNNEL) process.stderr.write(text);
});
watch(tunnel.stdout);
watch(tunnel.stderr);
setTimeout(() => {
  if (!announced && !stopping) console.log("Still waiting for the tunnel… check your internet connection. (Set DEBUG_TUNNEL=1 to see its log.)");
}, 30000);
