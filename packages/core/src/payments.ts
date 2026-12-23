/**
 * Payment helpers for settling up OUTSIDE the app. Stacks never moves money: these only
 * describe who should pay whom, build copy-and-paste details or a public profile link
 * for the payment app the receiver chose, and track status.
 */
import { assertCents, sumCents, type Cents, type CurrencyCode } from "./money";
import { median, settleFewestPayments, type Net, type Payment, type PaymentStatus } from "./settlement";

export type PaymentMethodKind = "interac" | "paypal" | "wise" | "cashapp" | "venmo" | "zelle" | "cash";

export const PAYMENT_METHODS: { kind: PaymentMethodKind; label: string; hint: string; placeholder: string }[] = [
  { kind: "interac", label: "Interac e-Transfer", hint: "Email or mobile number registered for e-Transfer", placeholder: "you@example.com" },
  { kind: "paypal", label: "PayPal.me", hint: "Your PayPal.me name", placeholder: "YourName" },
  { kind: "wise", label: "Wise", hint: "Your Wisetag", placeholder: "yourtag" },
  { kind: "cashapp", label: "Cash App", hint: "Your $Cashtag", placeholder: "$yourtag" },
  { kind: "venmo", label: "Venmo", hint: "Your Venmo username", placeholder: "your-name" },
  { kind: "zelle", label: "Zelle", hint: "Email or mobile number enrolled in Zelle", placeholder: "you@example.com" },
  { kind: "cash", label: "Cash in person", hint: "No details needed", placeholder: "" },
];

export interface PaymentMethod {
  kind: PaymentMethodKind;
  handle: string;
  /** Interac only: the receiver has Autodeposit on, so no security question is needed. */
  autodeposit?: boolean;
}

export function emailOk(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}
const phoneOk = (s: string) => /^\+?[\d\s().-]{10,20}$/.test(s) && s.replace(/\D/g, "").length >= 10;

export function validateHandle(kind: PaymentMethodKind, raw: string): { ok: boolean; value: string; message?: string } {
  const v = raw.trim();
  switch (kind) {
    case "interac":
    case "zelle": {
      const lower = v.toLowerCase();
      if (emailOk(lower)) return { ok: true, value: lower };
      if (phoneOk(v)) return { ok: true, value: v };
      return { ok: false, value: v, message: "Enter the email or mobile number you registered." };
    }
    case "paypal": {
      const h = v.replace(/^(https?:\/\/)?(www\.)?(paypal\.me|paypal\.com\/paypalme)\//i, "").replace(/\/$/, "");
      return /^[A-Za-z0-9]{1,20}$/.test(h) ? { ok: true, value: h } : { ok: false, value: v, message: "PayPal.me names use letters and numbers only." };
    }
    case "wise":
      return /^@?[A-Za-z0-9._-]{2,40}$/.test(v) ? { ok: true, value: v.replace(/^@/, "") } : { ok: false, value: v, message: "Enter your Wisetag." };
    case "cashapp": {
      const h = v.startsWith("$") ? v : "$" + v;
      return /^\$[A-Za-z][A-Za-z0-9_-]{0,19}$/.test(h) ? { ok: true, value: h } : { ok: false, value: v, message: "Cashtags start with a letter, e.g. $sam." };
    }
    case "venmo":
      return /^@?[A-Za-z0-9_-]{5,30}$/.test(v) ? { ok: true, value: v.replace(/^@/, "") } : { ok: false, value: v, message: "Enter your Venmo username." };
    case "cash":
      return { ok: true, value: "" };
  }
}

export interface PaymentOptions {
  label: string;
  /** Public profile link that opens the payment app or site (never sends money by itself). */
  url?: string;
  copy: { label: string; value: string }[];
  note?: string;
}

const plain = (cents: Cents) => {
  assertCents(cents);
  return (cents / 100).toFixed(2);
};

export function paymentOptions(m: PaymentMethod, amountCents: Cents, currency: CurrencyCode, memo: string): PaymentOptions {
  const amount = plain(amountCents);
  const label = PAYMENT_METHODS.find((x) => x.kind === m.kind)!.label;
  switch (m.kind) {
    case "interac":
      return {
        label,
        copy: [{ label: "Email or phone", value: m.handle }, { label: "Amount", value: amount }, { label: "Message", value: memo }],
        note: m.autodeposit ? "Autodeposit is on: no security question needed." : "Open your bank app, choose Send e-Transfer, and paste these in.",
      };
    case "zelle":
      return { label, copy: [{ label: "Email or phone", value: m.handle }, { label: "Amount", value: amount }, { label: "Memo", value: memo }], note: "Open your bank app and choose Zelle." };
    case "paypal":
      return { label, url: `https://paypal.me/${encodeURIComponent(m.handle)}/${amount}${currency}`, copy: [{ label: "Amount", value: amount }, { label: "Note", value: memo }], note: "Choose \"Friends and Family\" if PayPal asks." };
    case "cashapp":
      return { label, url: `https://cash.app/${m.handle}/${amount}`, copy: [{ label: "Amount", value: amount }, { label: "Note", value: memo }] };
    case "wise":
      return { label, url: `https://wise.com/pay/me/${encodeURIComponent(m.handle)}`, copy: [{ label: "Amount", value: amount }, { label: "Reference", value: memo }] };
    case "venmo":
      return { label, url: `https://venmo.com/u/${encodeURIComponent(m.handle)}`, copy: [{ label: "Amount", value: amount }, { label: "Note", value: memo }] };
    case "cash":
      return { label, copy: [{ label: "Amount", value: amount }] };
  }
}

// ---- Group tab (carry balances across games, settle when you like) ---------

export interface TabPayment extends Payment {
  status: PaymentStatus;
}

export interface TabBalance {
  playerId: string;
  /** What the group owes this player (+) or this player owes (-), after confirmed payments. */
  netCents: Cents;
  /** Effect of payments sent but not yet confirmed (+ = this player has sent money). */
  pendingCents: Cents;
}

export function tabBalances(gameNets: readonly (readonly Net[])[], payments: readonly TabPayment[]): TabBalance[] {
  const net = new Map<string, Cents>();
  const pending = new Map<string, Cents>();
  const add = (m: Map<string, Cents>, k: string, v: Cents) => m.set(k, (m.get(k) ?? 0) + v);
  for (const g of gameNets) for (const n of g) {
    assertCents(n.netCents);
    add(net, n.playerId, n.netCents);
  }
  for (const p of payments) {
    assertCents(p.amountCents);
    const target = p.status === "confirmed_received" ? net : pending;
    add(target, p.fromPlayerId, p.amountCents);
    add(target, p.toPlayerId, -p.amountCents);
    if (!net.has(p.fromPlayerId)) net.set(p.fromPlayerId, 0);
    if (!net.has(p.toPlayerId)) net.set(p.toPlayerId, 0);
  }
  return [...net.keys()].sort().map((playerId) => ({ playerId, netCents: net.get(playerId)!, pendingCents: pending.get(playerId) ?? 0 }));
}

/** Fewest payments that square the tab, treating payments already sent as paid. */
export function outstandingTabPlan(gameNets: readonly (readonly Net[])[], payments: readonly TabPayment[]): Payment[] {
  const bal = tabBalances(gameNets, payments).map((b) => ({ playerId: b.playerId, netCents: b.netCents + b.pendingCents }));
  if (sumCents(bal.map((b) => b.netCents)) !== 0) throw new Error("Tab doesn't balance");
  return settleFewestPayments(bal.filter((b) => b.netCents !== 0));
}

/** Median hours from game end until the receiver confirmed, over confirmed payments. */
export function timeToPayHours(rows: readonly { endedAt: string; receivedAt?: string | null }[]): number | undefined {
  const hrs = rows.filter((r) => r.receivedAt).map((r) => (Date.parse(r.receivedAt!) - Date.parse(r.endedAt)) / 3_600_000);
  const m = median(hrs);
  return m === undefined ? undefined : Math.round(m * 10) / 10;
}

// ---- Account fields --------------------------------------------------------

const COMMON = new Set(["password", "password1", "12345678", "123456789", "qwerty123", "iloveyou", "poker123", "letmein1", "11111111"]);

export function validatePassword(pw: string, ctx: { username: string; email: string }): { ok: boolean; message?: string } {
  if (pw.length < 8) return { ok: false, message: "Use at least 8 characters." };
  if (pw.length > 200) return { ok: false, message: "Use 200 characters or fewer." };
  const lower = pw.toLowerCase();
  if (COMMON.has(lower)) return { ok: false, message: "That password is too common. Try a short phrase." };
  if (lower === ctx.username.toLowerCase() || lower === ctx.email.toLowerCase()) return { ok: false, message: "Don't use your username or email as your password." };
  return { ok: true };
}
