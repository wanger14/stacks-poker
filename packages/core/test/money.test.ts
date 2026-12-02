import { describe, expect, it } from "vitest";
import { addMoney, chipsToCents, formatMoney, formatSigned, money, MoneyError, parseMoney, splitEvenly, sumCents, assertSameCurrency } from "../src";

describe("parseMoney", () => {
  it.each([
    ["20", 2000],
    ["12.5", 1250],
    ["12.50", 1250],
    ["$1,250.75", 125075],
    ["-3.10", -310],
    ["0.01", 1],
    [" 7. ", 700],
  ])("%s -> %i cents", (input, cents) => expect(parseMoney(input)).toBe(cents));

  it.each(["", "abc", "1.234", "1.2.3", "--1", "1e5"])("rejects %s", (input) => {
    expect(() => parseMoney(input)).toThrow(MoneyError);
  });

  it("avoids float errors (0.1 + 0.2)", () => {
    expect(parseMoney("0.10") + parseMoney("0.20")).toBe(30);
  });
});

describe("formatting", () => {
  it("formats CAD", () => {
    expect(formatMoney(125075, "CAD")).toBe("$1,250.75");
    expect(formatSigned(2000)).toBe("+$20.00");
    expect(formatSigned(-550)).toBe("-$5.50");
    expect(formatSigned(0)).toBe("$0.00");
  });
  it("rejects non-integer cents", () => {
    expect(() => formatMoney(1.5)).toThrow(MoneyError);
  });
});

describe("arithmetic", () => {
  it("sums cents and rejects floats", () => {
    expect(sumCents([100, 250, -50])).toBe(300);
    expect(() => sumCents([0.1])).toThrow(MoneyError);
  });
  it("never mixes currencies", () => {
    expect(addMoney(money(100, "CAD"), money(50, "CAD"))).toEqual({ cents: 150, currency: "CAD" });
    expect(() => addMoney(money(100, "CAD"), money(50, "USD"))).toThrow(/mix currencies/);
    expect(assertSameCurrency([])).toBeUndefined();
    expect(() => money(1, "cad")).toThrow(MoneyError);
  });
  it("splits evenly, remainder to first shares, always summing to total", () => {
    expect(splitEvenly(100, 3)).toEqual([34, 33, 33]);
    expect(splitEvenly(-100, 3)).toEqual([-34, -33, -33]);
    expect(splitEvenly(0, 2)).toEqual([0, 0]);
    for (let t = -50; t <= 50; t++) for (let p = 1; p <= 7; p++) expect(sumCents(splitEvenly(t, p))).toBe(t);
    expect(() => splitEvenly(10, 0)).toThrow(MoneyError);
  });
  it("converts chips", () => {
    expect(chipsToCents(400, 25)).toBe(10000);
    expect(() => chipsToCents(-1, 25)).toThrow(MoneyError);
    expect(() => chipsToCents(1.5, 25)).toThrow(MoneyError);
  });
});
