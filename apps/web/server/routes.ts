/**
 * Every API route. Money rules come from @poker/core, so the server is the authority:
 * the browser can preview, but only these handlers write.
 *
 * The app: add friends, put friends in groups, open a game room with its settings, log rebuys,
 * everyone enters their chip count at the end, and Stacks works out who e-Transfers whom.
 */
import {
  chipPayouts, emailOk, formatMoney, settleSmart, settlementMemo, settleThroughHost, validateHandle, validatePassword, validateUsername,
  type Payment,
} from "@poker/core";
import { createSession, endSession, hashPassword, newId, RateLimiter, SESSION_COOKIE, SESSION_DAYS, verifyPassword } from "./auth";
import { tx, type DB } from "./db";
import { bad, forbidden, HttpError, int, notFound, oneOf, optStr, Router, str, type Ctx } from "./http";

export const APP_NAME = "Stacks";
const MAX_PLAYERS = 20;

type Row = Record<string, unknown>;

export interface Deps {
  db: DB;
  now: () => Date;
  secureCookies: boolean;
}

export function buildRoutes(deps: Deps): Router {
  const { db } = deps;
  const r = new Router();
  const iso = () => deps.now().toISOString();
  const get = <T = Row>(sql: string, ...p: unknown[]) => db.prepare(sql).get(...(p as never[])) as T | undefined;
  const all = <T = Row>(sql: string, ...p: unknown[]) => db.prepare(sql).all(...(p as never[])) as T[];
  const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...(p as never[]));

  const loginIpLimit = new RateLimiter(30, 15 * 60_000);
  const loginNameLimit = new RateLimiter(10, 15 * 60_000);
  const signupLimit = new RateLimiter(10, 60 * 60_000);
  const friendLimit = new RateLimiter(60, 60 * 60_000);

  // ---------------------------------------------------------------- helpers
  const me = (c: Ctx) => c.userId!;
  const nameOf = (u: Row) => (u.deleted_at ? "Deleted player" : (u.display_name as string));
  const person = (u: Row) => ({ id: u.id as string, username: u.username as string, displayName: nameOf(u) });
  const money = (cents: number, cur: string) => formatMoney(cents, cur);
  const pair = (a: string, b: string) => (a < b ? [a, b] : [b, a]) as [string, string];
  const areFriends = (a: string, b: string) => !!get("SELECT 1 FROM friendships WHERE user_low = ? AND user_high = ? AND status = 'accepted'", ...pair(a, b));
  const etransferOf = (userId: string | null) => {
    if (!userId) return null;
    const m = get<{ handle: string; autodeposit: number }>("SELECT handle, autodeposit FROM payment_methods WHERE user_id = ? AND kind = 'interac'", userId);
    return m ? { handle: m.handle, autodeposit: !!m.autodeposit } : null;
  };
  const inviteCode = () => {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    for (;;) {
      const bytes = Buffer.from(newId(8), "base64url");
      const code = [...bytes].slice(0, 6).map((b) => alphabet[b % alphabet.length]).join("");
      if (!get("SELECT 1 FROM rooms WHERE code = ?", code)) return code;
    }
  };

  // ---------------------------------------------------------------- auth
  const startSession = (c: Ctx, userId: string) => {
    const token = createSession(db, userId, deps.now());
    c.setCookie(SESSION_COOKIE, token, { maxAge: SESSION_DAYS * 86400, secure: deps.secureCookies });
  };

  r.add("POST", "/api/auth/signup", async (c) => {
    if (!signupLimit.take(c.ip)) throw new HttpError(429, "Too many sign-ups from here. Try again later.");
    const email = str(c.body.email, "email", 254).toLowerCase();
    const username = str(c.body.username, "username", 40);
    const password = typeof c.body.password === "string" ? c.body.password : "";
    if (!emailOk(email)) throw bad("Enter a valid email address.", "email");
    const u = validateUsername(username);
    if (!u.ok) throw bad(u.message, "username");
    const pw = validatePassword(password, { username, email });
    if (!pw.ok) throw bad(pw.message!, "password");
    if (c.body.ageConfirmed !== true) throw bad("Please confirm you're old enough to play poker where you live.", "ageConfirmed");
    if (get("SELECT 1 FROM users WHERE email = ?", email)) throw bad("An account with that email already exists. Try logging in.", "email");
    if (get("SELECT 1 FROM users WHERE username = ?", username)) throw bad("That username is taken.", "username");
    const hash = await hashPassword(password);
    const id = newId();
    run("INSERT INTO users (id, email, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, email, username, username, hash, iso());
    startSession(c, id);
    return { user: person(get<Row>("SELECT * FROM users WHERE id = ?", id)!) };
  }, false);

  r.add("POST", "/api/auth/login", async (c) => {
    const login = str(c.body.login, "login", 254).toLowerCase();
    const password = typeof c.body.password === "string" ? c.body.password : "";
    if (!loginIpLimit.take(c.ip) || !loginNameLimit.take(login)) throw new HttpError(429, "Too many attempts. Wait 15 minutes and try again.");
    const user = get<Row>("SELECT * FROM users WHERE (email = ? OR username = ?) AND deleted_at IS NULL", login, login);
    const ok = await verifyPassword(password, (user?.password_hash as string) ?? null);
    if (!user || !ok) throw new HttpError(401, "That email/username and password don't match.");
    loginNameLimit.reset(login);
    startSession(c, user.id as string);
    return { user: person(user) };
  }, false);

  r.add("POST", "/api/auth/logout", (c) => {
    endSession(db, c.cookies[SESSION_COOKIE]);
    c.setCookie(SESSION_COOKIE, "", { maxAge: 0, secure: deps.secureCookies });
    return { ok: true };
  }, false);

  // ---------------------------------------------------------------- me
  r.add("GET", "/api/me", (c) => {
    const u = get<Row>("SELECT * FROM users WHERE id = ?", me(c))!;
    const count = (sql: string, ...p: unknown[]) => get<{ n: number }>(sql, ...p)!.n;
    return {
      user: { ...person(u), email: u.email as string },
      etransfer: etransferOf(me(c)),
      counts: {
        friendRequests: count("SELECT COUNT(*) n FROM friendships WHERE status = 'pending' AND requested_by != ? AND (user_low = ? OR user_high = ?)", me(c), me(c), me(c)),
        toPay: count("SELECT COUNT(*) n FROM transfers WHERE from_user = ? AND status = 'unpaid'", me(c)),
        toConfirm: count("SELECT COUNT(*) n FROM transfers WHERE to_user = ? AND status = 'sent'", me(c)),
        chipsNeeded: count(`SELECT COUNT(*) n FROM rooms ro JOIN room_players rp ON rp.room_id = ro.id AND rp.user_id = ?
          WHERE ro.status = 'counting' AND NOT EXISTS (SELECT 1 FROM chip_counts cc WHERE cc.room_id = ro.id AND cc.pid = rp.pid)`, me(c)),
      },
    };
  });

  r.add("PATCH", "/api/me", (c) => {
    const name = str(c.body.displayName, "displayName", 40).replace(/\s+/g, " ");
    if (!name) throw bad("Enter a name your friends will recognize.", "displayName");
    run("UPDATE users SET display_name = ? WHERE id = ?", name, me(c));
    return { ok: true };
  });

  r.add("PUT", "/api/me/etransfer", (c) => {
    const raw = typeof c.body.handle === "string" ? c.body.handle.trim() : "";
    if (!raw) {
      run("DELETE FROM payment_methods WHERE user_id = ? AND kind = 'interac'", me(c));
      return { etransfer: null };
    }
    const v = validateHandle("interac", raw);
    if (!v.ok) throw bad(v.message ?? "Enter the email or mobile number you use for e-Transfer.", "handle");
    run(`INSERT INTO payment_methods (user_id, kind, handle, autodeposit, preferred) VALUES (?, 'interac', ?, ?, 1)
         ON CONFLICT (user_id, kind) DO UPDATE SET handle = excluded.handle, autodeposit = excluded.autodeposit`, me(c), v.value, c.body.autodeposit === true ? 1 : 0);
    return { etransfer: etransferOf(me(c)) };
  });

  r.add("POST", "/api/me/password", async (c) => {
    const u = get<Row>("SELECT * FROM users WHERE id = ?", me(c))!;
    if (!(await verifyPassword(typeof c.body.current === "string" ? c.body.current : "", u.password_hash as string))) throw bad("Your current password isn't right.", "current");
    const next = typeof c.body.next === "string" ? c.body.next : "";
    const pw = validatePassword(next, { username: u.username as string, email: u.email as string });
    if (!pw.ok) throw bad(pw.message!, "next");
    run("UPDATE users SET password_hash = ? WHERE id = ?", await hashPassword(next), me(c));
    run("DELETE FROM sessions WHERE user_id = ?", me(c));
    startSession(c, me(c));
    return { ok: true };
  });

  r.add("GET", "/api/me/export", (c) => ({
    exportedAt: iso(),
    user: get("SELECT id, email, username, display_name, created_at FROM users WHERE id = ?", me(c)),
    etransfer: etransferOf(me(c)),
    friends: all("SELECT * FROM friendships WHERE user_low = ? OR user_high = ?", me(c), me(c)),
    groups: all("SELECT g.id, g.name, gm.role, gm.joined_at FROM groups g JOIN group_members gm ON gm.group_id = g.id WHERE gm.user_id = ?", me(c)),
    games: all(`SELECT ro.id, ro.name, ro.currency, ro.status, ro.created_at, rp.buy_ins, rp.chips, rp.in_cents, rp.out_cents, rp.net_cents
                FROM room_players rp JOIN rooms ro ON ro.id = rp.room_id WHERE rp.user_id = ?`, me(c)),
    transfers: all("SELECT * FROM transfers WHERE from_user = ? OR to_user = ?", me(c), me(c)),
    lessons: all("SELECT lesson_id, best_score, completed_at FROM lesson_progress WHERE user_id = ?", me(c)),
  }));

  r.add("DELETE", "/api/me", async (c) => {
    const u = get<Row>("SELECT * FROM users WHERE id = ?", me(c))!;
    if (!(await verifyPassword(typeof c.body.password === "string" ? c.body.password : "", u.password_hash as string))) throw bad("Your password isn't right.", "password");
    tx(db, () => {
      // Game history stays (friends' results depend on it); personal details go.
      run("UPDATE users SET email = ?, username = ?, display_name = 'Deleted player', password_hash = NULL, deleted_at = ? WHERE id = ?",
        `deleted-${u.id}@deleted.invalid`, `deleted_${(u.id as string).slice(0, 10)}`, iso(), u.id);
      for (const t of ["sessions", "payment_methods", "lesson_progress", "trainer_stats"]) run(`DELETE FROM ${t} WHERE user_id = ?`, u.id);
      run("DELETE FROM friendships WHERE user_low = ? OR user_high = ?", u.id, u.id);
      for (const g of all<{ group_id: string }>("SELECT group_id FROM group_members WHERE user_id = ?", u.id)) leaveGroup(g.group_id, u.id as string);
    });
    c.setCookie(SESSION_COOKIE, "", { maxAge: 0, secure: deps.secureCookies });
    return { ok: true };
  });

  // ---------------------------------------------------------------- friends
  r.add("GET", "/api/friends", (c) => {
    const rows = all<Row>(
      `SELECT f.*, u.id AS uid, u.username, u.display_name, u.deleted_at FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.user_low = ? THEN f.user_high ELSE f.user_low END
       WHERE f.user_low = ? OR f.user_high = ? ORDER BY u.display_name COLLATE NOCASE`, me(c), me(c), me(c));
    const p = (x: Row) => ({ id: x.uid as string, username: x.username as string, displayName: nameOf(x) });
    return {
      friends: rows.filter((x) => x.status === "accepted").map(p),
      incoming: rows.filter((x) => x.status === "pending" && x.requested_by !== me(c)).map(p),
      outgoing: rows.filter((x) => x.status === "pending" && x.requested_by === me(c)).map(p),
    };
  });

  r.add("POST", "/api/friends/request", (c) => {
    if (!friendLimit.take(me(c))) throw new HttpError(429, "That's a lot of requests. Try again in a bit.");
    const username = str(c.body.username, "username", 40).replace(/^@/, "");
    const other = get<Row>("SELECT * FROM users WHERE username = ? AND deleted_at IS NULL", username);
    if (!other) throw bad("Nobody has that username. Check the spelling with your friend.", "username");
    if (other.id === me(c)) throw bad("That's you!", "username");
    const [lo, hi] = pair(me(c), other.id as string);
    const f = get<Row>("SELECT * FROM friendships WHERE user_low = ? AND user_high = ?", lo, hi);
    if (f?.status === "accepted") return { status: "friends", friend: person(other) };
    if (f && f.requested_by !== me(c)) {
      run("UPDATE friendships SET status = 'accepted', accepted_at = ? WHERE user_low = ? AND user_high = ?", iso(), lo, hi);
      return { status: "friends", friend: person(other) };
    }
    if (!f) run("INSERT INTO friendships (user_low, user_high, requested_by, status, created_at) VALUES (?, ?, ?, 'pending', ?)", lo, hi, me(c), iso());
    return { status: "requested", friend: person(other) };
  });

  r.add("POST", "/api/friends/:id/accept", (c) => {
    const [lo, hi] = pair(me(c), c.params.id!);
    const f = get<Row>("SELECT * FROM friendships WHERE user_low = ? AND user_high = ?", lo, hi);
    if (!f || f.requested_by === me(c)) throw notFound("No friend request from that person.");
    run("UPDATE friendships SET status = 'accepted', accepted_at = COALESCE(accepted_at, ?) WHERE user_low = ? AND user_high = ?", iso(), lo, hi);
    return { ok: true };
  });

  // Decline a request, cancel your own, or remove a friend.
  r.add("DELETE", "/api/friends/:id", (c) => {
    const [lo, hi] = pair(me(c), c.params.id!);
    run("DELETE FROM friendships WHERE user_low = ? AND user_high = ?", lo, hi);
    return { ok: true };
  });

  // ---------------------------------------------------------------- groups
  function membership(groupId: string, userId: string) {
    const m = get<{ role: string }>("SELECT role FROM group_members WHERE group_id = ? AND user_id = ?", groupId, userId);
    if (!m) throw notFound("Group not found, or you're not in it.");
    return m;
  }
  function leaveGroup(groupId: string, userId: string) {
    const m = get<{ role: string }>("SELECT role FROM group_members WHERE group_id = ? AND user_id = ?", groupId, userId);
    if (!m) return;
    run("DELETE FROM group_members WHERE group_id = ? AND user_id = ?", groupId, userId);
    const next = get<{ user_id: string }>("SELECT user_id FROM group_members WHERE group_id = ? ORDER BY joined_at, rowid LIMIT 1", groupId);
    if (!next) run("DELETE FROM groups WHERE id = ?", groupId);
    else if (m.role === "owner") run("UPDATE group_members SET role = 'owner' WHERE group_id = ? AND user_id = ?", groupId, next.user_id);
  }
  const friendIds = (raw: unknown, field: string) => {
    if (raw == null) return [];
    if (!Array.isArray(raw) || raw.length > MAX_PLAYERS || raw.some((x) => typeof x !== "string")) throw bad("Send a list of friends.", field);
    return [...new Set(raw as string[])];
  };

  r.add("GET", "/api/groups", (c) => ({
    groups: all(`SELECT g.id, g.name, g.currency, gm.role, (SELECT COUNT(*) FROM group_members x WHERE x.group_id = g.id) AS members,
                 (SELECT COUNT(*) FROM rooms ro WHERE ro.group_id = g.id AND ro.status = 'settled') AS games
                 FROM groups g JOIN group_members gm ON gm.group_id = g.id WHERE gm.user_id = ? ORDER BY g.name COLLATE NOCASE`, me(c)),
  }));

  r.add("POST", "/api/groups", (c) => {
    const name = str(c.body.name, "name", 40);
    if (!name) throw bad("Give your group a name.", "name");
    const currency = oneOf(c.body.currency ?? "CAD", "currency", ["CAD", "USD"] as const);
    const members = friendIds(c.body.memberIds, "memberIds").filter((id) => id !== me(c));
    for (const id of members) if (!areFriends(me(c), id)) throw bad("You can only add people who are your friends.", "memberIds");
    const id = newId();
    tx(db, () => {
      run("INSERT INTO groups (id, name, currency, created_by, created_at) VALUES (?, ?, ?, ?, ?)", id, name, currency, me(c), iso());
      run("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)", id, me(c), iso());
      for (const m of members) run("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)", id, m, iso());
    });
    return { id };
  });

  r.add("GET", "/api/groups/:id", (c) => {
    const m = membership(c.params.id!, me(c));
    const g = get<Row>("SELECT * FROM groups WHERE id = ?", c.params.id)!;
    const members = all<Row>("SELECT u.*, gm.role FROM group_members gm JOIN users u ON u.id = gm.user_id WHERE gm.group_id = ? ORDER BY gm.joined_at, gm.rowid", g.id);
    const rooms = all<Row>("SELECT * FROM rooms WHERE group_id = ? ORDER BY created_at DESC LIMIT 50", g.id);
    // Leaderboard: profit/loss over every settled game in this group.
    const rows = all<Row>(
      `SELECT rp.user_id, ro.id AS room_id, rp.net_cents FROM room_players rp JOIN rooms ro ON ro.id = rp.room_id
       WHERE ro.group_id = ? AND ro.status = 'settled' AND rp.user_id IS NOT NULL`, g.id);
    const stats = new Map<string, { games: number; wins: number; net: number; best: number; worst: number }>();
    for (const x of rows) {
      const s = stats.get(x.user_id as string) ?? { games: 0, wins: 0, net: 0, best: -Infinity, worst: Infinity };
      const n = x.net_cents as number;
      s.games++; s.net += n; if (n > 0) s.wins++; s.best = Math.max(s.best, n); s.worst = Math.min(s.worst, n);
      stats.set(x.user_id as string, s);
    }
    const userIds = new Set([...members.map((u) => u.id as string), ...stats.keys()]);
    const users = new Map(all<Row>(`SELECT * FROM users WHERE id IN (${[...userIds].map(() => "?").join(",") || "''"})`, ...userIds).map((u) => [u.id as string, u]));
    const board = [...userIds].map((id) => {
      const s = stats.get(id);
      return { userId: id, displayName: users.get(id) ? nameOf(users.get(id)!) : "Player", games: s?.games ?? 0, wins: s?.wins ?? 0, netCents: s?.net ?? 0,
        bestCents: s ? s.best : null, worstCents: s ? s.worst : null, avgCents: s ? Math.round(s.net / s.games) : null, member: members.some((u) => u.id === id) };
    }).sort((a, b) => (b.games ? 1 : 0) - (a.games ? 1 : 0) || b.netCents - a.netCents || b.games - a.games || a.displayName.localeCompare(b.displayName));
    return {
      group: { id: g.id, name: g.name, currency: g.currency, myRole: m.role },
      members: members.map((u) => ({ ...person(u), role: u.role as string, isFriend: u.id === me(c) || areFriends(me(c), u.id as string) })),
      rooms: rooms.map((ro) => roomSummary(ro, me(c))),
      leaderboard: board,
      settledGames: new Set(rows.map((x) => x.room_id)).size,
    };
  });

  r.add("POST", "/api/groups/:id/members", (c) => {
    membership(c.params.id!, me(c));
    const userId = str(c.body.userId, "userId", 40);
    if (!areFriends(me(c), userId)) throw bad("You can only add your friends.", "userId");
    if (get("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?", c.params.id, userId)) throw bad("Already in the group.");
    run("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)", c.params.id, userId, iso());
    return { ok: true };
  });

  r.add("DELETE", "/api/groups/:id/members/:userId", (c) => {
    const m = membership(c.params.id!, me(c));
    const target = c.params.userId!;
    if (target !== me(c) && m.role !== "owner") throw forbidden("Only the group owner can remove people.");
    tx(db, () => leaveGroup(c.params.id!, target));
    return { ok: true };
  });

  // ---------------------------------------------------------------- game rooms
  function roomAccess(roomId: string, userId: string) {
    const ro = get<Row>("SELECT * FROM rooms WHERE id = ?", roomId);
    if (!ro) throw notFound("Game not found.");
    const player = get<Row>("SELECT * FROM room_players WHERE room_id = ? AND user_id = ?", roomId, userId);
    const inGroup = ro.group_id ? !!get("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?", ro.group_id, userId) : false;
    if (!player && !inGroup && ro.host_id !== userId) throw notFound("Game not found, or you're not in it.");
    return { ro, pid: (player?.pid as string | undefined) ?? null, isHost: ro.host_id === userId };
  }
  const bump = (roomId: string) => run("UPDATE rooms SET version = version + 1 WHERE id = ?", roomId);
  const playersOf = (roomId: string) => all<Row>(
    "SELECT rp.*, u.username, u.display_name, u.deleted_at FROM room_players rp LEFT JOIN users u ON u.id = rp.user_id WHERE room_id = ? ORDER BY rp.joined_at, rp.rowid", roomId);
  const playerName = (p: Row) => (p.guest_name as string) ?? nameOf(p);
  const buyInCounts = (roomId: string) => new Map(all<{ pid: string; n: number }>("SELECT pid, SUM(delta) n FROM room_buyins WHERE room_id = ? GROUP BY pid", roomId).map((x) => [x.pid, x.n]));
  const latestChips = (roomId: string) => {
    const out = new Map<string, { chips: number; at: string; by: string }>();
    for (const x of all<Row>("SELECT * FROM chip_counts WHERE room_id = ? ORDER BY created_at, rowid", roomId)) out.set(x.pid as string, { chips: x.chips as number, at: x.created_at as string, by: x.created_by as string });
    return out;
  };
  const roomSettings = (ro: Row) => ({
    id: ro.id as string, code: ro.code as string, name: ro.name as string, hostId: ro.host_id as string, groupId: (ro.group_id as string) ?? null,
    currency: ro.currency as string, buyInCents: ro.buy_in_cents as number, chipsPerBuyIn: ro.chips_per_buy_in as number,
    maxRebuys: (ro.max_rebuys as number | null) ?? null, smallBlindCents: ro.small_blind as number, bigBlindCents: ro.big_blind as number,
    settleMode: ro.settle_mode as "smart" | "host", status: ro.status as "open" | "counting" | "settled",
    createdAt: ro.created_at as string, endedAt: (ro.ended_at as string) ?? null, settledAt: (ro.settled_at as string) ?? null,
    version: ro.version as number, chipNote: (ro.chip_note as string) ?? null,
  });
  function roomSummary(ro: Row, userId: string) {
    const mine = get<Row>("SELECT * FROM room_players WHERE room_id = ? AND user_id = ?", ro.id, userId);
    const players = get<{ n: number }>("SELECT COUNT(*) n FROM room_players WHERE room_id = ?", ro.id)!.n;
    return { ...roomSettings(ro), players, myNetCents: (mine?.net_cents as number | null) ?? null, imIn: !!mine };
  }

  function roomDto(roomId: string, userId: string) {
    const { ro, pid, isHost } = roomAccess(roomId, userId);
    const ps = playersOf(roomId);
    const buys = buyInCounts(roomId);
    const chips = latestChips(roomId);
    const settled = ro.status === "settled";
    const players = ps.map((p) => {
      const buyIns = settled ? (p.buy_ins as number) : (buys.get(p.pid as string) ?? 0);
      const c = settled ? { chips: p.chips as number, at: null } : chips.get(p.pid as string);
      return {
        pid: p.pid as string, userId: (p.user_id as string) ?? null, name: playerName(p), username: (p.username as string) ?? null, isGuest: !p.user_id,
        buyIns, inCents: buyIns * (ro.buy_in_cents as number), chips: c?.chips ?? null, countedAt: c?.at ?? null,
        outCents: settled ? (p.out_cents as number) : null, netCents: settled ? (p.net_cents as number) : null,
      };
    });
    const totalBuyIns = players.reduce((a, p) => a + p.buyIns, 0);
    const chipsInPlay = totalBuyIns * (ro.chips_per_buy_in as number);
    const chipsCounted = players.reduce((a, p) => a + (p.chips ?? 0), 0);
    const transfers = all<Row>("SELECT * FROM transfers WHERE room_id = ? ORDER BY idx", roomId).map((t) => transferDto(t, ro));
    let explanation: string[] = [];
    if (settled) {
      const nets = players.map((p) => ({ playerId: p.pid, netCents: p.netCents! }));
      explanation = ro.settle_mode === "smart" ? settleSmart(nets).explanation
        : [`Everyone settles with the host: ${transfers.length} transfer${transfers.length === 1 ? "" : "s"}.`];
    }
    return {
      room: { ...roomSettings(ro), memo: settlementMemo(APP_NAME, new Date(ro.created_at as string)) },
      players,
      totals: { buyIns: totalBuyIns, potCents: totalBuyIns * (ro.buy_in_cents as number), chipsInPlay, chipsCounted,
        allCounted: players.every((p) => p.chips !== null), difference: chipsCounted - chipsInPlay },
      transfers,
      explanation,
      me: { userId, pid, isHost },
    };
  }

  function transferDto(t: Row, ro?: Row) {
    return {
      id: t.id as string, roomId: t.room_id as string, roomName: (ro?.name ?? t.room_name) as string,
      from: t.from_pid as string, to: t.to_pid as string, fromUser: (t.from_user as string) ?? null, toUser: (t.to_user as string) ?? null,
      fromName: t.from_name as string, toName: t.to_name as string, amountCents: t.amount_cents as number, currency: t.currency as string,
      status: t.status as "unpaid" | "sent" | "received", sentAt: (t.sent_at as string) ?? null, receivedAt: (t.received_at as string) ?? null,
      etransfer: etransferOf((t.to_user as string) ?? null),
      memo: settlementMemo(APP_NAME, new Date((ro?.created_at ?? t.room_created) as string)),
    };
  }

  r.add("GET", "/api/rooms", (c) => {
    const rooms = all<Row>(
      `SELECT DISTINCT ro.* FROM rooms ro LEFT JOIN room_players rp ON rp.room_id = ro.id
       WHERE rp.user_id = ? OR ro.host_id = ? ORDER BY ro.created_at DESC LIMIT 60`, me(c), me(c));
    const transfers = all<Row>(
      `SELECT t.*, ro.name AS room_name, ro.created_at AS room_created FROM transfers t JOIN rooms ro ON ro.id = t.room_id
       WHERE (t.from_user = ? OR t.to_user = ?) AND t.status != 'received' ORDER BY ro.created_at DESC, t.idx`, me(c), me(c));
    return {
      live: rooms.filter((x) => x.status !== "settled").map((x) => roomSummary(x, me(c))),
      past: rooms.filter((x) => x.status === "settled").map((x) => roomSummary(x, me(c))),
      transfers: transfers.map((t) => transferDto(t)),
    };
  });

  r.add("POST", "/api/rooms", (c) => {
    const name = optStr(c.body.name, "name", 60)?.trim() || "Poker night";
    const groupId = optStr(c.body.groupId, "groupId", 40) ?? null;
    let currency = oneOf(c.body.currency ?? "CAD", "currency", ["CAD", "USD"] as const);
    if (groupId) {
      membership(groupId, me(c));
      currency = get<{ currency: "CAD" | "USD" }>("SELECT currency FROM groups WHERE id = ?", groupId)!.currency;
    }
    const buyIn = int(c.body.buyInCents, "buyInCents", 1, 100_000_00);
    const chipsPer = int(c.body.chipsPerBuyIn, "chipsPerBuyIn", 1, 1_000_000);
    const maxRebuys = c.body.maxRebuys == null ? null : int(c.body.maxRebuys, "maxRebuys", 0, 100);
    const sb = c.body.smallBlindCents == null ? 0 : int(c.body.smallBlindCents, "smallBlindCents", 0, 100_000_00);
    const bb = c.body.bigBlindCents == null ? 0 : int(c.body.bigBlindCents, "bigBlindCents", 0, 100_000_00);
    if (bb && sb > bb) throw bad("The small blind can't be bigger than the big blind.", "smallBlindCents");
    const settleMode = oneOf(c.body.settleMode ?? "smart", "settleMode", ["smart", "host"] as const);
    const invited = friendIds(c.body.playerIds, "playerIds").filter((id) => id !== me(c));
    for (const id of invited) {
      const ok = groupId ? !!get("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?", groupId, id) : areFriends(me(c), id);
      if (!ok) throw bad(groupId ? "Everyone you invite must be in the group." : "You can only invite your friends.", "playerIds");
    }
    const guests = Array.isArray(c.body.guests) ? (c.body.guests as unknown[]).map((g) => str(g, "guests", 30).trim()).filter(Boolean) : [];
    if (1 + invited.length + guests.length > MAX_PLAYERS) throw bad(`A game can have up to ${MAX_PLAYERS} players.`);
    const id = newId();
    const t = iso();
    tx(db, () => {
      run(`INSERT INTO rooms (id, code, name, host_id, group_id, currency, buy_in_cents, chips_per_buy_in, max_rebuys, small_blind, big_blind, settle_mode, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`, id, inviteCode(), name, me(c), groupId, currency, buyIn, chipsPer, maxRebuys, sb, bb, settleMode, t);
      for (const uid of [me(c), ...invited]) addPlayer(id, { userId: uid }, me(c));
      for (const g of guests) addPlayer(id, { guestName: g }, me(c));
    });
    return { id };
  });

  function addPlayer(roomId: string, who: { userId?: string; guestName?: string }, by: string) {
    const t = iso();
    const pid = who.userId ?? "g_" + newId(6);
    run("INSERT INTO room_players (room_id, pid, user_id, guest_name, joined_at) VALUES (?, ?, ?, ?, ?)", roomId, pid, who.userId ?? null, who.guestName ?? null, t);
    run("INSERT INTO room_buyins (id, room_id, pid, delta, created_by, created_at) VALUES (?, ?, ?, 1, ?, ?)", newId(), roomId, pid, by, t);
    return pid;
  }

  r.add("GET", "/api/rooms/:id", (c) => roomDto(c.params.id!, me(c)));
  r.add("GET", "/api/rooms/:id/version", (c) => ({ version: roomAccess(c.params.id!, me(c)).ro.version }));

  r.add("POST", "/api/rooms/join", (c) => {
    const code = str(c.body.code, "code", 12).toUpperCase().replace(/[^A-Z0-9]/g, "");
    const ro = get<Row>("SELECT * FROM rooms WHERE code = ?", code);
    if (!ro) throw bad("No game with that code. Check it with the host.", "code");
    if (!get("SELECT 1 FROM room_players WHERE room_id = ? AND user_id = ?", ro.id, me(c))) {
      if (ro.status !== "open") throw bad("This game has already ended.", "code");
      if (get<{ n: number }>("SELECT COUNT(*) n FROM room_players WHERE room_id = ?", ro.id)!.n >= MAX_PLAYERS) throw bad("This game is full.", "code");
      tx(db, () => { addPlayer(ro.id as string, { userId: me(c) }, me(c)); bump(ro.id as string); });
    }
    return { id: ro.id };
  });

  r.add("POST", "/api/rooms/:id/players", (c) => {
    const { ro, isHost } = roomAccess(c.params.id!, me(c));
    if (!isHost) throw forbidden("Only the host can add players.");
    if (ro.status !== "open") throw bad("You can only add players while the game is on.");
    if (get<{ n: number }>("SELECT COUNT(*) n FROM room_players WHERE room_id = ?", ro.id)!.n >= MAX_PLAYERS) throw bad("This game is full.");
    let who: { userId?: string; guestName?: string };
    if (typeof c.body.userId === "string") {
      const ok = ro.group_id ? !!get("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?", ro.group_id, c.body.userId) : areFriends(me(c), c.body.userId);
      if (!ok) throw bad("You can only add your friends or group members.");
      if (get("SELECT 1 FROM room_players WHERE room_id = ? AND user_id = ?", ro.id, c.body.userId)) throw bad("Already playing.");
      who = { userId: c.body.userId };
    } else {
      const guest = str(c.body.guestName, "guestName", 30).trim();
      if (!guest) throw bad("Guests need a name.", "guestName");
      who = { guestName: guest };
    }
    const pid = tx(db, () => { const p = addPlayer(ro.id as string, who, me(c)); bump(ro.id as string); return p; });
    return { pid };
  });

  r.add("POST", "/api/rooms/:id/buyin", (c) => {
    const { ro, pid, isHost } = roomAccess(c.params.id!, me(c));
    if (ro.status !== "open") throw bad("Buy-ins are closed: the game has ended.");
    const target = str(c.body.playerId, "playerId", 40);
    if (!isHost && target !== pid) throw forbidden("You can only add your own rebuys. Ask the host for anyone else.");
    if (!get("SELECT 1 FROM room_players WHERE room_id = ? AND pid = ?", ro.id, target)) throw bad("That player isn't in this game.");
    const delta = c.body.delta === -1 ? -1 : 1;
    const count = buyInCounts(ro.id as string).get(target) ?? 0;
    if (delta === 1 && ro.max_rebuys != null && count - 1 >= (ro.max_rebuys as number)) {
      throw bad(ro.max_rebuys === 0 ? "This game doesn't allow rebuys." : `This game allows ${ro.max_rebuys} rebuy${ro.max_rebuys === 1 ? "" : "s"} per player.`);
    }
    if (delta === -1 && count <= 1) throw bad("Everyone keeps their first buy-in.");
    tx(db, () => {
      run("INSERT INTO room_buyins (id, room_id, pid, delta, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)", newId(), ro.id, target, delta, me(c), iso());
      bump(ro.id as string);
    });
    return { buyIns: count + delta };
  });

  r.add("POST", "/api/rooms/:id/end", (c) => {
    const { ro, isHost } = roomAccess(c.params.id!, me(c));
    if (!isHost) throw forbidden("Only the host can end the game.");
    if (ro.status !== "open") throw bad("This game has already ended.");
    run("UPDATE rooms SET status = 'counting', ended_at = ?, version = version + 1 WHERE id = ?", iso(), ro.id);
    return { ok: true };
  });

  r.add("POST", "/api/rooms/:id/reopen", (c) => {
    const { ro, isHost } = roomAccess(c.params.id!, me(c));
    if (!isHost) throw forbidden("Only the host can do that.");
    if (ro.status !== "counting") throw bad("Only a game that's being counted can go back to playing.");
    run("UPDATE rooms SET status = 'open', ended_at = NULL, version = version + 1 WHERE id = ?", ro.id);
    return { ok: true };
  });

  r.add("POST", "/api/rooms/:id/chips", (c) => {
    const { ro, pid, isHost } = roomAccess(c.params.id!, me(c));
    if (ro.status !== "counting") throw bad(ro.status === "open" ? "Chip counts open when the host ends the game." : "This game is settled.");
    const target = str(c.body.playerId ?? pid ?? "", "playerId", 40);
    if (!isHost && target !== pid) throw forbidden("You can only enter your own chips. The host can enter them for guests.");
    if (!get("SELECT 1 FROM room_players WHERE room_id = ? AND pid = ?", ro.id, target)) throw bad("That player isn't in this game.");
    const chips = int(c.body.chips, "chips", 0, 100_000_000);
    tx(db, () => {
      run("INSERT INTO chip_counts (id, room_id, pid, chips, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)", newId(), ro.id, target, chips, me(c), iso());
      bump(ro.id as string);
    });
    // Settle by itself once every count is in and the chips add up.
    const d = roomDto(ro.id as string, me(c));
    if (d.totals.allCounted && d.totals.difference === 0) settle(ro.id as string, false);
    return { settled: get<Row>("SELECT status FROM rooms WHERE id = ?", ro.id)!.status === "settled" };
  });

  r.add("POST", "/api/rooms/:id/settle", (c) => {
    const { ro, isHost } = roomAccess(c.params.id!, me(c));
    if (!isHost) throw forbidden("Only the host can settle the game.");
    if (ro.status !== "counting") throw bad(ro.status === "open" ? "End the game first so everyone can enter their chips." : "Already settled.");
    settle(ro.id as string, c.body.acceptDifference === true);
    return { ok: true };
  });

  function settle(roomId: string, acceptDifference: boolean) {
    const ro = get<Row>("SELECT * FROM rooms WHERE id = ?", roomId)!;
    const ps = playersOf(roomId);
    const buys = buyInCounts(roomId);
    const chips = latestChips(roomId);
    const missing = ps.filter((p) => !chips.has(p.pid as string));
    if (missing.length) throw bad(`Still waiting for chip counts from ${missing.map(playerName).join(", ")}.`);
    const totalBuyIns = ps.reduce((a, p) => a + (buys.get(p.pid as string) ?? 0), 0);
    const inPlay = totalBuyIns * (ro.chips_per_buy_in as number);
    const counted = ps.reduce((a, p) => a + chips.get(p.pid as string)!.chips, 0);
    const diff = counted - inPlay;
    if (diff !== 0 && !acceptDifference) {
      throw new HttpError(409, `The counts add up to ${counted.toLocaleString("en-CA")} chips but ${inPlay.toLocaleString("en-CA")} were bought. Recount, or settle anyway and share the difference by stack size.`, "difference");
    }
    const pot = totalBuyIns * (ro.buy_in_cents as number);
    const payouts = new Map(chipPayouts(ps.map((p) => ({ playerId: p.pid as string, chips: chips.get(p.pid as string)!.chips })), pot).map((x) => [x.playerId, x.payoutCents]));
    const nets = ps.map((p) => ({ playerId: p.pid as string, netCents: payouts.get(p.pid as string)! - (buys.get(p.pid as string) ?? 0) * (ro.buy_in_cents as number) }));
    const plan: Payment[] = ro.settle_mode === "host" ? settleThroughHost(nets, ro.host_id as string) : settleSmart(nets).payments;
    const byPid = new Map(ps.map((p) => [p.pid as string, p]));
    const note = diff === 0 ? null
      : `Counted ${counted.toLocaleString("en-CA")} chips but ${inPlay.toLocaleString("en-CA")} were bought (${diff > 0 ? "+" : ""}${diff.toLocaleString("en-CA")}). The host chose to share the difference in proportion to each stack.`;
    tx(db, () => {
      for (const p of ps) {
        const id = p.pid as string;
        const n = buys.get(id) ?? 0;
        run("UPDATE room_players SET buy_ins = ?, chips = ?, in_cents = ?, out_cents = ?, net_cents = ? WHERE room_id = ? AND pid = ?",
          n, chips.get(id)!.chips, n * (ro.buy_in_cents as number), payouts.get(id)!, nets.find((x) => x.playerId === id)!.netCents, roomId, id);
      }
      plan.forEach((pay, i) => {
        const f = byPid.get(pay.fromPlayerId)!, t = byPid.get(pay.toPlayerId)!;
        run(`INSERT INTO transfers (id, room_id, idx, from_pid, to_pid, from_user, to_user, from_name, to_name, amount_cents, currency, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unpaid')`,
          newId(), roomId, i, pay.fromPlayerId, pay.toPlayerId, f.user_id ?? null, t.user_id ?? null, playerName(f), playerName(t), pay.amountCents, ro.currency);
      });
      run("UPDATE rooms SET status = 'settled', settled_at = ?, chip_note = ?, version = version + 1 WHERE id = ?", iso(), note, roomId);
    });
  }

  r.add("DELETE", "/api/rooms/:id", (c) => {
    const { ro, isHost } = roomAccess(c.params.id!, me(c));
    if (!isHost) throw forbidden("Only the host can delete the game.");
    if (ro.status === "settled") throw bad("Settled games are kept so the leaderboard stays right.");
    tx(db, () => {
      for (const t of ["room_buyins", "chip_counts", "room_players"]) run(`DELETE FROM ${t} WHERE room_id = ?`, ro.id);
      run("DELETE FROM rooms WHERE id = ?", ro.id);
    });
    return { ok: true };
  });

  r.add("POST", "/api/transfers/:id", (c) => {
    const t = get<Row>("SELECT * FROM transfers WHERE id = ?", c.params.id);
    if (!t) throw notFound("Transfer not found.");
    const { ro } = roomAccess(t.room_id as string, me(c));
    const host = ro.host_id === me(c);
    const payer = t.from_user === me(c) || (!t.from_user && host);
    const receiver = t.to_user === me(c) || (!t.to_user && host);
    const action = oneOf(c.body.action, "action", ["sent", "received", "undo"] as const);
    let status: string;
    if (action === "sent") {
      if (!payer) throw forbidden("Only the person paying can mark it sent.");
      if (t.status !== "unpaid") throw bad("Already marked.");
      status = "sent";
    } else if (action === "received") {
      if (!receiver) throw forbidden("Only the person getting paid can confirm it arrived.");
      if (t.status === "received") throw bad("Already confirmed.");
      status = "received";
    } else if (t.status === "received" && receiver) status = "sent";
    else if (t.status === "sent" && payer) status = "unpaid";
    else throw bad("Nothing to undo.");
    const now = iso();
    run("UPDATE transfers SET status = ?, sent_at = ?, received_at = ? WHERE id = ?", status,
      status === "unpaid" ? null : ((t.sent_at as string) ?? now), status === "received" ? now : null, t.id);
    bump(t.room_id as string);
    return { status, amount: money(t.amount_cents as number, t.currency as string) };
  });

  // ---------------------------------------------------------------- learning
  r.add("GET", "/api/learn/progress", (c) => ({
    lessons: Object.fromEntries(all<{ lesson_id: string; best_score: number }>("SELECT lesson_id, best_score FROM lesson_progress WHERE user_id = ?", me(c)).map((l) => [l.lesson_id, l.best_score])),
    trainer: Object.fromEntries(all<{ kind: string; attempts: number; correct: number }>("SELECT kind, attempts, correct FROM trainer_stats WHERE user_id = ?", me(c)).map((t) => [t.kind, { attempts: t.attempts, correct: t.correct }])),
  }));

  r.add("POST", "/api/learn/lesson", (c) => {
    const lessonId = str(c.body.lessonId, "lessonId", 40);
    if (!/^[a-z0-9-]+$/.test(lessonId)) throw bad("Unknown lesson.");
    const score = int(c.body.score, "score", 0, 100);
    run(`INSERT INTO lesson_progress (user_id, lesson_id, best_score, completed_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, lesson_id) DO UPDATE SET best_score = MAX(best_score, excluded.best_score), completed_at = excluded.completed_at`, me(c), lessonId, score, iso());
    return { ok: true };
  });

  r.add("POST", "/api/learn/trainer", (c) => {
    const kind = str(c.body.kind, "kind", 30);
    if (!/^[a-z_]+$/.test(kind)) throw bad("Unknown drill.");
    const correct = c.body.correct === true ? 1 : 0;
    run(`INSERT INTO trainer_stats (user_id, kind, attempts, correct) VALUES (?, ?, 1, ?)
         ON CONFLICT (user_id, kind) DO UPDATE SET attempts = attempts + 1, correct = correct + excluded.correct`, me(c), kind, correct);
    return { ok: true };
  });

  return r;
}
