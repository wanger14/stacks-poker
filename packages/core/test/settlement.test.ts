import { describe, expect, it } from "vitest";
import { applyCarryOver, canSendReminder, median, nextPaymentStatus, paymentsSettle, settleFewestPayments, settlementMemo, settleWithBanker, SettlementError, type Net } from "../src";

const nets = (o: Record<string, number>): Net[] => Object.entries(o).map(([playerId, netCents]) => ({ playerId, netCents }));

describe("settleFewestPayments", () => {
  it("settles a simple game", () => {
    const n = nets({ maya: -4000, leo: 3500, sam: 500 });
    const p = settleFewestPayments(n);
    expect(p).toEqual([
      { fromPlayerId: "maya", toPlayerId: "leo", amountCents: 3500 },
      { fromPlayerId: "maya", toPlayerId: "sam", amountCents: 500 },
    ]);
    expect(paymentsSettle(n, p)).toBe(true);
  });

  it("uses a single payment when amounts match", () => {
    expect(settleFewestPayments(nets({ a: -2500, b: 2500, c: 0 }))).toHaveLength(1);
  });

  it("refuses unbalanced nets and floats", () => {
    expect(() => settleFewestPayments(nets({ a: -100, b: 99 }))).toThrow(SettlementError);
    expect(() => settleFewestPayments(nets({ a: -0.5, b: 0.5 }))).toThrow();
  });

  it("property: random balanced games settle exactly, with at most n-1 payments, deterministically", () => {
    let seed = 42;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let trial = 0; trial < 500; trial++) {
      const size = 2 + Math.floor(rand() * 9);
      const vals = Array.from({ length: size - 1 }, () => Math.floor(rand() * 20001) - 10000);
      vals.push(-vals.reduce((a, b) => a + b, 0));
      const n = vals.map((v, i) => ({ playerId: `p${i}`, netCents: v }));
      const p = settleFewestPayments(n);
      expect(paymentsSettle(n, p)).toBe(true);
      expect(p.length).toBeLessThanOrEqual(size - 1);
      expect(settleFewestPayments([...n].reverse())).toEqual(p);
    }
  });
});

describe("settleWithBanker", () => {
  it("routes everything through the banker", () => {
    const n = nets({ host: 1000, a: -3000, b: 2000 });
    const p = settleWithBanker(n, "host");
    expect(p).toEqual([
      { fromPlayerId: "a", toPlayerId: "host", amountCents: 3000 },
      { fromPlayerId: "host", toPlayerId: "b", amountCents: 2000 },
    ]);
    expect(paymentsSettle(n, p)).toBe(true);
    expect(() => settleWithBanker(n, "zed")).toThrow(SettlementError);
  });
});

describe("carry-over", () => {
  it("accumulates room balances across games", () => {
    expect(applyCarryOver(nets({ a: -1000, b: 1000 }), nets({ a: 1500, c: -1500 }))).toEqual(nets({ a: 500, b: 1000, c: -1500 }));
  });
});

describe("payment status", () => {
  it("follows Unpaid -> Marked sent -> Confirmed received", () => {
    expect(nextPaymentStatus("unpaid", "mark_sent", "payer")).toBe("marked_sent");
    expect(nextPaymentStatus("marked_sent", "confirm_received", "receiver")).toBe("confirmed_received");
    expect(nextPaymentStatus("unpaid", "confirm_received", "receiver")).toBe("confirmed_received");
    expect(nextPaymentStatus("marked_sent", "undo", "payer")).toBe("unpaid");
    expect(nextPaymentStatus("confirmed_received", "undo", "receiver")).toBe("marked_sent");
    expect(() => nextPaymentStatus("unpaid", "confirm_received", "payer")).toThrow(SettlementError);
    expect(() => nextPaymentStatus("confirmed_received", "mark_sent", "payer")).toThrow(SettlementError);
  });
});

describe("helpers", () => {
  it("builds a short memo", () => {
    expect(settlementMemo("Stacks", new Date(2026, 11, 2))).toBe("Stacks Dec 2 game");
  });
  it("computes medians", () => {
    expect(median([])).toBeUndefined();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
  it("rate-limits reminders", () => {
    const now = new Date("2026-12-03T12:00:00Z");
    expect(canSendReminder([], now)).toBe(true);
    expect(canSendReminder(["2026-12-03T00:00:00Z"], now)).toBe(false);
    expect(canSendReminder(["2026-12-02T11:00:00Z"], now)).toBe(true);
    expect(canSendReminder(["a", "b", "c"], now)).toBe(false);
    expect(canSendReminder([], now, { minHoursBetween: 24, maxReminders: 3, enabled: false })).toBe(false);
  });
});
