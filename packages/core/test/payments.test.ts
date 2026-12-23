import { describe, expect, it } from "vitest";
import {
  emailOk, outstandingTabPlan, paymentOptions, PAYMENT_METHODS, tabBalances, timeToPayHours, validateHandle, validatePassword,
  type TabPayment,
} from "../src";

describe("payment handles", () => {
  it("validates each method", () => {
    expect(validateHandle("interac", "sam@example.com").ok).toBe(true);
    expect(validateHandle("interac", "(416) 555-0199").ok).toBe(true);
    expect(validateHandle("interac", "nope").ok).toBe(false);
    expect(validateHandle("paypal", "SamLee88").ok).toBe(true);
    expect(validateHandle("paypal", "sam lee").ok).toBe(false);
    expect(validateHandle("cashapp", "$sam-lee").ok).toBe(true);
    expect(validateHandle("cashapp", "sam").ok).toBe(true);
    expect(validateHandle("wise", "samuell2").ok).toBe(true);
    expect(validateHandle("venmo", "Sam-Lee").ok).toBe(true);
    expect(validateHandle("zelle", "sam@example.com").ok).toBe(true);
    expect(validateHandle("cash", "").ok).toBe(true);
  });
  it("normalizes handles", () => {
    expect(validateHandle("cashapp", "sam").value).toBe("$sam");
    expect(validateHandle("interac", "  Sam@Example.com ").value).toBe("sam@example.com");
    expect(validateHandle("paypal", "paypal.me/SamLee88").value).toBe("SamLee88");
  });
  it("lists every method with a label", () => {
    expect(PAYMENT_METHODS.map((m) => m.kind)).toContain("interac");
    expect(PAYMENT_METHODS.every((m) => m.label.length > 0)).toBe(true);
  });
});

describe("payment options", () => {
  it("Interac: copy fields only, never a link", () => {
    const o = paymentOptions({ kind: "interac", handle: "sam@example.com", autodeposit: true }, 1250, "CAD", "Stacks Dec 2 game");
    expect(o.url).toBeUndefined();
    expect(o.copy.map((c) => c.label)).toEqual(["Email or phone", "Amount", "Message"]);
    expect(o.copy[1]!.value).toBe("12.50");
    expect(o.note).toMatch(/Autodeposit/);
  });
  it("PayPal.me and Cash App links carry the amount", () => {
    expect(paymentOptions({ kind: "paypal", handle: "SamLee88" }, 1250, "CAD", "m").url).toBe("https://paypal.me/SamLee88/12.50CAD");
    expect(paymentOptions({ kind: "cashapp", handle: "$sam" }, 500, "USD", "m").url).toBe("https://cash.app/$sam/5.00");
  });
  it("Wise / Venmo open the profile; cash has no handle", () => {
    expect(paymentOptions({ kind: "wise", handle: "samuell2" }, 100, "CAD", "m").url).toBe("https://wise.com/pay/me/samuell2");
    expect(paymentOptions({ kind: "venmo", handle: "Sam-Lee" }, 100, "USD", "m").url).toBe("https://venmo.com/u/Sam-Lee");
    expect(paymentOptions({ kind: "cash", handle: "" }, 100, "CAD", "m").copy).toEqual([{ label: "Amount", value: "1.00" }]);
  });
});

describe("group tab", () => {
  const nets = [
    [{ playerId: "a", netCents: 3000 }, { playerId: "b", netCents: -1000 }, { playerId: "c", netCents: -2000 }],
    [{ playerId: "a", netCents: -500 }, { playerId: "b", netCents: 1500 }, { playerId: "c", netCents: -1000 }],
  ];
  it("adds up games and subtracts confirmed payments", () => {
    const pays: TabPayment[] = [
      { fromPlayerId: "c", toPlayerId: "a", amountCents: 2000, status: "confirmed_received" },
      { fromPlayerId: "b", toPlayerId: "a", amountCents: 100, status: "marked_sent" },
    ];
    const bal = tabBalances(nets, pays);
    expect(bal).toEqual([
      { playerId: "a", netCents: 500, pendingCents: -100 },
      { playerId: "b", netCents: 500, pendingCents: 100 },
      { playerId: "c", netCents: -1000, pendingCents: 0 },
    ]);
    expect(bal.reduce((s, b) => s + b.netCents, 0)).toBe(0);
  });
  it("plans the fewest payments for what's still owed (pending payments count as paid)", () => {
    const plan = outstandingTabPlan(nets, [{ fromPlayerId: "c", toPlayerId: "a", amountCents: 2000, status: "marked_sent" }]);
    expect(plan).toEqual([
      { fromPlayerId: "c", toPlayerId: "a", amountCents: 500 },
      { fromPlayerId: "c", toPlayerId: "b", amountCents: 500 },
    ]);
  });
  it("nothing to plan when everyone is square", () => {
    expect(outstandingTabPlan([[{ playerId: "a", netCents: 0 }]], [])).toEqual([]);
  });
});

describe("time to pay", () => {
  it("median hours from game end to confirmed", () => {
    expect(timeToPayHours([
      { endedAt: "2026-12-01T00:00:00Z", receivedAt: "2026-12-01T02:00:00Z" },
      { endedAt: "2026-12-01T00:00:00Z", receivedAt: "2026-12-01T10:00:00Z" },
      { endedAt: "2026-12-01T00:00:00Z", receivedAt: "2026-12-02T00:00:00Z" },
      { endedAt: "2026-12-01T00:00:00Z" },
    ])).toBe(10);
    expect(timeToPayHours([])).toBeUndefined();
  });
});

describe("account fields", () => {
  it("checks email shape", () => {
    expect(emailOk("a@b.co")).toBe(true);
    expect(emailOk("a@b")).toBe(false);
    expect(emailOk("a b@c.com")).toBe(false);
  });
  it("checks passwords", () => {
    expect(validatePassword("short", { username: "sam", email: "s@x.com" }).ok).toBe(false);
    expect(validatePassword("sam12345", { username: "sam12345", email: "s@x.com" }).ok).toBe(false);
    expect(validatePassword("password1", { username: "sam", email: "s@x.com" }).ok).toBe(false);
    expect(validatePassword("river-tilt-42", { username: "sam", email: "s@x.com" }).ok).toBe(true);
    expect(validatePassword("x".repeat(201), { username: "sam", email: "s@x.com" }).ok).toBe(false);
  });
});
