/** One game: the live ledger (buy-ins, rebuys, cash-outs, fixes) and, once ended, results, confirmations and payments. */
import { chipsToCents, effectiveEntries, parseMoney, type BalanceCheck, type LedgerEntry, type PlayerTotals } from "@poker/core";
import { act, api, clearDrafts, draft, go, input, money, refresh, render, S, signed, useData, watchGroup } from "../lib/app";
import { avatar, fmtDate, fmtHours, fmtTime, h, hoursBetween, pill, signClass, type Kids } from "../lib/dom";
import { useGroup } from "./groups";
import { paymentCard, type Method, type PaymentDto } from "./payments";

interface GameData {
  game: { id: string; groupId: string; name: string; currency: string; status: "live" | "ended"; defaultBuyInCents: number; bigBlindCents: number; centsPerChip: number;
    settleMode: string | null; bankerPid: string | null; verified: boolean; startedAt: string; endedAt: string | null; createdBy: string; memo: string | null };
  players: { pid: string; userId: string | null; guestName: string | null; name: string; username: string | null; joinedAt: string }[];
  entries: LedgerEntry[];
  totals: PlayerTotals[];
  balance: BalanceCheck;
  confirmations: Record<string, string>;
  payments: PaymentDto[];
  verification: { verified: boolean; issues: { code: string; message: string }[] };
  methods: Record<string, Method[]>;
  me: string;
}

const KIND_LABEL: Record<string, string> = { buy_in: "Buy-in", rebuy: "Rebuy", cash_out: "Cash-out", adjustment: "Fix" };

export function gamePage(id: string): Kids {
  const { data, error } = useData<GameData>(`game:${id}`, () => api<GameData>("GET", `/api/games/${id}`));
  if (data) watchGroup(data.game.groupId, () => refresh(`game:${id}`, `group:${data.game.groupId}`, "payments"));
  if (error) return [h("a", { class: "back", href: "#/groups" }, "‹ Groups"), h("div", { class: "banner bad" }, error)];
  if (!data) return [h("p", { class: "muted" }, "Loading…")];
  const g = data.game;
  return [
    h("a", { class: "back", href: `#/group/${g.groupId}` }, "‹ Group"),
    h("div", { class: "row between" },
      h("div", null, h("h1", { style: "margin-bottom:0" }, g.name),
        h("div", { class: "small muted" }, `${fmtDate(g.startedAt)} · started ${fmtTime(g.startedAt)}${g.endedAt ? ` · ${fmtHours(hoursBetween(g.startedAt, g.endedAt))}` : ""}`)),
      g.status === "live" ? pill("warn", "●", "Live") : g.verified ? pill("good", "✓", "Verified") : pill("neutral", "○", "Unverified")),
    g.status === "live" ? liveView(data) : endedView(data),
  ];
}

// ------------------------------------------------------------------ live
function liveView(d: GameData): Kids {
  const g = d.game;
  const cur = g.currency;
  const nameOf = (pid: string) => d.players.find((p) => p.pid === pid)?.name ?? "Player";
  const post = (body: Record<string, unknown>, ok: string) => act(() => api("POST", `/api/games/${g.id}/entries`, body), ok, [`game:${g.id}`]);
  const open = S.ui.openPlayer as string | undefined;
  const bal = d.balance;
  const live = effectiveEntries(d.entries);

  const playerRow = (t: PlayerTotals) => {
    const p = d.players.find((x) => x.pid === t.playerId)!;
    const isOpen = open === p.pid;
    const cashEntry = live.find((e) => e.playerId === p.pid && e.kind === "cash_out");
    return h("div", { class: "card", style: "padding:12px" },
      h("button", { class: "playerrow", "aria-expanded": String(isOpen), onclick: () => { S.ui.openPlayer = isOpen ? undefined : p.pid; render(); } },
        avatar(p.name, p.pid, { guest: !p.userId }),
        h("div", { class: "grow", style: "text-align:left" },
          h("div", { style: "font-weight:700" }, p.name, p.userId === d.me ? " (you)" : "", !p.userId ? h("span", { class: "chip", style: "margin-left:6px" }, "guest") : null),
          h("div", { class: "small muted" }, `In ${money(t.boughtInCents, cur)}${t.rebuys ? ` · ${t.rebuys} rebuy${t.rebuys > 1 ? "s" : ""}` : ""}`)),
        h("div", { style: "text-align:right" },
          t.hasCashOut ? h("div", { class: `num ${signClass(t.netCents)}`, style: "font-weight:800" }, signed(t.netCents, cur)) : h("div", { class: "small muted" }, "playing"),
          t.hasCashOut ? h("div", { class: "small muted" }, `out ${money(t.cashedOutCents, cur)}`) : null)),
      isOpen ? h("div", { style: "margin-top:10px" },
        h("div", { class: "grid2" },
          h("button", { class: "big", disabled: S.busy, onclick: () => post({ playerId: p.pid, kind: "rebuy", amountCents: g.defaultBuyInCents }, `${p.name} rebought ${money(g.defaultBuyInCents, cur)}`) }, `+ Rebuy ${money(g.defaultBuyInCents, cur)}`),
          h("button", { class: "big", onclick: () => { S.ui.customFor = S.ui.customFor === p.pid ? undefined : p.pid; render(); } }, "Other amount")),
        S.ui.customFor === p.pid ? h("form", { class: "row", style: "margin-top:8px", onsubmit: (e: Event) => { e.preventDefault(); const c = parseMoney(draft("custom")); post({ playerId: p.pid, kind: "rebuy", amountCents: c }, `Added ${money(c, cur)}`); clearDrafts("custom"); S.ui.customFor = undefined; } },
          h("div", { class: "grow" }, input("custom", { inputmode: "decimal", placeholder: "Amount, e.g. 10", "aria-label": "Rebuy amount" })), h("button", { class: "primary", type: "submit" }, "Add")) : null,
        cashOutForm(d, p.pid, p.name, cashEntry)) : null);
  };

  const missing = bal.missingCashOuts.length;
  return [
    h("div", { class: "grid3" },
      h("div", { class: "stat" }, h("div", { class: "k" }, "In the pot"), h("div", { class: "v" }, money(bal.potCents, cur))),
      h("div", { class: "stat" }, h("div", { class: "k" }, "Cashed out"), h("div", { class: "v" }, money(bal.cashedOutCents, cur))),
      h("div", { class: "stat" }, h("div", { class: "k" }, "Still playing"), h("div", { class: "v" }, String(missing)))),
    h("p", { class: "small muted" }, "Tap a player to log a rebuy or cash them out. Everyone in the group sees changes within a few seconds."),
    d.totals.map(playerRow),
    addPlayer(d),
    !missing && bal.gapCents !== 0 ? gapCard(d) : null,
    bal.canFinalize ? endCard(d) : missing ? h("div", { class: "banner info" }, `When the game's over, cash everyone out. ${missing} still to go: ${bal.missingCashOuts.map(nameOf).join(", ")}.`) : null,
    historyCard(d, true),
    deleteButton(d),
  ];
}

function cashOutForm(d: GameData, pid: string, name: string, existing?: LedgerEntry): Node {
  const g = d.game;
  const cur = g.currency;
  const byChips = g.centsPerChip > 0 && draft(`cmode:${pid}`, "chips") === "chips";
  const k = `cash:${pid}`;
  const submit = (e: Event) => {
    e.preventDefault();
    act(async () => {
      const raw = draft(k).trim();
      if (!raw) throw new Error(byChips ? "Enter a chip count." : "Enter the cash-out amount (0 if they lost it all).");
      let cents: number;
      if (byChips) {
        if (!/^\d+$/.test(raw)) throw new Error("Chip count must be a whole number.");
        cents = chipsToCents(Number(raw), g.centsPerChip);
      } else cents = parseMoney(raw);
      // effectiveEntries() reports a corrected entry under its original id, which is what a correction must point at.
      await api("POST", `/api/games/${g.id}/entries`, { playerId: pid, kind: "cash_out", amountCents: cents, ...(existing ? { correctsEntryId: existing.id } : {}) });
      clearDrafts(k);
      S.ui.openPlayer = undefined;
    }, existing ? `Updated ${name}'s cash-out` : `${name} cashed out`, [`game:${g.id}`]);
  };
  return h("form", { class: "card inset", style: "margin-top:10px", onsubmit: submit },
    h("div", { class: "row between" }, h("b", null, existing ? `Edit cash-out (now ${money(existing.amountCents, cur)})` : "Cash out"),
      g.centsPerChip > 0 ? h("div", { class: "seg", role: "group", "aria-label": "Cash out by" },
        ["chips", "money"].map((m) => h("button", { type: "button", "aria-pressed": String(draft(`cmode:${pid}`, "chips") === m), onclick: () => { S.drafts[`cmode:${pid}`] = m; render(); } }, m === "chips" ? "Chips" : "Amount"))) : null),
    h("div", { class: "row", style: "margin-top:6px" },
      h("div", { class: "grow" }, input(k, { inputmode: byChips ? "numeric" : "decimal", placeholder: byChips ? "Chip count" : "Amount, e.g. 42.50", "aria-label": byChips ? "Chip count" : "Cash-out amount" })),
      h("button", { class: "primary", type: "submit", disabled: S.busy }, existing ? "Save" : "Cash out")),
    byChips ? h("p", { class: "small muted" }, `One chip = ${money(g.centsPerChip, cur)}.`) : null);
}

function addPlayer(d: GameData): Node {
  const g = d.game;
  const { data: grp } = useGroup(g.groupId);
  const inGame = new Set(d.players.map((p) => p.userId).filter(Boolean));
  const avail = grp?.members.filter((m) => !inGame.has(m.id)) ?? [];
  if (!S.ui.addPlayer) return h("button", { class: "block", onclick: () => { S.ui.addPlayer = true; render(); } }, "+ Add a late player");
  const add = (body: Record<string, unknown>) => act(async () => { await api("POST", `/api/games/${g.id}/players`, body); S.ui.addPlayer = false; clearDrafts("lateguest"); },
    `Added with a ${money(g.defaultBuyInCents, g.currency)} buy-in`, [`game:${g.id}`]);
  return h("div", { class: "card" }, h("h3", null, "Add a late player"),
    avail.map((m) => h("div", { class: "item" }, avatar(m.displayName, m.id, { small: true }), h("span", { class: "grow" }, m.displayName), h("button", { class: "small", onclick: () => add({ userId: m.id }) }, "Add"))),
    h("form", { class: "row", style: "margin-top:8px", onsubmit: (e: Event) => { e.preventDefault(); add({ guestName: draft("lateguest").trim() }); } },
      h("div", { class: "grow" }, input("lateguest", { placeholder: "Guest name", "aria-label": "Guest name", maxlength: "30" })), h("button", { type: "submit" }, "Add guest")),
    h("button", { class: "ghost small", onclick: () => { S.ui.addPlayer = false; render(); } }, "Cancel"));
}

function gapCard(d: GameData): Node {
  const g = d.game;
  const gap = d.balance.gapCents;
  const fix = (body: Record<string, unknown>) => act(() => api("POST", `/api/games/${g.id}/resolve-gap`, body), "Fixed. The table balances.", [`game:${g.id}`]);
  return h("div", { class: "card", style: "border-color:var(--warn)" },
    h("h3", null, "⚠ The numbers don't add up"),
    h("p", { class: "small" }, gap > 0
      ? `Cash-outs are ${money(gap, g.currency)} more than what went in. Someone probably miscounted chips.`
      : `${money(-gap, g.currency)} is missing: less was cashed out than went in.`),
    h("p", { class: "small muted" }, "Check the cash-outs first. If you can't find it, choose how to fix it. Stacks never hides a difference."),
    h("div", { class: "row" },
      h("button", { disabled: S.busy, onclick: () => fix({ type: "split_evenly" }) }, "Split it evenly"),
      h("select", { "aria-label": "Assign the difference to", onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value; if (v) fix({ type: "assign", playerId: v }); } },
        h("option", { value: "" }, "Assign to one player…"), d.players.map((p) => h("option", { value: p.pid }, p.name)))));
}

function endCard(d: GameData): Node {
  const g = d.game;
  const mode = (S.ui.settleMode as string) ?? "fewest";
  const hasGuests = d.players.some((p) => !p.userId);
  const banker = (S.ui.banker as string) ?? d.players[0]?.pid;
  const modes: [string, string, string][] = [
    ["fewest", "Fewest payments", "Stacks works out the smallest number of transfers."],
    ["banker", "One banker", "Everyone pays or gets paid by one person."],
    ["tab", "Group tab", hasGuests ? "Only works when every player has an account." : "Don't pay now. Add it to the group's running tab."],
  ];
  return h("div", { class: "card", style: "border-color:var(--accent)" },
    h("h3", null, "✓ Everyone's out and the table balances"),
    h("p", { class: "small muted" }, "How should people settle up?"),
    modes.map(([m, l, desc]) => h("label", { class: "check", style: "margin:8px 0" },
      h("input", { type: "radio", name: "settle", value: m, checked: mode === m, disabled: m === "tab" && hasGuests, onchange: () => { S.ui.settleMode = m; render(); } }),
      h("span", null, h("b", null, l), h("div", { class: "small muted" }, desc)))),
    mode === "banker" ? h("select", { "aria-label": "Banker", onchange: (e: Event) => { S.ui.banker = (e.target as HTMLSelectElement).value; } },
      d.players.map((p) => h("option", { value: p.pid, selected: p.pid === banker }, p.name))) : null,
    h("button", { class: "primary block big", style: "margin-top:12px", disabled: S.busy, onclick: () => act(async () => {
      await api("POST", `/api/games/${g.id}/end`, { settleMode: mode, ...(mode === "banker" ? { bankerPid: banker } : {}) });
      S.ui.openPlayer = undefined;
    }, "Game ended. Players have been asked to confirm.", [`game:${g.id}`, `group:${g.groupId}`, "payments", `tab:${g.groupId}`]) }, "End game and settle"));
}

function historyCard(d: GameData, canUndo: boolean): Node {
  const g = d.game;
  const nameOf = (pid: string) => d.players.find((p) => p.pid === pid)?.name ?? "Player";
  const corrected = new Set(d.entries.filter((e) => e.correctsEntryId).map((e) => e.correctsEntryId!));
  const rows = [...d.entries].reverse();
  const show = S.ui.showAllHistory ? rows : rows.slice(0, 8);
  return h("details", { class: "card" },
    h("summary", null, h("b", null, `Ledger (${d.entries.length} entries)`)),
    h("p", { class: "small muted" }, "Nothing is ever deleted. Fixes are added as new rows so the history always adds up."),
    show.map((e) => {
      const root = e.correctsEntryId ? d.entries.find((x) => x.id === e.correctsEntryId) : undefined;
      const undoable = canUndo && !e.correctsEntryId && !corrected.has(e.id) && e.kind !== "cash_out" && e.kind !== "adjustment" && e.amountCents > 0;
      return h("div", { class: "item" },
        h("div", { class: "grow" },
          h("div", null, h("b", null, nameOf(e.playerId)), " · ", KIND_LABEL[e.kind] ?? e.kind, e.note ? h("span", { class: "small muted" }, ` (${e.note})`) : null),
          h("div", { class: "small muted" }, fmtTime(e.createdAt), root ? ` · corrects ${money(root.amountCents, g.currency)} → ${money(e.amountCents, g.currency)}` : "")),
        h("span", { class: `num ${e.correctsEntryId ? "muted" : ""}` }, e.kind === "adjustment" ? signed(e.amountCents, g.currency) : money(e.amountCents, g.currency)),
        undoable ? h("button", { class: "ghost small", disabled: S.busy, "aria-label": `Undo ${KIND_LABEL[e.kind]} for ${nameOf(e.playerId)}`,
          onclick: () => act(() => api("POST", `/api/games/${g.id}/entries`, { playerId: e.playerId, kind: e.kind, amountCents: 0, correctsEntryId: e.id, note: "Undone" }), "Undone", [`game:${g.id}`]) }, "Undo") : null);
    }),
    rows.length > 8 && !S.ui.showAllHistory ? h("button", { class: "ghost small", onclick: () => { S.ui.showAllHistory = true; render(); } }, `Show all ${rows.length}`) : null);
}

function deleteButton(d: GameData): Node | null {
  const g = d.game;
  const confirmKey = `del:${g.id}`;
  return h("button", { class: "ghost danger block", style: "margin-top:12px", onclick: () => {
    if (S.ui.confirmDelete !== confirmKey) { S.ui.confirmDelete = confirmKey; return render(); }
    act(async () => { await api("DELETE", `/api/games/${g.id}`); refresh(`group:${g.groupId}`); go(`group/${g.groupId}`); }, "Game deleted");
  } }, S.ui.confirmDelete === confirmKey ? "Tap again to delete this game for everyone" : "Delete game (only while live)");
}

// ------------------------------------------------------------------ ended
function endedView(d: GameData): Kids {
  const g = d.game;
  const cur = g.currency;
  const mine = d.players.find((p) => p.userId === d.me);
  const iConfirmed = mine ? !!d.confirmations[mine.pid] : false;
  const sorted = [...d.totals].sort((a, b) => b.netCents - a.netCents);
  const registered = d.players.filter((p) => p.userId);
  const confirmedCount = registered.filter((p) => d.confirmations[p.pid]).length;
  const myNet = mine ? d.totals.find((t) => t.playerId === mine.pid)?.netCents : undefined;
  const issues = d.verification.issues.filter((i) => i.code !== "not_ended");
  return [
    mine && myNet !== undefined ? h("div", { class: "card center" },
      h("div", { class: "small muted" }, "Your result"),
      h("div", { class: `num ${signClass(myNet)}`, style: "font-size:34px;font-weight:850" }, signed(myNet, cur)),
      myNet < 0 ? h("p", { class: "small muted" }, "Losing nights happen to everyone. Stick to what you planned to spend.") : null) : null,
    mine && !iConfirmed ? h("div", { class: "card", style: "border-color:var(--accent)" },
      h("h3", null, "Do these numbers look right?"),
      h("p", { class: "small muted" }, "Confirming tells the group the results are correct. Games need 3+ confirmations from players with accounts to be verified."),
      h("button", { class: "primary block big", disabled: S.busy, onclick: () => act(() => api("POST", `/api/games/${g.id}/confirm`), "Thanks for confirming", [`game:${g.id}`, `group:${g.groupId}`]) }, "Yes, confirm my numbers")) : null,
    h("div", { class: "card" }, h("h3", null, "Results"),
      h("table", null,
        h("thead", null, h("tr", null, h("th", null, "Player"), h("th", { class: "r" }, "In"), h("th", { class: "r" }, "Out"), h("th", { class: "r" }, "Net"))),
        h("tbody", null, sorted.map((t) => {
          const p = d.players.find((x) => x.pid === t.playerId)!;
          return h("tr", null,
            h("td", null, p.name, p.userId ? (d.confirmations[p.pid] ? h("span", { class: "pos", title: "Confirmed", "aria-label": "confirmed" }, " ✓") : null) : h("span", { class: "chip", style: "margin-left:4px" }, "guest")),
            h("td", { class: "r num" }, money(t.boughtInCents, cur)), h("td", { class: "r num" }, money(t.cashedOutCents + t.adjustmentCents, cur)),
            h("td", { class: `r num ${signClass(t.netCents)}` }, signed(t.netCents, cur)));
        })))),
    h("div", { class: "card" },
      h("div", { class: "row between" }, h("h3", { style: "margin:0" }, "Verification"), d.verification.verified ? pill("good", "✓", "Verified") : pill("neutral", "○", `${confirmedCount} of ${registered.length} confirmed`)),
      d.verification.verified ? h("p", { class: "small muted" }, "This game counts toward scores and the leaderboard.") :
        h("ul", { class: "small" }, issues.map((i) => h("li", null, i.message)))),
    g.settleMode === "tab" ? h("div", { class: "banner info" }, "This game went on the group tab. ", h("a", { href: `#/group/${g.groupId}`, onclick: () => { S.ui.groupTab = "tab"; } }, "See the tab")) : null,
    d.payments.length ? [h("h2", null, "Settle up"),
      d.payments.map((p) => paymentCard(p, { memo: g.memo ?? "", methods: p.toUser ? d.methods[p.toUser] ?? [] : [], after: [`game:${g.id}`] }))] :
      g.settleMode !== "tab" ? h("div", { class: "banner good" }, "✓ Nobody owes anybody.") : null,
    historyCard(d, false),
  ];
}
