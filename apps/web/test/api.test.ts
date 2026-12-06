import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app";

let base = "";
let clock = new Date("2026-12-05T20:00:00Z");
const { server, db } = createApp({ dbFile: ":memory:", now: () => clock });
const advance = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));

beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
});

/** A tiny browser: keeps its own session cookie. */
function client() {
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = { "x-stacks": "1" }) => {
    const res = await fetch(base + path, {
      method,
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...(method === "GET" ? {} : headers) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0]!.endsWith("=") ? "" : set.split(";")[0]!;
    return { status: res.status, data: (await res.json()) as Record<string, any>, headers: res.headers };
  };
  return { call, get: (p: string) => call("GET", p), post: (p: string, b?: unknown) => call("POST", p, b ?? {}) };
}

const alice = client();
const bob = client();
const cara = client();
const signup = (c: ReturnType<typeof client>, username: string) =>
  c.post("/api/auth/signup", { email: `${username}@example.com`, username, password: "river-tilt-42", ageConfirmed: true });

describe("accounts", () => {
  it("signs up with email, username and password", async () => {
    const r = await signup(alice, "alice");
    expect(r.status).toBe(200);
    expect(r.data.user.username).toBe("alice");
    expect(r.headers.get("set-cookie")).toMatch(/stacks_session=.+HttpOnly; SameSite=Lax/);
    expect((await signup(bob, "bob")).status).toBe(200);
    expect((await signup(cara, "cara")).status).toBe(200);
  });

  it("stores only a scrypt hash, never the password", () => {
    const row = db.prepare("SELECT password_hash FROM users WHERE username = 'alice'").get() as { password_hash: string };
    expect(row.password_hash).toMatch(/^scrypt\$/);
    expect(row.password_hash).not.toContain("river-tilt-42");
  });

  it("rejects bad sign-ups with a field to highlight", async () => {
    const c = client();
    const cases: [Record<string, unknown>, string][] = [
      [{ email: "nope", username: "zed", password: "river-tilt-42", ageConfirmed: true }, "email"],
      [{ email: "z@example.com", username: "a b", password: "river-tilt-42", ageConfirmed: true }, "username"],
      [{ email: "z@example.com", username: "zed", password: "short", ageConfirmed: true }, "password"],
      [{ email: "z@example.com", username: "zed", password: "river-tilt-42" }, "ageConfirmed"],
      [{ email: "ALICE@example.com", username: "zed", password: "river-tilt-42", ageConfirmed: true }, "email"],
      [{ email: "z@example.com", username: "ALICE", password: "river-tilt-42", ageConfirmed: true }, "username"],
    ];
    for (const [body, field] of cases) {
      const r = await c.post("/api/auth/signup", body);
      expect(r.status).toBe(400);
      expect(r.data.field).toBe(field);
    }
  });

  it("logs in with username or email, out again, and protects the API", async () => {
    const c = client();
    expect((await c.get("/api/me")).status).toBe(401);
    expect((await c.post("/api/auth/login", { login: "alice", password: "wrong-password" })).status).toBe(401);
    expect((await c.post("/api/auth/login", { login: "Alice@Example.com", password: "river-tilt-42" })).status).toBe(200);
    expect((await c.get("/api/me")).data.user.username).toBe("alice");
    await c.post("/api/auth/logout");
    expect((await c.get("/api/me")).status).toBe(401);
  });

  it("blocks writes without the CSRF header", async () => {
    const r = await alice.call("POST", "/api/groups", { name: "x" }, {});
    expect(r.status).toBe(403);
  });

  it("rate-limits password guessing", async () => {
    const c = client();
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await c.post("/api/auth/login", { login: "cara", password: "nope-nope-nope" })).status;
    expect(last).toBe(429);
  });
});

let groupId = "";
let gameId = "";
const ids: Record<string, string> = {};

describe("groups and games", () => {
  it("creates a group and others join with the invite code", async () => {
    const g = await alice.post("/api/groups", { name: "Friday Night", currency: "CAD" });
    groupId = g.data.id;
    const detail = await alice.get(`/api/groups/${groupId}`);
    const code = detail.data.group.inviteCode as string;
    expect(code).toMatch(/^[A-Z2-9]{8}$/);
    expect((await bob.get(`/api/groups/${groupId}`)).status).toBe(404); // not a member yet
    expect((await bob.post("/api/groups/join", { code: code.toLowerCase() })).data.id).toBe(groupId);
    await cara.post("/api/groups/join", { code });
    const members = (await alice.get(`/api/groups/${groupId}`)).data.members as { id: string; username: string }[];
    expect(members.map((m) => m.username)).toEqual(["alice", "bob", "cara"]);
    for (const m of members) ids[m.username] = m.id;
  });

  it("saves payment methods with validation", async () => {
    expect((await alice.call("PUT", "/api/me/payment-methods", { methods: [{ kind: "interac", handle: "nope" }] })).status).toBe(400);
    const r = await alice.call("PUT", "/api/me/payment-methods", { methods: [{ kind: "interac", handle: "Alice@Example.com", autodeposit: true }, { kind: "paypal", handle: "AliceT" }] });
    expect(r.data.methods).toEqual([
      { kind: "interac", handle: "alice@example.com", autodeposit: true, preferred: true },
      { kind: "paypal", handle: "AliceT", autodeposit: false, preferred: false },
    ]);
  });

  it("runs a full game: rebuy, cash-outs, discrepancy, end, confirm, verify", async () => {
    const g = await bob.post(`/api/groups/${groupId}/games`, {
      name: "Dec 5", defaultBuyInCents: 2000, bigBlindCents: 50, centsPerChip: 25,
      players: [{ userId: ids.alice }, { userId: ids.bob }, { userId: ids.cara }, { guestName: "Dan" }],
    });
    gameId = g.data.id;
    let s = (await alice.get(`/api/games/${gameId}`)).data;
    const dan = s.players.find((p: any) => p.guestName === "Dan").pid as string;
    expect(s.balance.potCents).toBe(8000);
    await alice.post(`/api/games/${gameId}/entries`, { playerId: ids.bob, kind: "rebuy", amountCents: 2000 });
    // undo a mistaken rebuy with a correction row (append-only)
    const wrong = await alice.post(`/api/games/${gameId}/entries`, { playerId: ids.cara, kind: "rebuy", amountCents: 2000 });
    await alice.post(`/api/games/${gameId}/entries`, { playerId: ids.cara, kind: "rebuy", amountCents: 0, correctsEntryId: wrong.data.id });
    expect((await alice.post(`/api/games/${gameId}/end`, {})).status).toBe(400); // nobody cashed out yet
    advance(150);
    for (const [pid, cents] of [[ids.alice, 3500], [ids.bob, 2500], [ids.cara, 2000], [dan, 500]] as const) {
      expect((await alice.post(`/api/games/${gameId}/entries`, { playerId: pid, kind: "cash_out", amountCents: cents })).status).toBe(200);
    }
    expect((await alice.post(`/api/games/${gameId}/entries`, { playerId: dan, kind: "cash_out", amountCents: 600 })).status).toBe(400);
    s = (await alice.get(`/api/games/${gameId}`)).data;
    expect(s.balance.gapCents).toBe(-1500); // $15 short
    expect((await alice.post(`/api/games/${gameId}/end`, {})).status).toBe(400);
    await alice.post(`/api/games/${gameId}/resolve-gap`, { type: "split_evenly" });
    expect((await alice.post(`/api/games/${gameId}/end`, { settleMode: "tab" })).data.error).toMatch(/everyone has an account/);
    const end = await alice.post(`/api/games/${gameId}/end`, { settleMode: "fewest" });
    expect(end.status).toBe(200);
    expect((await alice.post(`/api/games/${gameId}/entries`, { playerId: dan, kind: "rebuy", amountCents: 2000 })).status).toBe(400);
    s = (await bob.get(`/api/games/${gameId}`)).data;
    expect(s.game.status).toBe("ended");
    expect(s.payments.reduce((a: number, p: any) => a + p.amountCents, 0)).toBeGreaterThan(0);
    expect(s.verification.verified).toBe(false);
    for (const c of [alice, bob]) await c.post(`/api/games/${gameId}/confirm`);
    expect((await alice.get(`/api/games/${gameId}`)).data.game.verified).toBe(false);
    await cara.post(`/api/games/${gameId}/confirm`);
    s = (await alice.get(`/api/games/${gameId}`)).data;
    expect(s.game.verified).toBe(true);
    expect(s.verification.issues).toEqual([]);
    // notifications reached the other players
    const notes = (await cara.get("/api/notifications")).data.notifications as { text: string }[];
    expect(notes.some((n) => /ended/.test(n.text))).toBe(true);
  });

  it("the database refuses to edit or delete ledger rows of a finished game", () => {
    expect(() => db.prepare("UPDATE entries SET amount_cents = 1").run()).toThrow(/append-only/);
    expect(() => db.prepare("DELETE FROM entries WHERE game_id = ?").run(gameId)).toThrow(/cannot be deleted/);
  });

  it("payments: only the payer marks sent, only the receiver confirms, reminders are rate-limited", async () => {
    const s = (await alice.get(`/api/games/${gameId}`)).data;
    const pay = s.payments.find((p: any) => p.toUser === ids.alice && p.fromUser) as { id: string; fromUser: string };
    expect(pay).toBeTruthy();
    const payer = pay.fromUser === ids.bob ? bob : cara;
    expect((await alice.post(`/api/payments/${pay.id}/action`, { action: "mark_sent" })).status).toBe(403);
    expect((await alice.post(`/api/payments/${pay.id}/remind`)).status).toBe(200);
    expect((await alice.post(`/api/payments/${pay.id}/remind`)).status).toBe(429);
    const mine = (await payer.get("/api/payments")).data;
    const row = mine.payments.find((p: any) => p.id === pay.id);
    expect(row.receiverMethods[0]).toMatchObject({ kind: "interac", handle: "alice@example.com", autodeposit: true });
    expect(row.memo).toBe("Stacks Dec 5 game");
    expect(mine.summary.iOweCents).toBeGreaterThan(0);
    expect((await payer.post(`/api/payments/${pay.id}/action`, { action: "mark_sent", method: "interac" })).data.status).toBe("marked_sent");
    expect((await payer.post(`/api/payments/${pay.id}/action`, { action: "confirm_received" })).status).toBe(403);
    advance(60);
    expect((await alice.post(`/api/payments/${pay.id}/action`, { action: "confirm_received" })).data.status).toBe("confirmed_received");
    const after = (await payer.get("/api/payments")).data;
    expect(after.summary.medianHoursToPay).toBe(1);
  });

  it("group tab: games carry over and settle in one go", async () => {
    for (const nets of [[3000, 1000, 2000], [1500, 3500, 1000]]) {
      const g = await alice.post(`/api/groups/${groupId}/games`, { name: "Tab game", defaultBuyInCents: 2000, players: [{ userId: ids.alice }, { userId: ids.bob }, { userId: ids.cara }] });
      advance(90);
      const outs = [ids.alice, ids.bob, ids.cara];
      for (let i = 0; i < 3; i++) await bob.post(`/api/games/${g.data.id}/entries`, { playerId: outs[i], kind: "cash_out", amountCents: nets[i] });
      expect((await bob.post(`/api/games/${g.data.id}/end`, { settleMode: "tab" })).status).toBe(200);
      expect((await bob.get(`/api/games/${g.data.id}`)).data.payments).toEqual([]);
    }
    let tab = (await cara.get(`/api/groups/${groupId}/tab`)).data;
    expect(tab.gameCount).toBe(2);
    // alice +1000-500 = +500, bob -1000+1500 = +500, cara 0-1000 = -1000
    expect(tab.balances.map((b: any) => [b.name, b.netCents])).toEqual(
      [["alice", 500], ["bob", 500], ["cara", -1000]].sort((a, b) => (ids[a[0] as string]! < ids[b[0] as string]! ? -1 : 1)),
    );
    expect((await cara.post(`/api/groups/${groupId}/tab/settle`)).data.payments).toBe(2);
    expect((await cara.post(`/api/groups/${groupId}/tab/settle`)).status).toBe(400); // open payments first
    tab = (await cara.get(`/api/groups/${groupId}/tab`)).data;
    expect(tab.plan).toEqual([]);
    expect(tab.payments).toHaveLength(2);
  });

  it("leaderboard is opt-in and shows progress toward the minimum", async () => {
    await alice.call("PATCH", `/api/groups/${groupId}/me`, { onBoard: true });
    const lb = (await alice.get(`/api/groups/${groupId}/leaderboard?metric=edge`)).data;
    expect(lb.rows).toEqual([]); // nobody has 5 verified sessions yet
    expect(lb.me).toMatchObject({ optedIn: true, sessions: 1, ready: false });
  });

  it("keeps groups private", async () => {
    const eve = client();
    await signup(eve, "eve");
    expect((await eve.get(`/api/games/${gameId}`)).status).toBe(404);
    expect((await eve.get(`/api/groups/${groupId}/tab`)).status).toBe(404);
    const pay = (await alice.get(`/api/games/${gameId}`)).data.payments[0];
    expect((await eve.post(`/api/payments/${pay.id}/action`, { action: "mark_sent" })).status).toBe(404);
  });
});

describe("learning and account management", () => {
  it("saves lesson and trainer progress", async () => {
    await bob.post("/api/learn/lesson", { lessonId: "what-is-poker", score: 80 });
    await bob.post("/api/learn/lesson", { lessonId: "what-is-poker", score: 60 });
    await bob.post("/api/learn/trainer", { kind: "pot_odds", correct: true });
    await bob.post("/api/learn/trainer", { kind: "pot_odds", correct: false });
    const p = (await bob.get("/api/learn/progress")).data;
    expect(p.lessons["what-is-poker"]).toBe(80);
    expect(p.trainer.pot_odds).toEqual({ attempts: 2, correct: 1 });
  });

  it("exports data and lists sessions", async () => {
    const ex = (await cara.get("/api/me/export")).data;
    expect(ex.user.username).toBe("cara");
    expect(JSON.stringify(ex)).not.toContain("scrypt");
    expect((await cara.get("/api/me/sessions")).data.sessions.length).toBe(3);
  });

  it("changes password and deletes an account while keeping game history", async () => {
    expect((await cara.post("/api/me/password", { current: "wrong", next: "new-pass-777" })).status).toBe(400);
    expect((await cara.post("/api/me/password", { current: "river-tilt-42", next: "new-pass-777" })).status).toBe(200);
    expect((await cara.call("DELETE", "/api/me", { password: "new-pass-777" })).status).toBe(200);
    expect((await cara.get("/api/me")).status).toBe(401);
    const s = (await alice.get(`/api/games/${gameId}`)).data;
    expect(s.players.map((p: any) => p.name)).toContain("Deleted player");
    expect((await client().post("/api/auth/login", { login: "cara@example.com", password: "new-pass-777" })).status).toBe(401);
  });
});
