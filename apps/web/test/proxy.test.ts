// Behaviour behind a tunnel / reverse proxy (TRUST_PROXY=1), as when sharing from your own computer.
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app";

const apps = {
  proxied: createApp({ dbFile: ":memory:", trustProxy: true }),
  direct: createApp({ dbFile: ":memory:" }),
};
const base: Record<string, string> = {};

beforeAll(async () => {
  for (const [k, a] of Object.entries(apps)) {
    await new Promise<void>((r) => a.server.listen(0, "127.0.0.1", () => r()));
    base[k] = `http://127.0.0.1:${(a.server.address() as AddressInfo).port}`;
  }
});
afterAll(() => Object.values(apps).forEach((a) => a.server.close()));

let n = 0;
const signup = (which: keyof typeof apps, headers: Record<string, string>) => {
  n++;
  return fetch(`${base[which]}/api/auth/signup`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-stacks": "1", ...headers },
    body: JSON.stringify({ email: `p${n}@example.com`, username: `player_${n}`, password: "river-tilt-42", ageConfirmed: true }),
  });
};
const tunnel = (ip: string) => ({ "cf-connecting-ip": ip, "x-forwarded-for": ip, "x-forwarded-proto": "https", "x-forwarded-host": "stacks.example.com", origin: "https://stacks.example.com" });

describe("behind a tunnel", () => {
  it("accepts the public address in the cross-site check and marks the cookie Secure", async () => {
    const r = await signup("proxied", tunnel("203.0.113.1"));
    expect(r.status).toBe(200);
    expect(r.headers.get("set-cookie")).toMatch(/; Secure/);
    expect(r.headers.get("strict-transport-security")).toMatch(/max-age/);
  });

  it("rate-limits each visitor by their real address, not the tunnel's", async () => {
    for (let i = 0; i < 12; i++) expect((await signup("proxied", tunnel(`198.51.100.${i + 1}`))).status).toBe(200);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await signup("proxied", tunnel("192.0.2.7"))).status);
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it("still blocks a different site", async () => {
    const r = await signup("proxied", { ...tunnel("203.0.113.9"), origin: "https://evil.example.net" });
    expect(r.status).toBe(403);
  });
});

describe("without TRUST_PROXY", () => {
  it("ignores forwarded headers, so they can't be faked", async () => {
    const r = await signup("direct", tunnel("203.0.113.2"));
    expect(r.status).toBe(403); // the forwarded host isn't trusted, so the origin doesn't match
    const ok = await signup("direct", { "x-forwarded-proto": "https" });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).not.toMatch(/Secure/);
  });
});
