/** Groups: list, create, join, group detail (games, tab, leaderboard, members) and new game. */
import { parseMoney, PAYMENT_METHODS } from "@poker/core";
import { act, api, clearDrafts, copy, draft, go, input, money, refresh, reloadMe, render, S, signed, useData, watchGroup } from "../lib/app";
import { avatar, fmtDate, h, pill, signClass, type Kids } from "../lib/dom";

export interface Member { id: string; username: string; displayName: string; deleted: boolean; role: string; onBoard: boolean; methods: { kind: string; handle: string; autodeposit: boolean; preferred: boolean }[] }
export interface GroupData {
  group: { id: string; name: string; currency: string; inviteCode: string; version: number; myRole: string; onBoard: boolean };
  members: Member[];
  games: { id: string; name: string; status: string; verified: boolean; startedAt: string; endedAt: string | null; players: number; myNet: number | null; settleMode: string | null }[];
}
export const useGroup = (id: string) => useData<GroupData>(`group:${id}`, () => api<GroupData>("GET", `/api/groups/${id}`));

export function groupsPage(): Kids {
  const me = S.me!;
  const showCreate = S.ui.showCreate as boolean | undefined;
  return [
    h("h1", null, "Your groups"),
    h("p", { class: "muted" }, "A group is your regular table: the people you play with. Games, the tab and the leaderboard live inside it."),
    me.groups.length ? h("div", { class: "stack" }, me.groups.map((g) => h("a", { class: "card link", href: `#/group/${g.id}` },
      h("div", { class: "row between" }, h("h3", { style: "margin:0" }, g.name), h("span", { class: "chip" }, g.role === "owner" ? "Owner" : "Member")),
      h("p", { class: "small muted" }, g.currency)))) :
      h("div", { class: "card empty" }, h("div", { class: "big", "aria-hidden": "true" }, "♣"), h("h3", null, "No groups yet"), h("p", { class: "small muted" }, "Create one for your table, or join a friend's with their invite code.")),
    h("div", { class: "grid2" },
      h("button", { class: "primary big", onclick: () => { S.ui.showCreate = !showCreate; render(); } }, "+ New group"),
      h("button", { class: "big", onclick: () => { S.ui.showJoin = !S.ui.showJoin; render(); } }, "Join with a code")),
    showCreate ? h("form", { class: "card", onsubmit: (e: Event) => { e.preventDefault(); createGroup(); } },
      h("h3", null, "New group"),
      h("label", { class: "field", for: "ng-gname" }, "Group name"), input("gname", { id: "ng-gname", maxlength: "40", placeholder: "Friday Night Poker", required: true }),
      h("label", { class: "field", for: "ng-gcur" }, "Currency"),
      h("select", { id: "ng-gcur", onchange: (e: Event) => { S.drafts.gcur = (e.target as HTMLSelectElement).value; } },
        ["CAD", "USD"].map((c) => h("option", { value: c, selected: draft("gcur", "CAD") === c }, c === "CAD" ? "Canadian dollars (CAD)" : "US dollars (USD)"))),
      h("button", { class: "primary block", type: "submit", style: "margin-top:12px", disabled: S.busy }, "Create group")) : null,
    S.ui.showJoin ? h("form", { class: "card", onsubmit: (e: Event) => { e.preventDefault(); joinGroup(draft("jcode")); } },
      h("h3", null, "Join a group"),
      h("label", { class: "field", for: "jcode" }, "Invite code"), input("jcode", { id: "jcode", maxlength: "12", autocapitalize: "characters", placeholder: "ABCD2345", style: "text-transform:uppercase;letter-spacing:.1em" }),
      h("button", { class: "primary block", type: "submit", style: "margin-top:12px", disabled: S.busy }, "Join")) : null,
  ];
}

function createGroup() {
  act(async () => {
    const { id } = await api<{ id: string }>("POST", "/api/groups", { name: draft("gname"), currency: draft("gcur", "CAD") });
    clearDrafts("gname");
    S.ui.showCreate = false;
    await reloadMe();
    go(`group/${id}`);
  }, "Group created");
}

export function joinGroup(code: string) {
  act(async () => {
    const { id } = await api<{ id: string }>("POST", "/api/groups/join", { code });
    clearDrafts("jcode");
    S.ui.showJoin = false;
    await reloadMe();
    go(`group/${id}`);
  }, "You're in!");
}

export function joinPage(code: string): Kids {
  return [
    h("h1", null, "Join a group"),
    h("div", { class: "card" }, h("p", null, "You've been invited with code ", h("b", { style: "letter-spacing:.1em" }, code.toUpperCase()), "."),
      h("button", { class: "primary block big", disabled: S.busy, onclick: () => joinGroup(code) }, "Join group"),
      h("p", { class: "small muted" }, "Everyone in the group can see the games you play there.")),
  ];
}

// ------------------------------------------------------------------ group detail
type Tab = "games" | "tab" | "board" | "members";

export function groupPage(id: string, sub?: string): Kids {
  watchGroup(id, () => refresh(`group:${id}`, `tab:${id}`, `board:${id}`, "game:"));
  const { data, error } = useGroup(id);
  if (error) return [h("a", { class: "back", href: "#/groups" }, "‹ Groups"), h("div", { class: "banner bad" }, error)];
  if (!data) return [h("p", { class: "muted" }, "Loading…")];
  if (sub === "new") return newGamePage(data);
  const tab = (S.ui.groupTab as Tab) ?? "games";
  const g = data.group;
  const setTab = (t: Tab) => { S.ui.groupTab = t; render(); };
  return [
    h("a", { class: "back", href: "#/groups" }, "‹ Groups"),
    h("div", { class: "row between" }, h("h1", null, g.name), h("a", { class: "btn primary", href: `#/group/${id}/new` }, "+ New game")),
    h("div", { class: "seg full", role: "tablist", "aria-label": "Group sections", style: "margin:8px 0" },
      ([["games", "Games"], ["tab", "Tab"], ["board", "Board"], ["members", "People"]] as [Tab, string][]).map(([t, l]) =>
        h("button", { role: "tab", "aria-selected": String(tab === t), "aria-pressed": String(tab === t), onclick: () => setTab(t) }, l))),
    tab === "games" ? gamesTab(data) : tab === "tab" ? tabTab(data) : tab === "board" ? boardTab(data) : membersTab(data),
  ];
}

function gamesTab(data: GroupData): Kids {
  const cur = data.group.currency;
  const live = data.games.filter((x) => x.status === "live");
  const done = data.games.filter((x) => x.status !== "live");
  if (!data.games.length) return [h("div", { class: "card empty" }, h("div", { class: "big", "aria-hidden": "true" }, "🃏"), h("h3", null, "No games yet"),
    h("p", { class: "small muted" }, "Start one when your table sits down. Everyone in the group can follow along live."),
    h("a", { class: "btn primary", href: `#/group/${data.group.id}/new` }, "Start a game"))];
  const row = (x: GroupData["games"][number]) => h("a", { class: "card link", href: `#/game/${x.id}` },
    h("div", { class: "row between nowrap" },
      h("div", { class: "grow" }, h("h3", { style: "margin:0" }, x.name), h("div", { class: "small muted" }, `${fmtDate(x.startedAt)} · ${x.players} players${x.settleMode === "tab" ? " · on the tab" : ""}`)),
      h("div", { style: "text-align:right" },
        x.status === "live" ? pill("warn", "●", "Live") : x.verified ? pill("good", "✓", "Verified") : pill("neutral", "○", "Unverified"),
        x.myNet != null ? h("div", { class: `small num ${signClass(x.myNet)}`, style: "margin-top:4px" }, signed(x.myNet, cur)) : null)));
  return [live.length ? [h("h2", null, "Live now"), live.map(row)] : null, done.length ? [h("h2", null, "Finished"), done.map(row)] : null];
}

interface TabData { gameCount: number; balances: { playerId: string; name: string; netCents: number; pendingCents: number }[]; payments: { id: string; fromName: string; toName: string; amountCents: number; status: string }[]; plan: { fromPlayerId: string; toPlayerId: string; amountCents: number }[] }

function tabTab(data: GroupData): Kids {
  const id = data.group.id;
  const cur = data.group.currency;
  const { data: tab } = useData<TabData>(`tab:${id}`, () => api<TabData>("GET", `/api/groups/${id}/tab`));
  const explain = h("p", { class: "small muted" }, "When a game ends you can put it on the group tab instead of paying straight away. Balances carry over, and you settle everything in one go, for example once a month.");
  if (!tab) return [explain, h("p", { class: "muted" }, "Loading…")];
  if (!tab.gameCount) return [h("div", { class: "card" }, h("h3", null, "The group tab is empty"), explain)];
  const open = tab.payments.filter((p) => p.status !== "confirmed_received");
  const nameOf = (pid: string) => tab.balances.find((b) => b.playerId === pid)?.name ?? "Player";
  return [
    explain,
    h("div", { class: "card" }, h("h3", null, `Balances (${tab.gameCount} game${tab.gameCount > 1 ? "s" : ""})`),
      h("table", null, h("tbody", null, tab.balances.map((b) => h("tr", null, h("td", null, b.name, b.playerId === S.me!.user.id ? " (you)" : ""),
        h("td", { class: `r ${signClass(b.netCents)}` }, b.netCents === 0 ? "Square" : signed(b.netCents, cur), b.pendingCents ? h("div", { class: "small muted" }, `${signed(b.pendingCents, cur)} on the way`) : null)))))),
    open.length ? h("div", { class: "card" }, h("h3", null, "Tab payments in progress"),
      open.map((p) => h("div", { class: "item" }, h("span", { class: "grow" }, `${p.fromName} → ${p.toName}`), h("span", { class: "num" }, money(p.amountCents, cur)),
        p.status === "marked_sent" ? pill("warn", "→", "Sent") : pill("neutral", "○", "Unpaid"))),
      h("a", { href: "#/payments", class: "small" }, "Open Pay to send or confirm")) : null,
    tab.plan.length && !open.length ? h("div", { class: "card" }, h("h3", null, "Settle the tab"),
      h("p", { class: "small muted" }, "These payments square everyone with the fewest transfers:"),
      tab.plan.map((p) => h("div", { class: "item" }, h("span", { class: "grow" }, `${nameOf(p.fromPlayerId)} → ${nameOf(p.toPlayerId)}`), h("b", { class: "num" }, money(p.amountCents, cur)))),
      h("button", { class: "primary block", style: "margin-top:8px", disabled: S.busy, onclick: () => act(() => api("POST", `/api/groups/${id}/tab/settle`), "Payments created. Everyone's been notified.", [`tab:${id}`, "payments"]) }, "Create these payments")) : null,
    !tab.plan.length && !open.length ? h("div", { class: "banner good" }, "✓ Everyone is square.") : null,
  ];
}

interface Board { rows: { rank: number; userId: string; displayName: string; value: number; tier?: string }[]; me: { optedIn: boolean; sessions: number; hours: number; ready: boolean } | null }
const METRICS: [string, string][] = [["edge", "Edge Score"], ["hours", "Hours"], ["winRate", "Win rate"], ["bbPerHour", "bb/hour"], ["reliability", "Reliability"]];

function boardTab(data: GroupData): Kids {
  const id = data.group.id;
  const metric = (S.ui.metric as string) ?? "edge";
  const { data: b } = useData<Board>(`board:${id}:${metric}`, () => api<Board>("GET", `/api/groups/${id}/leaderboard?metric=${metric}`));
  const fmt = (v: number) => (metric === "winRate" ? `${v}%` : metric === "hours" ? `${v} h` : String(v));
  return [
    h("div", { class: "seg", role: "group", "aria-label": "Rank by" }, METRICS.map(([m, l]) => h("button", { "aria-pressed": String(metric === m), onclick: () => { S.ui.metric = m; render(); } }, l))),
    b?.me && !b.me.optedIn ? h("div", { class: "banner info row between" }, h("span", null, "You're not on the board. It's opt-in."),
      h("button", { class: "primary small", onclick: () => act(() => api("PATCH", `/api/groups/${id}/me`, { onBoard: true }), "You're on the board", [`board:${id}`, `group:${id}`]) }, "Join the board")) : null,
    b?.me && b.me.optedIn && !b.me.ready ? h("div", { class: "card" }, h("p", { class: "small" }, `To be ranked you need 5 verified games and 10 verified hours in the last 90 days. You have ${b.me.sessions} game${b.me.sessions === 1 ? "" : "s"} and ${Math.round(b.me.hours * 10) / 10} h.`),
      h("div", { class: "bar" }, h("i", { style: `width:${Math.min(100, Math.min(b.me.sessions / 5, b.me.hours / 10) * 100)}%` }))) : null,
    !b ? h("p", { class: "muted" }, "Loading…") : b.rows.length ? h("div", { class: "card" }, h("table", null,
      h("thead", null, h("tr", null, h("th", null, "#"), h("th", null, "Player"), h("th", null, "Tier"), h("th", { class: "r" }, METRICS.find((m) => m[0] === metric)![1]))),
      h("tbody", null, b.rows.map((r) => h("tr", null, h("td", null, String(r.rank)), h("td", null, r.displayName, r.userId === S.me!.user.id ? " (you)" : ""),
        h("td", null, r.tier ? h("span", { class: "chip" }, r.tier) : "–"), h("td", { class: "r" }, fmt(r.value))))))) :
      h("div", { class: "card empty" }, h("div", { class: "big", "aria-hidden": "true" }, "🏆"), h("h3", null, "Nobody ranked yet"), h("p", { class: "small muted" }, "Players appear once they opt in and have enough verified games.")),
    h("p", { class: "small muted" }, "Only verified games count. There are no dollar rankings: the board is about skill and reliability, not winnings."),
  ];
}

function membersTab(data: GroupData): Kids {
  const g = data.group;
  const link = `${location.origin}/#/join/${g.inviteCode}`;
  return [
    h("div", { class: "card" }, h("h3", null, "Invite people"),
      h("p", { class: "small muted" }, "Share the link or the code. People need a Stacks account to join."),
      h("div", { class: "row" }, h("code", { style: "font-size:20px;letter-spacing:.15em;font-weight:800" }, g.inviteCode),
        h("button", { class: "small", onclick: () => copy(g.inviteCode, "invite code") }, "Copy code"),
        h("button", { class: "small primary", onclick: () => copy(link, "invite link") }, "Copy link")),
      "share" in navigator ? h("button", { class: "block", style: "margin-top:8px", onclick: () => navigator.share({ title: `Join ${g.name} on Stacks`, url: link }).catch(() => {}) }, "Share…") : null),
    h("div", { class: "card" }, h("h3", null, `People (${data.members.length})`),
      data.members.map((m) => h("div", { class: "item" }, avatar(m.displayName, m.id),
        h("div", { class: "grow" }, h("div", { style: "font-weight:650" }, m.displayName, m.id === S.me!.user.id ? " (you)" : ""), h("div", { class: "small muted" }, `@${m.username}`)),
        m.role === "owner" ? h("span", { class: "chip" }, "Owner") : null,
        m.methods.length ? h("span", { class: "chip", title: m.methods.map((x) => PAYMENT_METHODS.find((p) => p.kind === x.kind)?.label).join(", ") }, "💸 ", String(m.methods.length)) : null))),
    h("div", { class: "card" }, h("label", { class: "check" }, h("input", { type: "checkbox", checked: g.onBoard,
      onchange: (e: Event) => act(() => api("PATCH", `/api/groups/${g.id}/me`, { onBoard: (e.target as HTMLInputElement).checked }), "Saved", [`group:${g.id}`, `board:${g.id}`]) }),
      h("span", null, "Show me on this group's leaderboard"))),
    h("button", { class: "ghost danger", onclick: () => {
      if (S.ui.confirmLeave !== g.id) { S.ui.confirmLeave = g.id; return render(); }
      act(async () => { await api("POST", `/api/groups/${g.id}/leave`); await reloadMe(); go("groups"); }, "You left the group");
    } }, S.ui.confirmLeave === g.id ? "Tap again to leave this group" : "Leave group"),
  ];
}

// ------------------------------------------------------------------ new game
function newGamePage(data: GroupData): Kids {
  const meId = S.me!.user.id;
  let ng = S.ui.newGame as { group: string; uids: string[]; guests: string[]; logBuyIns: boolean } | undefined;
  if (!ng || ng.group !== data.group.id) ng = S.ui.newGame = { group: data.group.id, uids: [meId], guests: [], logBuyIns: true };
  const n = ng;
  const toggle = (uid: string) => { n.uids = n.uids.includes(uid) ? n.uids.filter((x) => x !== uid) : [...n.uids, uid]; render(); };
  const addGuest = () => { const v = draft("guest").trim().slice(0, 30); if (v) { n.guests.push(v); S.drafts.guest = ""; render(); } };
  const defaultName = `Game night ${new Date().toLocaleDateString("en-CA", { month: "short", day: "numeric" })}`;
  const start = () => act(async () => {
    const cents = (k: string, d: string) => { const v = draft(k, d).trim(); return v ? parseMoney(v) : 0; };
    const buyIn = cents("buyin", "20");
    if (buyIn <= 0) throw new Error("The buy-in must be more than $0.");
    const players = [...n.uids.map((userId) => ({ userId })), ...n.guests.map((guestName) => ({ guestName }))];
    if (players.length < 2) throw new Error("Add at least 2 players.");
    const { id } = await api<{ id: string }>("POST", `/api/groups/${data.group.id}/games`, {
      name: draft("gamename", defaultName), defaultBuyInCents: buyIn, bigBlindCents: cents("bb", ""), centsPerChip: cents("chip", ""), players, logBuyIns: n.logBuyIns,
    });
    S.ui.newGame = undefined;
    clearDrafts("gamename", "buyin", "bb", "chip", "guest");
    refresh(`group:${data.group.id}`);
    go(`game/${id}`);
  });
  return [
    h("a", { class: "back", href: `#/group/${data.group.id}` }, `‹ ${data.group.name}`),
    h("h1", null, "New game"),
    h("div", { class: "card" },
      h("label", { class: "field", for: "gamename" }, "Name"), input("gamename", { id: "gamename", maxlength: "60" }, defaultName),
      h("div", { class: "grid2" },
        h("div", null, h("label", { class: "field", for: "buyin" }, `Buy-in (${data.group.currency})`), input("buyin", { id: "buyin", inputmode: "decimal" }, "20")),
        h("div", null, h("label", { class: "field", for: "bb" }, "Big blind (optional)"), input("bb", { id: "bb", inputmode: "decimal", placeholder: "0.50" }))),
      h("label", { class: "field", for: "chip" }, "Value of one chip (optional, lets people cash out by chip count)"), input("chip", { id: "chip", inputmode: "decimal", placeholder: "0.25" })),
    h("div", { class: "card" }, h("h3", null, "Who's playing?"),
      data.members.map((m) => h("label", { class: "item", style: "cursor:pointer" },
        h("input", { type: "checkbox", checked: n.uids.includes(m.id), onchange: () => toggle(m.id), "aria-label": m.displayName }),
        avatar(m.displayName, m.id, { small: true }), h("span", { class: "grow" }, m.displayName, m.id === meId ? " (you)" : ""))),
      n.guests.map((g, i) => h("div", { class: "item" }, avatar(g, g, { guest: true, small: true }), h("span", { class: "grow" }, g, " ", h("span", { class: "chip" }, "guest")),
        h("button", { class: "ghost small", "aria-label": `Remove ${g}`, onclick: () => { n.guests.splice(i, 1); render(); } }, "Remove"))),
      h("div", { class: "row", style: "margin-top:8px" },
        h("div", { class: "grow" }, input("guest", { placeholder: "Guest name (no account)", "aria-label": "Guest name", maxlength: "30", onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); addGuest(); } } })),
        h("button", { onclick: addGuest }, "Add guest")),
      h("label", { class: "check small", style: "margin-top:12px" }, h("input", { type: "checkbox", checked: n.logBuyIns, onchange: (e: Event) => { n.logBuyIns = (e.target as HTMLInputElement).checked; } }), "Log the buy-in for everyone now")),
    h("button", { class: "primary block big", disabled: S.busy, onclick: start }, "Start game"),
    h("p", { class: "small muted" }, "Guests can't confirm results. A game is verified once 3+ players with accounts confirm, and only verified games count for scores."),
  ];
}
