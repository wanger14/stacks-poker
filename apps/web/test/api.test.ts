import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app";

let base = "";
const clock = new Date("2026-12-05T20:00:00Z");
const { server, db } = createApp({ dbFile: ":memory:", now: () => clock });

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
const dave = client();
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
    const r = await alice.call("POST", "/api/friends/request", { username: "bob" }, {});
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
let roomId = "";
let ids: Record<string, string> = {};
const room = (c: ReturnType<typeof client>, id = roomId) => c.get(`/api/rooms/${id}`);

describe("friends", () => {
  it("adds friends by username; a request both ways becomes a friendship", async () => {
    expect((await signup(dave, "dave")).status).toBe(200);
    const me = async (c: ReturnType<typeof client>) => (await c.get("/api/me")).data.user.id as string;
    ids = { alice: await me(alice), bob: await me(bob), cara: await me(cara), dave: await me(dave) };
    expect((await alice.post("/api/friends/request", { username: "nobody_here" })).data.field).toBe("username");
    expect((await alice.post("/api/friends/request", { username: "alice" })).status).toBe(400);
    expect((await alice.post("/api/friends/request", { username: "@Bob" })).data.status).toBe("requested");
    expect((await bob.get("/api/me")).data.counts.friendRequests).toBe(1);
    expect((await bob.get("/api/friends")).data.incoming[0].username).toBe("alice");
    expect((await bob.post(`/api/friends/${ids.alice}/accept`)).status).toBe(200);
    await alice.post("/api/friends/request", { username: "cara" });
    expect((await cara.post("/api/friends/request", { username: "alice" })).data.status).toBe("friends");
    await bob.post("/api/friends/request", { username: "cara" });
    await cara.post(`/api/friends/${ids.bob}/accept`);
    expect((await alice.get("/api/friends")).data.friends.map((f: any) => f.username)).toEqual(["bob", "cara"]);
  });

  it("can decline or remove", async () => {
    await dave.post("/api/friends/request", { username: "bob" });
    expect((await bob.call("DELETE", `/api/friends/${ids.dave}`)).status).toBe(200);
    expect((await bob.get("/api/friends")).data.incoming).toEqual([]);
  });

  it("saves an e-Transfer email or phone", async () => {
    expect((await alice.call("PUT", "/api/me/etransfer", { handle: "not an email" })).data.field).toBe("handle");
    const r = await alice.call("PUT", "/api/me/etransfer", { handle: "Alice@Example.com", autodeposit: true });
    expect(r.data.etransfer).toEqual({ handle: "alice@example.com", autodeposit: true });
    await cara.call("PUT", "/api/me/etransfer", { handle: "cara@example.com" });
  });
});

describe("groups", () => {
  it("creates a group from friends only", async () => {
    expect((await alice.post("/api/groups", { name: "Friday", memberIds: [ids.dave] })).status).toBe(400);
    const r = await alice.post("/api/groups", { name: "Friday Night", currency: "CAD", memberIds: [ids.bob, ids.cara] });
    groupId = r.data.id;
    const g = (await bob.get(`/api/groups/${groupId}`)).data;
    expect(g.members.map((m: any) => m.username)).toEqual(["alice", "bob", "cara"]);
    expect((await bob.get("/api/groups")).data.groups[0].members).toBe(3);
  });

  it("keeps groups private", async () => {
    expect((await dave.get(`/api/groups/${groupId}`)).status).toBe(404);
    expect((await bob.post(`/api/groups/${groupId}/members`, { userId: ids.dave })).status).toBe(400);
  });
});

describe("game rooms", () => {
  it("creates a room with its settings and invites group members and a guest", async () => {
    const bad = await alice.post("/api/rooms", { groupId, buyInCents: 2000, chipsPerBuyIn: 1000, playerIds: [ids.dave] });
    expect(bad.status).toBe(400);
    const r = await alice.post("/api/rooms", {
      name: "Dec 5 game", groupId, buyInCents: 2000, chipsPerBuyIn: 1000, maxRebuys: 1, smallBlindCents: 10, bigBlindCents: 25,
      settleMode: "smart", playerIds: [ids.bob, ids.cara], guests: ["Dan"],
    });
    expect(r.status).toBe(200);
    roomId = r.data.id;
    const d = (await room(bob)).data;
    expect(d.room).toMatchObject({ currency: "CAD", buyInCents: 2000, chipsPerBuyIn: 1000, maxRebuys: 1, status: "open", settleMode: "smart" });
    expect(d.room.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(d.players.map((p: any) => p.name)).toEqual(["alice", "bob", "cara", "Dan"]);
    expect(d.totals.potCents).toBe(8000);
    expect(d.me).toMatchObject({ pid: ids.bob, isHost: false });
  });

  it("logs rebuys within the limit; players rebuy for themselves only", async () => {
    expect((await bob.post(`/api/rooms/${roomId}/buyin`, { playerId: ids.bob })).data.buyIns).toBe(2);
    expect((await bob.post(`/api/rooms/${roomId}/buyin`, { playerId: ids.bob })).data.error).toMatch(/1 rebuy/);
    expect((await bob.post(`/api/rooms/${roomId}/buyin`, { playerId: ids.cara })).status).toBe(403);
    expect((await alice.post(`/api/rooms/${roomId}/buyin`, { playerId: ids.cara, delta: -1 })).status).toBe(400);
    expect((await room(alice)).data.totals).toMatchObject({ buyIns: 5, potCents: 10000, chipsInPlay: 5000 });
  });

  it("only the host ends the game, then everyone enters chips", async () => {
    expect((await bob.post(`/api/rooms/${roomId}/chips`, { chips: 100 })).status).toBe(400);
    expect((await bob.post(`/api/rooms/${roomId}/end`)).status).toBe(403);
    expect((await alice.post(`/api/rooms/${roomId}/end`)).status).toBe(200);
    expect((await bob.post(`/api/rooms/${roomId}/buyin`, { playerId: ids.bob })).status).toBe(400);
    expect((await bob.get("/api/me")).data.counts.chipsNeeded).toBe(1);
    expect((await alice.post(`/api/rooms/${roomId}/chips`, { chips: 1500 })).data.settled).toBe(false);
    expect((await bob.post(`/api/rooms/${roomId}/chips`, { chips: 0 })).status).toBe(200);
    expect((await bob.post(`/api/rooms/${roomId}/chips`, { playerId: ids.cara, chips: 9 })).status).toBe(403);
    await cara.post(`/api/rooms/${roomId}/chips`, { chips: 2500 });
    const dan = (await room(alice)).data.players.find((p: any) => p.name === "Dan").pid;
    expect((await alice.post(`/api/rooms/${roomId}/chips`, { playerId: dan, chips: 900 })).data.settled).toBe(false);
    const d = (await room(alice)).data;
    expect(d.totals).toMatchObject({ allCounted: true, chipsCounted: 4900, difference: -100 });
    const s = await alice.post(`/api/rooms/${roomId}/settle`);
    expect(s.status).toBe(409);
    expect(s.data.error).toMatch(/4,900 chips but 5,000/);
    // Dan recounts: now it adds up and settles by itself.
    expect((await alice.post(`/api/rooms/${roomId}/chips`, { playerId: dan, chips: 1000 })).data.settled).toBe(true);
  });

  it("works out who pays whom with the fewest e-Transfers", async () => {
    const d = (await room(cara)).data;
    expect(d.room.status).toBe("settled");
    const net = Object.fromEntries(d.players.map((p: any) => [p.name, p.netCents]));
    expect(net).toEqual({ alice: 1000, bob: -4000, cara: 3000, Dan: 0 });
    expect(d.players.reduce((a: number, p: any) => a + p.outCents, 0)).toBe(10000);
    expect(d.transfers.map((t: any) => [t.fromName, t.toName, t.amountCents])).toEqual([["bob", "cara", 3000], ["bob", "alice", 1000]]);
    expect(d.transfers.find((t: any) => t.toName === "alice").etransfer).toEqual({ handle: "alice@example.com", autodeposit: true });
    expect(d.transfers[0].memo).toBe("Stacks Dec 5 game");
    expect(d.explanation[0]).toMatch(/2 transfers/);
  });

  it("the database refuses to change buy-ins or counts of a settled game", () => {
    expect(() => db.prepare("UPDATE room_buyins SET delta = 1").run()).toThrow(/append-only/);
    expect(() => db.prepare("UPDATE chip_counts SET chips = 1").run()).toThrow(/append-only/);
    expect(() => db.prepare("INSERT INTO chip_counts (id, room_id, pid, chips, created_by, created_at) VALUES ('x', ?, 'p', 1, 'p', 'now')").run(roomId)).toThrow(/Chip counts open/);
    expect(() => db.prepare("DELETE FROM chip_counts WHERE room_id = ?").run(roomId)).toThrow(/settled/);
  });

  it("transfers: payer marks sent, receiver confirms", async () => {
    const t = (await bob.get("/api/rooms")).data.transfers;
    expect(t.length).toBe(2);
    const toCara = t.find((x: any) => x.toName === "cara");
    expect((await alice.post(`/api/transfers/${toCara.id}`, { action: "sent" })).status).toBe(403);
    expect((await bob.post(`/api/transfers/${toCara.id}`, { action: "sent" })).data.status).toBe("sent");
    expect((await cara.get("/api/me")).data.counts.toConfirm).toBe(1);
    expect((await bob.post(`/api/transfers/${toCara.id}`, { action: "received" })).status).toBe(403);
    expect((await cara.post(`/api/transfers/${toCara.id}`, { action: "received" })).data.status).toBe("received");
    expect((await bob.get("/api/me")).data.counts.toPay).toBe(1);
    expect((await bob.get("/api/rooms")).data.transfers.length).toBe(1);
  });

  it("host can settle anyway when chips don't add up, and route payments through the host", async () => {
    const r = await alice.post("/api/rooms", { buyInCents: 1000, chipsPerBuyIn: 100, settleMode: "host", playerIds: [ids.bob, ids.cara] });
    const id = r.data.id;
    expect((await room(alice, id)).data.room.groupId).toBe(null);
    await alice.post(`/api/rooms/${id}/end`);
    await alice.post(`/api/rooms/${id}/chips`, { chips: 50 });
    await bob.post(`/api/rooms/${id}/chips`, { chips: 200 });
    await cara.post(`/api/rooms/${id}/chips`, { chips: 40 });
    expect((await alice.post(`/api/rooms/${id}/settle`)).status).toBe(409);
    expect((await alice.post(`/api/rooms/${id}/settle`, { acceptDifference: true })).status).toBe(200);
    const d = (await room(bob, id)).data;
    expect(d.room.chipNote).toMatch(/290 chips but 300/);
    expect(d.players.reduce((a: number, p: any) => a + p.outCents, 0)).toBe(3000);
    expect(d.players.reduce((a: number, p: any) => a + p.netCents, 0)).toBe(0);
    expect(d.transfers.every((t: any) => t.fromName === "alice" || t.toName === "alice")).toBe(true);
  });

  it("joins with a room code while the game is on, and can be deleted until settled", async () => {
    const id = (await alice.post("/api/rooms", { buyInCents: 500, chipsPerBuyIn: 500 })).data.id;
    const code = (await room(alice, id)).data.room.code;
    expect((await dave.get(`/api/rooms/${id}`)).status).toBe(404);
    expect((await dave.post("/api/rooms/join", { code: "ZZZZZZ" })).data.field).toBe("code");
    expect((await dave.post("/api/rooms/join", { code: code.toLowerCase() })).data.id).toBe(id);
    expect((await room(dave, id)).data.players.length).toBe(2);
    expect((await dave.call("DELETE", `/api/rooms/${id}`)).status).toBe(403);
    expect((await alice.call("DELETE", `/api/rooms/${id}`)).status).toBe(200);
    expect((await alice.call("DELETE", `/api/rooms/${roomId}`)).status).toBe(400);
  });

  it("group leaderboard ranks profit/loss over settled group games only", async () => {
    const g = (await cara.get(`/api/groups/${groupId}`)).data;
    expect(g.settledGames).toBe(1);
    expect(g.leaderboard.map((x: any) => [x.displayName, x.netCents, x.games])).toEqual([["cara", 3000, 1], ["alice", 1000, 1], ["bob", -4000, 1]]);
    expect(g.leaderboard[0]).toMatchObject({ wins: 1, bestCents: 3000 });
    expect(g.rooms.length).toBe(1);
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

  it("exports data without secrets", async () => {
    const ex = (await cara.get("/api/me/export")).data;
    expect(ex.user.username).toBe("cara");
    expect(ex.games.length).toBe(2);
    expect(JSON.stringify(ex)).not.toContain("scrypt");
  });

  it("changes password and deletes an account while keeping game history", async () => {
    expect((await cara.post("/api/me/password", { current: "wrong", next: "new-pass-777" })).status).toBe(400);
    expect((await cara.post("/api/me/password", { current: "river-tilt-42", next: "new-pass-777" })).status).toBe(200);
    expect((await cara.call("DELETE", "/api/me", { password: "new-pass-777" })).status).toBe(200);
    expect((await cara.get("/api/me")).status).toBe(401);
    expect((await room(alice)).data.players.map((p: any) => p.name)).toContain("Deleted player");
    expect((await alice.get("/api/friends")).data.friends.map((f: any) => f.username)).toEqual(["bob"]);
    expect((await alice.get(`/api/groups/${groupId}`)).data.members.length).toBe(2);
    expect((await client().post("/api/auth/login", { login: "cara@example.com", password: "new-pass-777" })).status).toBe(401);
  });
});
