/** Start the Stacks web server. Config comes from environment variables (see .env.example). */
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app";

const here = dirname(fileURLToPath(import.meta.url));
const dbFile = process.env.STACKS_DB ?? join(here, "..", "data", "stacks.db");
mkdirSync(dirname(dbFile), { recursive: true });
const port = Number(process.env.PORT ?? 8787);
const production = process.env.NODE_ENV === "production";

const { server } = createApp({
  dbFile,
  staticDir: process.env.STACKS_STATIC ?? join(here, "client"),
  secureCookies: production,
  trustProxy: process.env.TRUST_PROXY === "1",
});
// HOST=127.0.0.1 keeps the server private to this computer (used when sharing through a tunnel).
const host = process.env.HOST || undefined;
server.listen(port, host, () => console.log(`Stacks running on http://localhost:${port} (db: ${dbFile})`));
