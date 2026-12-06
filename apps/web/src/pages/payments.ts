/** Pay: what you owe, what you're owed, and how to pay each person. Stacks never moves money itself. */
import { PAYMENT_METHODS, paymentOptions, type PaymentMethodKind } from "@poker/core";
import { act, api, copy, money, render, S, useData } from "../lib/app";
import { fmtDate, fmtHours, h, pill, timeAgo, type Kids } from "../lib/dom";

export interface Method { kind: string; handle: string; autodeposit: boolean; preferred: boolean }
export interface PaymentDto {
  id: string; gameId: string | null; groupId: string; from: string; to: string; fromUser: string | null; toUser: string | null;
  fromName: string; toName: string; amountCents: number; currency: string; status: "unpaid" | "marked_sent" | "confirmed_received" | "cancelled";
  method: string | null; sentAt: string | null; receivedAt: string | null; createdAt: string; reminders: string[];
}
interface PaymentsData {
  payments: (PaymentDto & { gameName: string; groupName: string; memo: string; receiverMethods: Method[] })[];
  summary: { iOweCents: number; owedToMeCents: number; medianHoursToPay: number | null };
}

export const methodLabel = (k: string) => PAYMENT_METHODS.find((m) => m.kind === k)?.label ?? k;

export function statusPill(p: PaymentDto) {
  if (p.status === "confirmed_received") return pill("good", "✓", "Received");
  if (p.status === "marked_sent") return pill("warn", "→", "Sent, waiting");
  return pill("neutral", "○", "Unpaid");
}

/** One payment with the right buttons for whoever is looking at it. */
export function paymentCard(p: PaymentDto, opts: { memo: string; methods: Method[]; context?: string; after: string[] }): Node {
  const meId = S.me!.user.id;
  const iPay = p.fromUser === meId;
  const iGet = p.toUser === meId;
  const canPay = iPay || !p.fromUser; // anyone in the group can tick off a guest's side
  const canGet = iGet || !p.toUser;
  const cur = p.currency;
  const run = (action: string, ok: string, extra: Record<string, unknown> = {}) =>
    act(() => api("POST", `/api/payments/${p.id}/action`, { action, ...extra }), ok, [...opts.after, "payments"]);
  const pickKey = `paypick:${p.id}`;
  const methods = opts.methods;
  const picked = (S.ui[pickKey] as string | undefined) ?? methods.find((m) => m.preferred)?.kind ?? methods[0]?.kind;
  const method = methods.find((m) => m.kind === picked);
  const title = iPay ? `You pay ${p.toName}` : iGet ? `${p.fromName} pays you` : `${p.fromName} pays ${p.toName}`;

  const howTo = (): Node | null => {
    if (!iPay || p.status !== "unpaid") return null;
    if (p.toUser == null) return h("p", { class: "small muted" }, `${p.toName} is a guest. Pay them however you agreed, then tap "I sent it".`);
    if (!methods.length) return h("p", { class: "small muted" }, `${p.toName} hasn't added a payment method yet. Ask them how they'd like to be paid, or pay in cash.`);
    const o = paymentOptions({ kind: method!.kind as PaymentMethodKind, handle: method!.handle, autodeposit: method!.autodeposit }, p.amountCents, cur, opts.memo);
    return h("div", { class: "card inset" },
      methods.length > 1 ? h("div", { class: "seg", role: "group", "aria-label": "Pay with", style: "margin-bottom:8px" },
        methods.map((m) => h("button", { "aria-pressed": String(m.kind === picked), onclick: () => { S.ui[pickKey] = m.kind; render(); } }, methodLabel(m.kind)))) :
        h("div", { class: "small muted", style: "margin-bottom:6px" }, `${p.toName} takes ${o.label}`),
      o.copy.map((c) => h("div", { class: "copyrow" },
        h("div", { class: "grow" }, h("div", { class: "small muted" }, c.label), h("div", { class: "num", style: "word-break:break-all" }, c.value)),
        h("button", { class: "small", "aria-label": `Copy ${c.label}`, onclick: () => copy(c.value, c.label.toLowerCase()) }, "Copy"))),
      o.url ? h("a", { class: "btn block", href: o.url, target: "_blank", rel: "noopener noreferrer", style: "margin-top:8px" }, `Open ${o.label} ↗`) : null,
      o.note ? h("p", { class: "small muted" }, o.note) : null);
  };

  const buttons: Node[] = [];
  if (p.status === "unpaid" && canPay) buttons.push(h("button", { class: "primary", disabled: S.busy, onclick: () => run("mark_sent", "Marked as sent. They'll be asked to confirm.", method && iPay ? { method: method.kind } : {}) }, iPay ? "I sent it" : `${p.fromName} paid`));
  if (p.status !== "confirmed_received" && canGet) buttons.push(h("button", { class: p.status === "marked_sent" ? "primary" : "", disabled: S.busy, onclick: () => run("confirm_received", "Confirmed. All square.") }, iGet ? "Got it" : `${p.toName} got it`));
  if (p.status === "unpaid" && iGet && p.fromUser) {
    const left = 3 - p.reminders.length;
    buttons.push(h("button", { class: "ghost", disabled: S.busy || left <= 0, onclick: () => act(() => api("POST", `/api/payments/${p.id}/remind`), "Reminder sent", [...opts.after, "payments"]) },
      left <= 0 ? "No reminders left" : "Send a reminder"));
  }
  if ((p.status === "marked_sent" && canPay) || (p.status === "confirmed_received" && canGet)) buttons.push(h("button", { class: "ghost small", disabled: S.busy, onclick: () => run("undo", "Undone") }, "Undo"));

  return h("div", { class: "card" },
    h("div", { class: "row between nowrap" },
      h("div", { class: "grow" }, h("div", { style: "font-weight:700" }, title), opts.context ? h("div", { class: "small muted" }, opts.context) : null),
      h("div", { style: "text-align:right" }, h("div", { class: "num", style: "font-size:20px;font-weight:800" }, money(p.amountCents, cur)), statusPill(p))),
    p.status === "marked_sent" && p.sentAt ? h("p", { class: "small muted" }, `Marked sent ${timeAgo(p.sentAt)}${p.method ? ` by ${methodLabel(p.method)}` : ""}.`) : null,
    p.status === "confirmed_received" && p.receivedAt ? h("p", { class: "small muted" }, `Confirmed ${timeAgo(p.receivedAt)}.`) : null,
    p.reminders.length && p.status === "unpaid" ? h("p", { class: "small muted" }, `${p.reminders.length} reminder${p.reminders.length > 1 ? "s" : ""} sent.`) : null,
    howTo(),
    buttons.length ? h("div", { class: "row", style: "margin-top:8px" }, buttons) : null);
}

export function paymentsPage(): Kids {
  const { data, error } = useData<PaymentsData>("payments", () => api<PaymentsData>("GET", "/api/payments"));
  const head = [h("h1", null, "Pay"), h("p", { class: "muted" }, "Stacks works out who pays whom. You pay each other directly with e-Transfer, PayPal, cash or whatever you like, then tick it off here.")];
  if (error) return [...head, h("div", { class: "banner bad" }, error)];
  if (!data) return [...head, h("p", { class: "muted" }, "Loading…")];
  const meId = S.me!.user.id;
  const cur = data.payments[0]?.currency ?? S.me!.groups[0]?.currency ?? "CAD";
  const open = data.payments.filter((p) => p.status !== "confirmed_received");
  const owe = open.filter((p) => p.fromUser === meId);
  const owed = open.filter((p) => p.toUser === meId);
  const done = data.payments.filter((p) => p.status === "confirmed_received").slice(0, 20);
  const ctx = (p: PaymentsData["payments"][number]) => `${p.gameName} · ${p.groupName}`;
  const cardFor = (p: PaymentsData["payments"][number]) => paymentCard(p, { memo: p.memo, methods: p.receiverMethods, context: ctx(p), after: ["game:", "tab:"] });
  return [
    ...head,
    h("div", { class: "grid3" },
      h("div", { class: "stat" }, h("div", { class: "k" }, "You owe"), h("div", { class: `v ${data.summary.iOweCents ? "neg" : ""}` }, money(data.summary.iOweCents, cur))),
      h("div", { class: "stat" }, h("div", { class: "k" }, "Owed to you"), h("div", { class: `v ${data.summary.owedToMeCents ? "pos" : ""}` }, money(data.summary.owedToMeCents, cur))),
      h("div", { class: "stat" }, h("div", { class: "k" }, "You usually pay in"), h("div", { class: "v" }, data.summary.medianHoursToPay == null ? "–" : fmtHours(data.summary.medianHoursToPay)))),
    !S.me!.methods.length ? h("div", { class: "banner info row between" }, h("span", null, "Add how you like to be paid so friends can pay you in a tap."), h("a", { class: "btn small primary", href: "#/profile" }, "Add a method")) : null,
    h("h2", null, "You owe"),
    owe.length ? owe.map(cardFor) : h("p", { class: "muted small" }, "Nothing. You're all square."),
    h("h2", null, "Owed to you"),
    owed.length ? owed.map(cardFor) : h("p", { class: "muted small" }, "Nobody owes you right now."),
    done.length ? [h("h2", null, "History"), h("div", { class: "card" }, done.map((p) => h("div", { class: "item" },
      h("div", { class: "grow" }, h("div", null, p.fromUser === meId ? `You → ${p.toName}` : p.toUser === meId ? `${p.fromName} → you` : `${p.fromName} → ${p.toName}`),
        h("div", { class: "small muted" }, `${ctx(p)} · ${fmtDate(p.receivedAt ?? p.createdAt)}${p.method ? ` · ${methodLabel(p.method)}` : ""}`)),
      h("span", { class: "num" }, money(p.amountCents, p.currency)))))] : null,
  ];
}
