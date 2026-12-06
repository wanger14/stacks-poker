/**
 * Every API route. All money rules come from @poker/core so the server is the authority:
 * the browser can preview, but only these handlers write.
 */
import {
  buildLeaderboard, canSendReminder, checkBalance, computeEdgeScore, computeStats, effectiveEntries, emailOk, formatMoney,
  nextPaymentStatus, outstandingTabPlan, PAYMENT_METHODS, playerTotals, resolveGap, settleFewestPayments, settlementMemo,
  settleWithBanker, tabBalances, timeToPayHours, validateEntry, validateHandle, validatePassword, validateUsername, verifyGame,
  type LedgerEntry, type Payment, type PaymentMethodKind, type PaymentStatus, type RankMetric, type Session,
} from "@poker/core";
import { createSession, endSession, hashPassword, newId, RateLimiter, SESSION_COOKIE, SESSION_DAYS, verifyPassword } from "./auth";
import { tx, type DB } from "./db";
import { bad, forbidden, HttpError, int, notFound, oneOf, optStr, Router, str, type Ctx } from "./http";

export const APP_NAME = "Stacks";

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

  // ---------------------------------------------------------------- helpers
  const me = (c: Ctx) => c.userId!;
  const publicUser = (u: Row) => ({ id: u.id as string, username: u.username as string, displayName: u.display_name as string, deleted: !!u.deleted_at });
  const notify = (userId: string | null | undefined, text: string, link?: string) => {
    if (userId) run("INSERT INTO notifications (id, user_id, text, link, created_at) VALUES (?, ?, ?, ?, ?)", newId(), userId, text, link ?? null, iso());
  };
  const bump = (groupId: string) => run("UPDATE groups SET version = version + 1 WHERE id = ?", groupId);
  const money = (cents: number, cur: string) => formatMoney(cents, cur);

  function membership(groupId: string, userId: string) {
    const m = get<{ role: string; on_board: number }>("SELECT role, on_board FROM group_members WHERE group_id = ? AND user_id = ?", groupId, userId);
    if (!m) throw notFound("Group not found, or you're not in it.");
    return m;
  }
  function loadGame(gameId: string, userId: string) {
    const g = get<Row>("SELECT * FROM games WHERE id = ?", gameId);
    if (!g) throw notFound("Game not found.");
    membership(g.group_id as string, userId);
    return g;
  }
  function methodsFor(userId: string) {
    return all<{ kind: PaymentMethodKind; handle: string; autodeposit: number; preferred: number }>(
      "SELECT kind, handle, autodeposit, preferred FROM payment_methods WHERE user_id = ? ORDER BY preferred DESC, kind", userId,
    ).map((m) => ({ kind: m.kind, handle: m.handle, autodeposit: !!m.autodeposit, preferred: !!m.preferred }));
  }
  function ledger(gameId: string): LedgerEntry[] {
    return all<Row>("SELECT * FROM entries WHERE game_id = ? ORDER BY created_at, rowid", gameId).map((e) => ({
      id: e.id as string, playerId: e.pid as string, kind: e.kind as LedgerEntry["kind"], amountCents: e.amount_cents as number,
      createdAt: e.created_at as string, createdBy: e.created_by as string,
      correctsEntryId: (e.corrects_entry_id as string | null) ?? undefined, note: (e.note as string | null) ?? undefined,
    }));
  }
  const players = (gameId: string) => all<Row>(
    "SELECT gp.*, u.username, u.display_name, u.deleted_at FROM game_players gp LEFT JOIN users u ON u.id = gp.user_id WHERE game_id = ? ORDER BY gp.joined_at, gp.rowid", gameId);
  const playerName = (p: Row) => (p.guest_name as string) ?? (p.deleted_at ? "Deleted player" : (p.display_name as string));

  function verification(g: Row, entries = ledger(g.id as string)) {
    const ps = players(g.id as string);
    const live = effectiveEntries(entries);
    const conf = Object.fromEntries(all<{ pid: string; at: string }>("SELECT pid, at FROM confirmations WHERE game_id = ?", g.id).map((c) => [c.pid, c.at]));
    return verifyGame({
      startedAt: g.started_at as string, endedAt: (g.ended_at as string) ?? undefined, defaultBuyInCents: g.default_buy_in as number,
      players: ps.map((p) => {
        const out = live.find((e) => e.playerId === p.pid && e.kind === "cash_out");
        return { playerId: p.pid as string, isGuest: !p.user_id, joinedAt: p.joined_at as string, leftAt: (p.left_at as string) ?? out?.createdAt };
      }),
      entries, confirmations: conf,
    });
  }

  function paymentRow(p: Row) {
    return {
      id: p.id as string, gameId: (p.game_id as string) ?? null, groupId: p.group_id as string,
      from: p.from_pid as string, to: p.to_pid as string, fromUser: (p.from_user as string) ?? null, toUser: (p.to_user as string) ?? null,
      fromName: p.from_name as string, toName: p.to_name as string, amountCents: p.amount_cents as number, currency: p.currency as string,
      status: p.status as PaymentStatus | "cancelled", method: (p.method as string) ?? null, sentAt: (p.sent_at as string) ?? null,
      receivedAt: (p.received_at as string) ?? null, createdAt: p.created_at as string,
      reminders: all<{ sent_at: string }>("SELECT sent_at FROM reminders WHERE payment_id = ? ORDER BY sent_at", p.id).map((x) => x.sent_at),
    };
  }

  function insertPayments(groupId: string, gameId: string | null, currency: string, plan: Payment[], names: Map<string, { user: string | null; name: string }>) {
    plan.forEach((p, i) => {
      const f = names.get(p.fromPlayerId)!;
      const t = names.get(p.toPlayerId)!;
      run(
        `INSERT INTO payments (id, group_id, game_id, from_pid, to_pid, from_user, to_user, from_name, to_name, amount_cents, currency, status, idx, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', ?, ?)`,
        newId(), groupId, gameId, p.fromPlayerId, p.toPlayerId, f.user, t.user, f.name, t.name, p.amountCents, currency, i, iso(),
      );
    });
  }

  function gameDto(g: Row, userId: string) {
    const entries = ledger(g.id as string);
    const ps = players(g.id as string);
    const totals = playerTotals(entries, ps.map((p) => p.pid as string));
    return {
      game: {
        id: g.id, groupId: g.group_id, name: g.name, currency: g.currency, status: g.status, defaultBuyInCents: g.default_buy_in,
        bigBlindCents: g.big_blind, centsPerChip: g.cents_per_chip, settleMode: g.settle_mode, bankerPid: g.banker_pid,
        verified: !!g.verified, startedAt: g.started_at, endedAt: g.ended_at, createdBy: g.created_by,
        memo: g.ended_at ? settlementMemo(APP_NAME, new Date(g.ended_at as string)) : null,
      },
      players: ps.map((p) => ({
        pid: p.pid, userId: p.user_id ?? null, guestName: p.guest_name ?? null, name: playerName(p), username: p.username ?? null, joinedAt: p.joined_at,
        result: p.in_cents == null ? null : { inCents: p.in_cents, outCents: p.out_cents, adjCents: p.adj_cents, buyIns: p.buy_ins, leftAt: p.left_at },
      })),
      entries,
      totals,
      balance: checkBalance(totals),
      confirmations: Object.fromEntries(all<{ pid: string; at: string }>("SELECT pid, at FROM confirmations WHERE game_id = ?", g.id).map((c) => [c.pid, c.at])),
      payments: all<Row>("SELECT * FROM payments WHERE game_id = ? AND status != 'cancelled' ORDER BY idx", g.id).map(paymentRow),
      verification: verification(g, entries),
      methods: Object.fromEntries(ps.filter((p) => p.user_id).map((p) => [p.user_id as string, methodsFor(p.user_id as string)])),
      me: userId,
    };
  }

  function sessionsForUser(userId: string, groupId?: string): (Session & { gameName: string; groupId: string })[] {
    const rows = all<Row>(
      `SELECT gp.*, g.name AS game_name, g.group_id, g.currency, g.big_blind, g.verified, g.ended_at, c.at AS confirmed_at
       FROM game_players gp JOIN games g ON g.id = gp.game_id
       LEFT JOIN confirmations c ON c.game_id = gp.game_id AND c.pid = gp.pid
       WHERE gp.user_id = ? AND g.status = 'ended' ${groupId ? "AND g.group_id = ?" : ""} ORDER BY g.ended_at`,
      ...(groupId ? [userId, groupId] : [userId]),
    );
    return rows.map((p) => ({
      id: `${p.game_id}:${p.pid}`, playerId: userId, gameId: p.game_id as string, roomId: p.group_id as string, groupId: p.group_id as string,
      gameName: p.game_name as string, startedAt: p.joined_at as string, endedAt: (p.left_at as string) ?? (p.ended_at as string),
      currency: p.currency as string, boughtInCents: p.in_cents as number, cashedOutCents: (p.out_cents as number) + (p.adj_cents as number),
      buyIns: p.buy_ins as number, bigBlindCents: (p.big_blind as number) || undefined, verified: !!p.verified, source: "game" as const,
      confirmDelayHours: p.confirmed_at ? Math.max(0, (Date.parse(p.confirmed_at as string) - Date.parse(p.ended_at as string)) / 3_600_000) : undefined,
    }));
  }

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
    return { user: publicUser(get<Row>("SELECT * FROM users WHERE id = ?", id)!) };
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
    return { user: publicUser(user) };
  }, false);

  r.add("POST", "/api/auth/logout", (c) => {
    endSession(db, c.cookies[SESSION_COOKIE]);
    c.setCookie(SESSION_COOKIE, "", { maxAge: 0, secure: deps.secureCookies });
    return { ok: true };
  }, false);

  // ---------------------------------------------------------------- me
  r.add("GET", "/api/me", (c) => {
    const u = get<Row>("SELECT * FROM users WHERE id = ?", me(c))!;
    const groups = all<Row>(
      "SELECT g.id, g.name, g.currency, gm.role FROM groups g JOIN group_members gm ON gm.group_id = g.id WHERE gm.user_id = ? ORDER BY gm.joined_at, gm.rowid", me(c));
    const unread = get<{ n: number }>("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL", me(c))!.n;
    const owe = get<{ n: number }>("SELECT COUNT(*) n FROM payments WHERE from_user = ? AND status = 'unpaid'", me(c))!.n;
    return { user: { ...publicUser(u), email: u.email }, groups, unread, openPayments: owe, methods: methodsFor(me(c)) };
  });

  r.add("PATCH", "/api/me", (c) => {
    const name = str(c.body.displayName, "displayName", 40).replace(/\s+/g, " ");
    if (!name) throw bad("Enter a name your friends will recognize.", "displayName");
    run("UPDATE users SET display_name = ? WHERE id = ?", name, me(c));
    return { ok: true };
  });

  r.add("PUT", "/api/me/payment-methods", (c) => {
    const list = c.body.methods;
    if (!Array.isArray(list) || list.length > PAYMENT_METHODS.length) throw bad("Send a list of payment methods.");
    const clean = list.map((m: Record<string, unknown>) => {
      const kind = oneOf(m.kind, "kind", PAYMENT_METHODS.map((x) => x.kind));
      const v = validateHandle(kind, typeof m.handle === "string" ? m.handle : "");
      if (!v.ok) throw bad(`${PAYMENT_METHODS.find((x) => x.kind === kind)!.label}: ${v.message}`, kind);
      return { kind, handle: v.value, autodeposit: kind === "interac" && m.autodeposit === true, preferred: m.preferred === true };
    });
    if (new Set(clean.map((m) => m.kind)).size !== clean.length) throw bad("Each method can only be added once.");
    if (clean.filter((m) => m.preferred).length > 1) throw bad("Pick one preferred method.");
    if (clean.length && !clean.some((m) => m.preferred)) clean[0]!.preferred = true;
    tx(db, () => {
      run("DELETE FROM payment_methods WHERE user_id = ?", me(c));
      for (const m of clean) run("INSERT INTO payment_methods (user_id, kind, handle, autodeposit, preferred) VALUES (?, ?, ?, ?, ?)", me(c), m.kind, m.handle, m.autodeposit ? 1 : 0, m.preferred ? 1 : 0);
      for (const g of all<{ group_id: string }>("SELECT group_id FROM group_members WHERE user_id = ?", me(c))) bump(g.group_id);
    });
    return { methods: methodsFor(me(c)) };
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

  r.add("GET", "/api/me/export", (c) => {
    const u = get<Row>("SELECT id, email, username, display_name, created_at FROM users WHERE id = ?", me(c));
    return {
      exportedAt: iso(), user: u, paymentMethods: methodsFor(me(c)),
      groups: all("SELECT g.id, g.name, gm.role, gm.joined_at FROM groups g JOIN group_members gm ON gm.group_id = g.id WHERE gm.user_id = ?", me(c)),
      sessions: sessionsForUser(me(c)),
      entriesILogged: all("SELECT game_id, pid, kind, amount_cents, corrects_entry_id, note, created_at FROM entries WHERE created_by = ?", me(c)),
      payments: all("SELECT * FROM payments WHERE from_user = ? OR to_user = ?", me(c), me(c)),
      lessons: all("SELECT lesson_id, best_score, completed_at FROM lesson_progress WHERE user_id = ?", me(c)),
    };
  });

  r.add("DELETE", "/api/me", async (c) => {
    const u = get<Row>("SELECT * FROM users WHERE id = ?", me(c))!;
    if (!(await verifyPassword(typeof c.body.password === "string" ? c.body.password : "", u.password_hash as string))) throw bad("Your password isn't right.", "password");
    const owned = get<{ n: number }>(
      "SELECT COUNT(*) n FROM group_members gm WHERE gm.user_id = ? AND gm.role = 'owner' AND (SELECT COUNT(*) FROM group_members x WHERE x.group_id = gm.group_id) > 1", me(c))!.n;
    if (owned) throw bad("You own a group with other members. Hand it over or remove them first.");
    tx(db, () => {
      // Game history stays (friends' stats depend on it); personal details are removed.
      run("UPDATE users SET email = ?, username = ?, display_name = 'Deleted player', password_hash = NULL, deleted_at = ? WHERE id = ?",
        `deleted-${u.id}@deleted.invalid`, `deleted_${(u.id as string).slice(0, 10)}`, iso(), u.id);
      run("DELETE FROM sessions WHERE user_id = ?", u.id);
      run("DELETE FROM payment_methods WHERE user_id = ?", u.id);
      run("DELETE FROM notifications WHERE user_id = ?", u.id);
      run("DELETE FROM lesson_progress WHERE user_id = ?", u.id);
      run("DELETE FROM trainer_stats WHERE user_id = ?", u.id);
      for (const g of all<{ group_id: string }>("SELECT group_id FROM group_members WHERE user_id = ?", u.id)) bump(g.group_id);
      run("DELETE FROM group_members WHERE user_id = ?", u.id);
      run("DELETE FROM groups WHERE created_by = ? AND id NOT IN (SELECT group_id FROM games) AND id NOT IN (SELECT group_id FROM group_members)", u.id);
    });
    c.setCookie(SESSION_COOKIE, "", { maxAge: 0, secure: deps.secureCookies });
    return { ok: true };
  });

  r.add("GET", "/api/me/sessions", (c) => ({ sessions: sessionsForUser(me(c)) }));

  // ---------------------------------------------------------------- notifications
  r.add("GET", "/api/notifications", (c) => ({
    notifications: all("SELECT id, text, link, created_at AS createdAt, read_at AS readAt FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50", me(c)),
  }));
  r.add("POST", "/api/notifications/read", (c) => {
    run("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL", iso(), me(c));
    return { ok: true };
  });

  // ---------------------------------------------------------------- groups
  const inviteCode = () => {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = Buffer.from(newId(8), "base64url");
    return [...bytes].slice(0, 8).map((b) => alphabet[b % alphabet.length]).join("");
  };

  r.add("POST", "/api/groups", (c) => {
    const name = str(c.body.name, "name", 40);
    if (!name) throw bad("Give your group a name.", "name");
    const currency = oneOf(c.body.currency ?? "CAD", "currency", ["CAD", "USD"] as const);
    const id = newId();
    tx(db, () => {
      run("INSERT INTO groups (id, name, currency, invite_code, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, name, currency, inviteCode(), me(c), iso());
      run("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)", id, me(c), iso());
    });
    return { id };
  });

  r.add("POST", "/api/groups/join", (c) => {
    const code = str(c.body.code, "code", 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
    const g = get<Row>("SELECT * FROM groups WHERE invite_code = ?", code);
    if (!g) throw bad("That invite code doesn't match a group.", "code");
    if (!get("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?", g.id, me(c))) {
      tx(db, () => {
        run("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)", g.id, me(c), iso());
        const u = get<Row>("SELECT display_name FROM users WHERE id = ?", me(c))!;
        notify(g.created_by as string, `${u.display_name} joined ${g.name}.`, `#/group/${g.id}`);
        bump(g.id as string);
      });
    }
    return { id: g.id };
  });

  r.add("GET", "/api/groups/:id", (c) => {
    const m = membership(c.params.id!, me(c));
    const g = get<Row>("SELECT * FROM groups WHERE id = ?", c.params.id)!;
    const members = all<Row>(
      "SELECT u.*, gm.role, gm.on_board, gm.joined_at FROM group_members gm JOIN users u ON u.id = gm.user_id WHERE gm.group_id = ? ORDER BY gm.joined_at, gm.rowid", g.id,
    ).map((u) => ({ ...publicUser(u), role: u.role, onBoard: !!u.on_board, methods: methodsFor(u.id as string) }));
    const games = all<Row>(
      `SELECT g.*, (SELECT COUNT(*) FROM game_players gp WHERE gp.game_id = g.id) AS n,
        (SELECT out_cents + adj_cents - in_cents FROM game_players gp WHERE gp.game_id = g.id AND gp.user_id = ?) AS my_net
       FROM games g WHERE g.group_id = ? ORDER BY g.started_at DESC`, me(c), g.id,
    ).map((x) => ({ id: x.id, name: x.name, status: x.status, verified: !!x.verified, startedAt: x.started_at, endedAt: x.ended_at, players: x.n, myNet: x.my_net, settleMode: x.settle_mode }));
    return { group: { id: g.id, name: g.name, currency: g.currency, inviteCode: g.invite_code, version: g.version, myRole: m.role, onBoard: !!m.on_board }, members, games };
  });

  r.add("GET", "/api/groups/:id/version", (c) => {
    membership(c.params.id!, me(c));
    return { version: get<{ version: number }>("SELECT version FROM groups WHERE id = ?", c.params.id)!.version };
  });

  r.add("PATCH", "/api/groups/:id/me", (c) => {
    membership(c.params.id!, me(c));
    run("UPDATE group_members SET on_board = ? WHERE group_id = ? AND user_id = ?", c.body.onBoard === true ? 1 : 0, c.params.id, me(c));
    bump(c.params.id!);
    return { ok: true };
  });

  r.add("POST", "/api/groups/:id/leave", (c) => {
    const m = membership(c.params.id!, me(c));
    const others = get<{ n: number }>("SELECT COUNT(*) n FROM group_members WHERE group_id = ? AND user_id != ?", c.params.id, me(c))!.n;
    if (m.role === "owner" && others > 0) throw bad("Owners can't leave while others are in the group.");
    run("DELETE FROM group_members WHERE group_id = ? AND user_id = ?", c.params.id, me(c));
    bump(c.params.id!);
    return { ok: true };
  });

  r.add("GET", "/api/groups/:id/leaderboard", (c) => {
    membership(c.params.id!, me(c));
    const metric = oneOf(c.query.get("metric") ?? "edge", "metric", ["edge", "hours", "winRate", "bbPerHour", "reliability"] as const) as RankMetric;
    const now = deps.now();
    const members = all<Row>("SELECT u.*, gm.on_board FROM group_members gm JOIN users u ON u.id = gm.user_id WHERE gm.group_id = ?", c.params.id);
    const candidates = members.map((u) => {
      const ses = sessionsForUser(u.id as string, c.params.id).filter((s) => s.verified);
      const edge = computeEdgeScore(ses, { now });
      const st = computeStats(ses);
      const reliability = edge.status === "ready" ? edge.components.find((x) => x.key === "reliability")?.value : undefined;
      return {
        userId: u.id as string, displayName: u.display_name as string, optedIn: !!u.on_board, verifiedSessions: ses.length, verifiedHours: st.hours,
        minimumSampleMet: edge.status === "ready",
        metrics: {
          edge: edge.status === "ready" ? edge.score : undefined, hours: Math.round(st.hours * 10) / 10,
          winRate: ses.length ? Math.round(st.winRate * 100) : undefined,
          bbPerHour: st.bbPerHour === undefined ? undefined : Math.round(st.bbPerHour * 10) / 10,
          reliability: reliability === undefined ? undefined : Math.round(reliability),
        },
      };
    });
    const rows = buildLeaderboard(candidates, { metric, scope: "room" });
    const progress = candidates.find((x) => x.userId === me(c));
    return { metric, rows, me: progress ? { optedIn: progress.optedIn, sessions: progress.verifiedSessions, hours: progress.verifiedHours, ready: progress.minimumSampleMet } : null };
  });

  // ---------------------------------------------------------------- games
  r.add("POST", "/api/groups/:id/games", (c) => {
    membership(c.params.id!, me(c));
    const grp = get<Row>("SELECT * FROM groups WHERE id = ?", c.params.id)!;
    const name = (optStr(c.body.name, "name", 60) ?? "").trim() || "Game night";
    const buyIn = int(c.body.defaultBuyInCents, "defaultBuyInCents", 1, 1_000_000);
    const bb = int(c.body.bigBlindCents ?? 0, "bigBlindCents", 0, 100_000);
    const chip = int(c.body.centsPerChip ?? 0, "centsPerChip", 0, 100_000);
    const list = Array.isArray(c.body.players) ? (c.body.players as Record<string, unknown>[]) : [];
    if (list.length < 2 || list.length > 12) throw bad("A game needs 2 to 12 players.");
    const memberIds = new Set(all<{ user_id: string }>("SELECT user_id FROM group_members WHERE group_id = ?", c.params.id).map((x) => x.user_id));
    const seen = new Set<string>();
    const ps = list.map((p) => {
      if (typeof p.userId === "string") {
        if (!memberIds.has(p.userId)) throw bad("Everyone with an account has to be in the group first.");
        if (seen.has(p.userId)) throw bad("A player is listed twice.");
        seen.add(p.userId);
        return { pid: p.userId, userId: p.userId, guest: null as string | null };
      }
      const guest = str(p.guestName, "guestName", 30);
      if (!guest) throw bad("Guests need a name.");
      return { pid: "g_" + newId(6), userId: null, guest };
    });
    const id = newId();
    const t = iso();
    tx(db, () => {
      run(`INSERT INTO games (id, group_id, name, currency, status, default_buy_in, big_blind, cents_per_chip, started_at, created_by)
           VALUES (?, ?, ?, ?, 'live', ?, ?, ?, ?, ?)`, id, grp.id, name, grp.currency, buyIn, bb, chip, t, me(c));
      for (const p of ps) {
        run("INSERT INTO game_players (game_id, pid, user_id, guest_name, joined_at) VALUES (?, ?, ?, ?, ?)", id, p.pid, p.userId, p.guest, t);
        if (c.body.logBuyIns !== false) run("INSERT INTO entries (id, game_id, pid, kind, amount_cents, created_at, created_by) VALUES (?, ?, ?, 'buy_in', ?, ?, ?)", newId(), id, p.pid, buyIn, t, me(c));
        if (p.userId && p.userId !== me(c)) notify(p.userId, `You're in "${name}" (${grp.name}).`, `#/game/${id}`);
      }
      bump(grp.id as string);
    });
    return { id };
  });

  r.add("GET", "/api/games/:id", (c) => gameDto(loadGame(c.params.id!, me(c)), me(c)));

  r.add("POST", "/api/games/:id/players", (c) => {
    const g = loadGame(c.params.id!, me(c));
    if (g.status !== "live") throw bad("This game has ended.");
    const t = iso();
    let pid: string;
    if (typeof c.body.userId === "string") {
      membership(g.group_id as string, c.body.userId);
      if (get("SELECT 1 FROM game_players WHERE game_id = ? AND user_id = ?", g.id, c.body.userId)) throw bad("Already in this game.");
      pid = c.body.userId;
    } else {
      const guest = str(c.body.guestName, "guestName", 30);
      if (!guest) throw bad("Guests need a name.");
      pid = "g_" + newId(6);
    }
    tx(db, () => {
      run("INSERT INTO game_players (game_id, pid, user_id, guest_name, joined_at) VALUES (?, ?, ?, ?, ?)",
        g.id, pid, typeof c.body.userId === "string" ? c.body.userId : null, typeof c.body.userId === "string" ? null : str(c.body.guestName, "guestName", 30), t);
      run("INSERT INTO entries (id, game_id, pid, kind, amount_cents, note, created_at, created_by) VALUES (?, ?, ?, 'buy_in', ?, 'Late join', ?, ?)",
        newId(), g.id, pid, g.default_buy_in, t, me(c));
      if (typeof c.body.userId === "string" && c.body.userId !== me(c)) notify(c.body.userId, `You were added to "${g.name}".`, `#/game/${g.id}`);
      bump(g.group_id as string);
    });
    return { pid };
  });

  r.add("POST", "/api/games/:id/entries", (c) => {
    const g = loadGame(c.params.id!, me(c));
    if (g.status !== "live") throw bad("This game has ended. Entries are locked.");
    const pid = str(c.body.playerId, "playerId", 40);
    if (!get("SELECT 1 FROM game_players WHERE game_id = ? AND pid = ?", g.id, pid)) throw bad("That player isn't in this game.");
    const kind = oneOf(c.body.kind, "kind", ["buy_in", "rebuy", "cash_out"] as const);
    const amount = int(c.body.amountCents, "amountCents", 0, 10_000_000);
    const corrects = optStr(c.body.correctsEntryId, "correctsEntryId", 40);
    const existing = ledger(g.id as string);
    if (kind === "cash_out" && !corrects && effectiveEntries(existing).some((e) => e.playerId === pid && e.kind === "cash_out")) {
      throw bad("That player already cashed out. Edit the cash-out instead.");
    }
    if (!corrects && kind !== "cash_out" && amount === 0) throw bad("Amount must be more than $0.");
    const entry: LedgerEntry = { id: newId(), playerId: pid, kind, amountCents: amount, createdAt: iso(), createdBy: me(c), correctsEntryId: corrects, note: optStr(c.body.note, "note", 80) };
    try {
      validateEntry(entry, existing);
    } catch (e) {
      throw bad((e as Error).message);
    }
    tx(db, () => {
      run("INSERT INTO entries (id, game_id, pid, kind, amount_cents, corrects_entry_id, note, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        entry.id, g.id, pid, kind, amount, corrects ?? null, entry.note ?? null, entry.createdAt, me(c));
      bump(g.group_id as string);
    });
    return { id: entry.id };
  });

  r.add("POST", "/api/games/:id/resolve-gap", (c) => {
    const g = loadGame(c.params.id!, me(c));
    if (g.status !== "live") throw bad("This game has ended.");
    const ps = players(g.id as string).map((p) => p.pid as string);
    const bal = checkBalance(playerTotals(ledger(g.id as string), ps));
    if (bal.missingCashOuts.length) throw bad("Everyone needs a cash-out before you fix a difference.");
    if (bal.gapCents === 0) throw bad("The table already balances.");
    const type = oneOf(c.body.type, "type", ["split_evenly", "assign"] as const);
    const resolution = type === "assign" ? { type, playerId: str(c.body.playerId, "playerId", 40) } : { type, playerIds: ps };
    if (resolution.type === "assign" && !ps.includes(resolution.playerId)) throw bad("That player isn't in this game.");
    const rows = resolveGap(bal.gapCents, resolution, { createdAt: iso(), createdBy: me(c), newId: () => newId() });
    tx(db, () => {
      for (const e of rows) run("INSERT INTO entries (id, game_id, pid, kind, amount_cents, note, created_at, created_by) VALUES (?, ?, ?, 'adjustment', ?, ?, ?, ?)",
        e.id, g.id, e.playerId, e.amountCents, e.note ?? null, e.createdAt, me(c));
      bump(g.group_id as string);
    });
    return { ok: true };
  });

  r.add("POST", "/api/games/:id/end", (c) => {
    const g = loadGame(c.params.id!, me(c));
    if (g.status !== "live") throw bad("This game already ended.");
    const ps = players(g.id as string);
    const entries = ledger(g.id as string);
    const totals = playerTotals(entries, ps.map((p) => p.pid as string));
    const bal = checkBalance(totals);
    if (!bal.canFinalize) throw bad("Every player needs a cash-out and the table must balance first.");
    const mode = oneOf(c.body.settleMode ?? "fewest", "settleMode", ["fewest", "banker", "tab"] as const);
    if (mode === "tab" && ps.some((p) => !p.user_id)) throw bad("The group tab only works when everyone has an account. Settle guests per game.");
    const banker = mode === "banker" ? str(c.body.bankerPid, "bankerPid", 40) : null;
    if (banker && !ps.some((p) => p.pid === banker)) throw bad("The banker must be playing.");
    const nets = totals.map((t) => ({ playerId: t.playerId, netCents: t.netCents }));
    const plan = mode === "tab" ? [] : mode === "banker" ? settleWithBanker(nets, banker!) : settleFewestPayments(nets);
    const endedAt = iso();
    const live = effectiveEntries(entries);
    tx(db, () => {
      for (const t of totals) {
        const out = live.find((e) => e.playerId === t.playerId && e.kind === "cash_out");
        run("UPDATE game_players SET in_cents = ?, out_cents = ?, adj_cents = ?, buy_ins = ?, left_at = ? WHERE game_id = ? AND pid = ?",
          t.boughtInCents, t.cashedOutCents, t.adjustmentCents, t.rebuys + 1, out?.createdAt ?? endedAt, g.id, t.playerId);
      }
      run("UPDATE games SET status = 'ended', ended_at = ?, settle_mode = ?, banker_pid = ? WHERE id = ?", endedAt, mode, banker, g.id);
      const names = new Map(ps.map((p) => [p.pid as string, { user: (p.user_id as string) ?? null, name: playerName(p) }]));
      insertPayments(g.group_id as string, g.id as string, g.currency as string, plan, names);
      for (const p of ps) {
        if (!p.user_id || p.user_id === me(c)) continue;
        const t = totals.find((x) => x.playerId === p.pid)!;
        notify(p.user_id as string, `"${g.name}" ended. You finished ${t.netCents >= 0 ? "+" : ""}${money(t.netCents, g.currency as string)}. Please confirm your numbers.`, `#/game/${g.id}`);
      }
      bump(g.group_id as string);
    });
    return { ok: true };
  });

  r.add("POST", "/api/games/:id/confirm", (c) => {
    const g = loadGame(c.params.id!, me(c));
    if (g.status !== "ended") throw bad("You can confirm once the game has ended.");
    const p = get<Row>("SELECT * FROM game_players WHERE game_id = ? AND user_id = ?", g.id, me(c));
    if (!p) throw forbidden("Only players in this game can confirm.");
    tx(db, () => {
      run("INSERT INTO confirmations (game_id, pid, at) VALUES (?, ?, ?) ON CONFLICT (game_id, pid) DO UPDATE SET at = excluded.at", g.id, p.pid, iso());
      const v = verification({ ...g, status: "ended" });
      run("UPDATE games SET verified = ? WHERE id = ?", v.verified ? 1 : 0, g.id);
      bump(g.group_id as string);
    });
    return { ok: true };
  });

  r.add("DELETE", "/api/games/:id", (c) => {
    const g = loadGame(c.params.id!, me(c));
    if (g.status !== "live") throw bad("Finished games are kept so everyone's stats stay right.");
    const m = membership(g.group_id as string, me(c));
    if (g.created_by !== me(c) && m.role !== "owner") throw forbidden("Only the person who started the game or the group owner can delete it.");
    tx(db, () => {
      run("DELETE FROM entries WHERE game_id = ?", g.id);
      run("DELETE FROM games WHERE id = ?", g.id);
      bump(g.group_id as string);
    });
    return { ok: true };
  });

  // ---------------------------------------------------------------- payments
  function actorFor(p: Row, userId: string): { payer: boolean; receiver: boolean } {
    const receiver = p.to_user === userId || (!p.to_user && p.from_user !== userId);
    const payer = p.from_user === userId || (!p.from_user && p.to_user !== userId);
    return { payer, receiver };
  }

  r.add("GET", "/api/payments", (c) => {
    const rows = all<Row>(
      `SELECT p.*, g.name AS game_name, g.ended_at, gr.name AS group_name FROM payments p
       JOIN groups gr ON gr.id = p.group_id LEFT JOIN games g ON g.id = p.game_id
       WHERE (p.from_user = ? OR p.to_user = ?) AND p.status != 'cancelled' ORDER BY p.created_at DESC LIMIT 200`, me(c), me(c));
    const list = rows.map((p) => ({
      ...paymentRow(p), gameName: (p.game_name as string) ?? "Group tab", groupName: p.group_name as string,
      memo: p.game_id ? settlementMemo(APP_NAME, new Date(p.ended_at as string)) : `${APP_NAME} group tab`,
      receiverMethods: p.to_user ? methodsFor(p.to_user as string) : [],
    }));
    const open = (dir: "from_user" | "to_user") => rows.filter((p) => p[dir] === me(c) && p.status !== "confirmed_received");
    const sum = (xs: Row[]) => xs.reduce((a, p) => a + (p.amount_cents as number), 0);
    return {
      payments: list,
      summary: {
        iOweCents: sum(open("from_user")), owedToMeCents: sum(open("to_user")),
        medianHoursToPay: timeToPayHours(rows.filter((p) => p.from_user === me(c) && p.ended_at).map((p) => ({ endedAt: p.ended_at as string, receivedAt: p.received_at as string | null }))),
      },
    };
  });

  r.add("POST", "/api/payments/:id/action", (c) => {
    const p = get<Row>("SELECT * FROM payments WHERE id = ?", c.params.id);
    if (!p) throw notFound("Payment not found.");
    membership(p.group_id as string, me(c));
    const action = oneOf(c.body.action, "action", ["mark_sent", "confirm_received", "undo"] as const);
    const role = actorFor(p, me(c));
    let actor: "payer" | "receiver";
    if (action === "mark_sent") actor = "payer";
    else if (action === "confirm_received") actor = "receiver";
    else actor = p.status === "confirmed_received" ? "receiver" : "payer";
    if ((actor === "payer" && !role.payer) || (actor === "receiver" && !role.receiver)) throw forbidden(actor === "payer" ? "Only the person paying can do that." : "Only the person receiving can do that.");
    if (p.status === "cancelled") throw bad("This payment was cancelled.");
    let status: PaymentStatus;
    try {
      status = nextPaymentStatus(p.status as PaymentStatus, action, actor);
    } catch (e) {
      throw bad((e as Error).message);
    }
    const method = action === "mark_sent" ? optStr(c.body.method, "method", 20) ?? null : (p.method as string | null);
    if (method && !PAYMENT_METHODS.some((m) => m.kind === method)) throw bad("Unknown payment method.");
    const sentAt = status === "unpaid" ? null : action === "mark_sent" ? iso() : ((p.sent_at as string) ?? (status === "confirmed_received" ? iso() : null));
    const receivedAt = status === "confirmed_received" ? iso() : null;
    tx(db, () => {
      run("UPDATE payments SET status = ?, method = ?, sent_at = ?, received_at = ? WHERE id = ?", status, method, sentAt, receivedAt, p.id);
      const amt = money(p.amount_cents as number, p.currency as string);
      if (action === "mark_sent") notify(p.to_user as string, `${p.from_name} says they sent you ${amt}. Tap "Got it" once it arrives.`, "#/payments");
      if (action === "confirm_received") notify(p.from_user as string, `${p.to_name} confirmed your ${amt} payment. You're square.`, "#/payments");
      bump(p.group_id as string);
    });
    return { status };
  });

  r.add("POST", "/api/payments/:id/remind", (c) => {
    const p = get<Row>("SELECT * FROM payments WHERE id = ?", c.params.id);
    if (!p) throw notFound("Payment not found.");
    membership(p.group_id as string, me(c));
    if (p.to_user !== me(c)) throw forbidden("Only the person who's owed can send a reminder.");
    if (!p.from_user) throw bad("Guests don't have accounts. Remind them yourself.");
    if (p.status !== "unpaid") throw bad("They've already marked it sent.");
    const sent = all<{ sent_at: string }>("SELECT sent_at FROM reminders WHERE payment_id = ?", p.id).map((x) => x.sent_at);
    if (!canSendReminder(sent, deps.now())) throw new HttpError(429, sent.length >= 3 ? "You've sent the maximum of 3 reminders." : "You can send one reminder per day.");
    tx(db, () => {
      run("INSERT INTO reminders (payment_id, sent_at, sent_by) VALUES (?, ?, ?)", p.id, iso(), me(c));
      notify(p.from_user as string, `Friendly reminder from ${p.to_name}: ${money(p.amount_cents as number, p.currency as string)} is still open.`, "#/payments");
    });
    return { ok: true };
  });

  // ---------------------------------------------------------------- group tab
  function tabData(groupId: string) {
    const games = all<Row>("SELECT id FROM games WHERE group_id = ? AND status = 'ended' AND settle_mode = 'tab'", groupId);
    const nets = games.map((g) => all<Row>("SELECT pid, out_cents + adj_cents - in_cents AS net FROM game_players WHERE game_id = ?", g.id)
      .map((p) => ({ playerId: p.pid as string, netCents: p.net as number })));
    const pays = all<Row>("SELECT * FROM payments WHERE group_id = ? AND game_id IS NULL AND status != 'cancelled' ORDER BY created_at, idx", groupId);
    const tabPays = pays.map((p) => ({ fromPlayerId: p.from_pid as string, toPlayerId: p.to_pid as string, amountCents: p.amount_cents as number, status: p.status as PaymentStatus }));
    return { nets, pays, tabPays, gameCount: games.length };
  }

  r.add("GET", "/api/groups/:id/tab", (c) => {
    membership(c.params.id!, me(c));
    const { nets, pays, tabPays, gameCount } = tabData(c.params.id!);
    const users = new Map(all<Row>("SELECT id, display_name, deleted_at FROM users WHERE id IN (SELECT user_id FROM group_members WHERE group_id = ?) OR id IN (SELECT pid FROM game_players gp JOIN games g ON g.id = gp.game_id WHERE g.group_id = ?)", c.params.id, c.params.id)
      .map((u) => [u.id as string, u.deleted_at ? "Deleted player" : (u.display_name as string)]));
    return {
      gameCount,
      balances: tabBalances(nets, tabPays).map((b) => ({ ...b, name: users.get(b.playerId) ?? "Player" })),
      payments: pays.map(paymentRow),
      plan: outstandingTabPlan(nets, tabPays),
    };
  });

  r.add("POST", "/api/groups/:id/tab/settle", (c) => {
    membership(c.params.id!, me(c));
    const grp = get<Row>("SELECT * FROM groups WHERE id = ?", c.params.id)!;
    const { nets, tabPays } = tabData(c.params.id!);
    if (tabPays.some((p) => p.status !== "confirmed_received")) throw bad("Finish the open tab payments first.");
    const plan = outstandingTabPlan(nets, tabPays);
    if (!plan.length) throw bad("Everyone is square. Nothing to settle.");
    const names = new Map(all<Row>("SELECT id, display_name FROM users").map((u) => [u.id as string, { user: u.id as string, name: u.display_name as string }]));
    tx(db, () => {
      insertPayments(grp.id as string, null, grp.currency as string, plan, names);
      for (const p of plan) notify(p.fromPlayerId, `Time to settle the ${grp.name} tab: you owe ${names.get(p.toPlayerId)!.name} ${money(p.amountCents, grp.currency as string)}.`, "#/payments");
      bump(grp.id as string);
    });
    return { payments: plan.length };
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
