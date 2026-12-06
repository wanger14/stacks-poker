/** Tiny HTTP helpers: routing, JSON bodies, cookies, errors. No framework needed. */
import type { IncomingMessage, ServerResponse } from "node:http";

export class HttpError extends Error {
  constructor(public status: number, message: string, public field?: string) {
    super(message);
  }
}

export const bad = (message: string, field?: string) => new HttpError(400, message, field);
export const forbidden = (message = "You don't have access to that.") => new HttpError(403, message);
export const notFound = (message = "Not found.") => new HttpError(404, message);

export interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  params: Record<string, string>;
  query: URLSearchParams;
  body: Record<string, unknown>;
  ip: string;
  cookies: Record<string, string>;
  /** set by the auth layer */
  userId?: string;
  setCookie: (name: string, value: string, opts: { maxAge: number; secure: boolean }) => void;
}

type Handler = (ctx: Ctx) => unknown | Promise<unknown>;
interface Route { method: string; parts: string[]; handler: Handler; auth: boolean }

export class Router {
  routes: Route[] = [];
  add(method: string, path: string, handler: Handler, auth = true) {
    this.routes.push({ method, parts: path.split("/").filter(Boolean), handler, auth });
  }
  match(method: string, pathname: string): { route: Route; params: Record<string, string> } | undefined {
    const parts = pathname.split("/").filter(Boolean);
    for (const route of this.routes) {
      if (route.method !== method || route.parts.length !== parts.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      route.parts.forEach((p, i) => {
        if (p.startsWith(":")) params[p.slice(1)] = decodeURIComponent(parts[i]!);
        else if (p !== parts[i]) ok = false;
      });
      if (ok) return { route, params };
    }
    return undefined;
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export async function readJson(req: IncomingMessage, limit = 64 * 1024): Promise<Record<string, unknown>> {
  if (req.method === "GET" || req.method === "HEAD") return {};
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, "Request too large.");
    chunks.push(chunk as Buffer);
  }
  if (!size) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    return v as Record<string, unknown>;
  } catch {
    throw bad("Couldn't read the request.");
  }
}

export function sendJson(res: ServerResponse, status: number, data: unknown) {
  const body = JSON.stringify(data);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "content-length": Buffer.byteLength(body) });
  res.end(body);
}

// ---- input helpers -------------------------------------------------------
export const str = (v: unknown, field: string, max = 200): string => {
  if (typeof v !== "string") throw bad(`Missing ${field}.`, field);
  const s = v.trim();
  if (s.length > max) throw bad(`${field} is too long.`, field);
  return s;
};
export const optStr = (v: unknown, field: string, max = 200): string | undefined => (v == null || v === "" ? undefined : str(v, field, max));
export const int = (v: unknown, field: string, min = 0, max = 100_000_000): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw bad(`${field} must be a whole number between ${min} and ${max}.`, field);
  return v;
};
export const oneOf = <T extends string>(v: unknown, field: string, allowed: readonly T[]): T => {
  if (typeof v !== "string" || !allowed.includes(v as T)) throw bad(`${field} must be one of ${allowed.join(", ")}.`, field);
  return v as T;
};
