import { describe, expect, it } from "vitest";
import { detectFlags, playerHours, verifyGame, type GameForVerification, type LedgerEntry } from "../src";

const t = (hm: string) => `2026-12-02T${hm}:00Z`;
const entry = (id: string, playerId: string, kind: LedgerEntry["kind"], amountCents: number, at = "19:00"): LedgerEntry => ({ id, playerId, kind, amountCents, createdAt: t(at), createdBy: "host" });

function game(over: Partial<GameForVerification> = {}): GameForVerification {
  return {
    startedAt: t("19:00"),
    endedAt: t("23:00"),
    defaultBuyInCents: 2000,
    players: ["a", "b", "c"].map((id) => ({ playerId: id, isGuest: false, joinedAt: t("19:00") })),
    entries: [
      entry("1", "a", "buy_in", 2000), entry("2", "b", "buy_in", 2000), entry("3", "c", "buy_in", 2000),
      entry("4", "a", "cash_out", 1000, "23:00"), entry("5", "b", "cash_out", 3000, "23:00"), entry("6", "c", "cash_out", 2000, "23:00"),
    ],
    confirmations: { a: t("23:10"), b: t("23:11"), c: t("23:12") },
    ...over,
  };
}

describe("verifyGame", () => {
  it("verifies a clean game", () => {
    expect(verifyGame(game())).toEqual({ verified: true, issues: [] });
  });

  it("guests don't count toward the 3 registered players and don't need to confirm", () => {
    const g = game();
    g.players[2]!.isGuest = true;
    delete g.confirmations.c;
    const r = verifyGame(g);
    expect(r.verified).toBe(false);
    expect(r.issues.map((i) => i.code)).toEqual(["too_few_registered_players"]);
  });

  it("requires all confirmations, and re-confirmation after edits", () => {
    const g = game({ confirmations: { a: t("23:10"), b: t("22:00") } });
    const codes = verifyGame(g).issues.map((i) => i.code);
    expect(codes).toContain("unconfirmed_players");
    expect(codes).toContain("stale_confirmation"); // b confirmed before their cash-out was logged
  });

  it("flags unbalanced ledgers, missing cash-outs, durations and huge entries", () => {
    const g = game({ endedAt: t("19:05"), entries: [...game().entries.slice(0, 5), entry("9", "a", "rebuy", 900000)] });
    const codes = verifyGame(g).issues.map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["unbalanced", "missing_cash_out", "duration_too_short", "entry_too_large"]));
    const early = game();
    early.players[0]!.leftAt = t("23:30");
    expect(verifyGame(early).issues.map((i) => i.code)).toEqual(["player_time_outside_game"]);
    expect(verifyGame(game({ endedAt: undefined })).issues.map((i) => i.code)).toContain("not_ended");
    expect(verifyGame(game({ endedAt: "2026-12-03T19:00:00Z" })).issues.map((i) => i.code)).toContain("duration_too_long");
  });

  it("computes per-player hours for late joins and early leaves", () => {
    expect(playerHours({ playerId: "a", isGuest: false, joinedAt: t("20:00"), leftAt: t("22:30") }, t("23:00"))).toBe(2.5);
    expect(playerHours({ playerId: "a", isGuest: false, joinedAt: t("20:00") }, t("23:00"))).toBe(3);
  });
});

describe("detectFlags", () => {
  const g = (id: string, day: number, nets: [string, number][], extra = {}) => ({
    gameId: id, roomId: "r", startedAt: `2026-11-${String(day).padStart(2, "0")}T19:00:00Z`, endedAt: `2026-11-${String(day).padStart(2, "0")}T23:00:00Z`,
    nets: nets.map(([playerId, netCents]) => ({ playerId, netCents })), ...extra,
  });

  it("flags repeated one-way money flow in small games", () => {
    const games = [1, 2, 3, 4].map((d) => g(`g${d}`, d, [["x", -5000], ["y", 5000], ["z", 0]]));
    const flags = detectFlags(games);
    expect(flags.filter((f) => f.reason === "one_way_flow")).toHaveLength(4);
  });

  it("does not flag normal variety or big tables", () => {
    const games = [
      g("g1", 1, [["x", -5000], ["y", 5000], ["z", 0]]),
      g("g2", 2, [["y", -5000], ["x", 5000], ["z", 0]]),
      g("g3", 3, [["x", -5000], ["z", 5000], ["y", 0]]),
      ...[4, 5, 6, 7].map((d) => g(`b${d}`, d, [["x", -5000], ["y", 5000], ["a", 0], ["b", 0], ["c", 0]])),
    ];
    expect(detectFlags(games)).toEqual([]);
  });

  it("flags impossible durations and edits after verification", () => {
    const flags = detectFlags([
      { ...g("g1", 1, []), endedAt: "2026-11-02T20:00:00Z" },
      g("g2", 2, [], { verifiedAt: "2026-11-02T23:30:00Z", lastLedgerChangeAt: "2026-11-03T10:00:00Z" }),
    ]);
    expect(flags.map((f) => f.reason).sort()).toEqual(["edited_after_verification", "impossible_duration"]);
  });
});
