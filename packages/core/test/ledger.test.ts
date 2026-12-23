import { describe, expect, it } from "vitest";
import { auditTrail, checkBalance, effectiveEntries, LedgerError, playerTotals, resolveGap, validateEntry, type LedgerEntry } from "../src";

const e = (id: string, playerId: string, kind: LedgerEntry["kind"], amountCents: number, at: string, extra: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id, playerId, kind, amountCents, createdAt: `2026-12-02T${at}:00Z`, createdBy: "host", ...extra,
});

const base: LedgerEntry[] = [
  e("1", "maya", "buy_in", 2000, "19:00"),
  e("2", "leo", "buy_in", 2000, "19:00"),
  e("3", "sam", "buy_in", 2000, "19:05"),
  e("4", "maya", "rebuy", 2000, "20:30"),
  e("5", "maya", "cash_out", 0, "23:00"),
  e("6", "leo", "cash_out", 5500, "23:00"),
  e("7", "sam", "cash_out", 2500, "23:00"),
];

describe("ledger", () => {
  it("totals per player", () => {
    const t = playerTotals(base, ["maya", "leo", "sam"]);
    expect(t.map((x) => x.netCents)).toEqual([-4000, 3500, 500]);
    expect(t[0]!.rebuys).toBe(1);
    expect(checkBalance(t)).toMatchObject({ potCents: 8000, gapCents: 0, canFinalize: true });
  });

  it("applies corrections as new rows, latest wins, and records audit", () => {
    const entries = [...base, e("8", "leo", "cash_out", 6000, "23:05", { correctsEntryId: "6", createdBy: "leo" }), e("9", "leo", "cash_out", 5500, "23:10", { correctsEntryId: "6" })];
    expect(effectiveEntries(entries).find((x) => x.id === "6")!.amountCents).toBe(5500);
    expect(auditTrail(entries)).toEqual([
      expect.objectContaining({ entryId: "6", oldAmountCents: 5500, newAmountCents: 6000, by: "leo" }),
      expect.objectContaining({ entryId: "6", oldAmountCents: 6000, newAmountCents: 5500, by: "host" }),
    ]);
    expect(entries).toHaveLength(9); // nothing removed
  });

  it("a correction to 0 removes a buy-in", () => {
    const entries = [...base, e("8", "maya", "rebuy", 0, "23:30", { correctsEntryId: "4" })];
    const t = playerTotals(entries, ["maya"]);
    expect(t[0]!.boughtInCents).toBe(2000);
    expect(t[0]!.rebuys).toBe(0);
  });

  it("blocks finalizing when unbalanced or a cash-out is missing", () => {
    const off = base.map((x) => (x.id === "6" ? { ...x, amountCents: 6000 } : x));
    expect(checkBalance(playerTotals(off, ["maya", "leo", "sam"]))).toMatchObject({ gapCents: 500, canFinalize: false });
    const missing = base.filter((x) => x.id !== "7");
    expect(checkBalance(playerTotals(missing, ["maya", "leo", "sam"]))).toMatchObject({ missingCashOuts: ["sam"], canFinalize: false });
  });

  it("resolves a gap explicitly by splitting or assigning", () => {
    const meta = { createdAt: "2026-12-02T23:30:00Z", createdBy: "host", newId: (() => { let i = 100; return () => String(i++); })() };
    const off = base.map((x) => (x.id === "6" ? { ...x, amountCents: 5600 } : x)); // +100 gap
    const ids = ["maya", "leo", "sam"];
    const split = resolveGap(100, { type: "split_evenly", playerIds: ids }, meta);
    expect(split.map((s) => s.amountCents)).toEqual([-34, -33, -33]);
    expect(checkBalance(playerTotals([...off, ...split], ids)).balanced).toBe(true);
    const assigned = resolveGap(100, { type: "assign", playerId: "leo" }, meta);
    expect(assigned).toHaveLength(1);
    expect(checkBalance(playerTotals([...off, ...assigned], ids)).balanced).toBe(true);
    expect(resolveGap(0, { type: "assign", playerId: "leo" }, meta)).toEqual([]);
    expect(() => resolveGap(5, { type: "split_evenly", playerIds: [] }, meta)).toThrow(LedgerError);
  });

  it("validates entries", () => {
    expect(() => validateEntry(e("x", "maya", "buy_in", -1, "19:00"), base)).toThrow(/negative/);
    expect(() => validateEntry(e("x", "maya", "buy_in", 1.5, "19:00"), base)).toThrow();
    expect(() => validateEntry(e("x", "maya", "buy_in", 100, "19:00", { correctsEntryId: "nope" }), base)).toThrow(/unknown/);
    expect(() => validateEntry(e("x", "leo", "buy_in", 100, "19:00", { correctsEntryId: "1" }), base)).toThrow(/same player/);
    const chain = [...base, e("8", "maya", "buy_in", 100, "21:00", { correctsEntryId: "1" })];
    expect(() => validateEntry(e("x", "maya", "buy_in", 100, "21:00", { correctsEntryId: "8" }), chain)).toThrow(/original/);
    expect(() => validateEntry(e("x", "maya", "adjustment", -100, "21:00"), base)).not.toThrow();
  });
});
