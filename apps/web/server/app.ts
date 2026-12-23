/** HTTP server: API + the built web app, with security headers. */
import { createServer, type Server } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { sessionUser, SESSION_COOKIE } from "./auth";
import { openDb, type DB } from "./db";
import { HttpError, parseCookies, readJson, sendJson, type Ctx } from "./http";
import { buildRoutes } from "./routes";

export interface AppOptions {
  dbFile: string;
  /** folder with the built client (index.html, assets/) */
  staticDir?: string;
  now?: () => Date;
  secureCookies?: boolean;
  /** trust X-Forwarded-For (behind a proxy) */
  trustProxy?: boolean;
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json", ".json": "application/json",
};

const SECURITY_HEADERS = {
  "content-security-policy": "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

export function createApp(opts: AppOptions): { server: Server; db: DB } {
  const db = openDb(opts.dbFile);
  const now = opts.now ?? (() => new Date());
  const secure = opts.secureCookies ?? false;
  const router = buildRoutes({ db, now, secureCookies: secure });
  const staticRoot = opts.staticDir ? resolve(opts.staticDir) : undefined;

  const server = createServer(async (req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    // Behind a tunnel or reverse proxy, the proxy tells us the visitor's real address, host and scheme.
    const proxied = (name: string) => (opts.trustProxy ? String(req.headers[name] ?? "").split(",")[0]!.trim() : "");
    const viaHttps = secure || proxied("x-forwarded-proto") === "https";
    if (viaHttps) res.setHeader("strict-transport-security", "max-age=31536000; includeSubDomains");
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (url.pathname.startsWith("/api/")) {
        const method = req.method ?? "GET";
        if (method !== "GET") {
          // CSRF guard: browsers can't send this header cross-site without a CORS preflight we never allow.
          if (req.headers["x-stacks"] !== "1") throw new HttpError(403, "Missing request header.");
          const origin = req.headers.origin;
          const hosts = [req.headers.host, proxied("x-forwarded-host")].filter(Boolean);
          if (origin && !hosts.includes(new URL(origin).host)) throw new HttpError(403, "Cross-site request blocked.");
        }
        const match = router.match(method, url.pathname);
        if (!match) throw new HttpError(404, "Not found.");
        const cookies = parseCookies(req.headers.cookie);
        const forwarded = proxied("cf-connecting-ip") || proxied("x-forwarded-for");
        const ctx: Ctx = {
          req, res, params: match.params, query: url.searchParams, body: await readJson(req), cookies,
          ip: forwarded || req.socket.remoteAddress || "unknown",
          setCookie: (name, value, o) => {
            const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${o.maxAge}`];
            if (o.secure || viaHttps) parts.push("Secure");
            res.appendHeader("set-cookie", parts.join("; "));
          },
        };
        ctx.userId = sessionUser(db, cookies[SESSION_COOKIE], now());
        if (match.route.auth && !ctx.userId) throw new HttpError(401, "Please log in.");
        const data = await match.route.handler(ctx);
        return sendJson(res, 200, data ?? { ok: true });
      }
      if (!staticRoot) throw new HttpError(404, "Not found.");
      // static files; unknown paths fall back to index.html (hash routing)
      const safe = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, "");
      let file = join(staticRoot, safe);
      if (!file.startsWith(staticRoot) || !existsSync(file) || statSync(file).isDirectory()) file = join(staticRoot, "index.html");
      const ext = extname(file);
      res.writeHead(200, {
        "content-type": TYPES[ext] ?? "application/octet-stream",
        "cache-control": file.includes(`${join(staticRoot, "assets")}`) ? "public, max-age=31536000, immutable" : "no-cache",
      });
      res.end(readFileSync(file));
    } catch (e) {
      if (e instanceof HttpError) return sendJson(res, e.status, { error: e.message, field: e.field });
      console.error(e);
      sendJson(res, 500, { error: "Something went wrong on our side. Try again." });
    }
  });
  return { server, db };
}
