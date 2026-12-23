/** Games: your rooms and money to settle, creating a room with its settings, and the room itself (play → count chips → settle). */
import { parseMoney } from "@poker/core";
import { act, api, clearDrafts, copy, draft, go, input, money, refresh, render, S, signed, useData, watchRoom } from "../lib/app";
import { avatar, fmtDate, fmtTime, h, pill, signClass, timeAgo, type Kids } from "../lib/dom";
import type { FriendsData } from "./friends";
import type { GroupData, GroupsData } from "./groups";

// ------------------------------------------------------------------ types
export interface RoomSummary {
  id: string; code: string; name: string; hostId: string; groupId: string | null; currency: string; buyInCents: number; chipsPerBuyIn: number;
  maxRebuys: number | null; smallBlindCents: number; bigBlindCents: number; settleMode: "smart" | "host"; status: "open" | "counting" | "settled";
  createdAt: string; endedAt: string | null; settledAt: string | null; version: number; chipNote: string | null;
  players: number; myNetCents: number | null; imIn: boolean;
}
export interface Transfer {
  id: string; roomId: string; roomName: string; from: string; to: string; fromUser: string | null; toUser: string | null; fromName: string; toName: string;
  amountCents: number; currency: string; status: "unpaid" | "sent" | "received"; sentAt: string | null; receivedAt: string | null;
  etransfer: { handle: string; autodeposit: boolean } | null; memo: string;
}
interface RoomsData { live: RoomSummary[]; past: RoomSummary[]; transfers: Transfer[] }
interface Player { pid: string; userId: string | null; name: string; username: string | null; isGuest: boolean; buyIns: number; inCents: number; chips: number | null; countedAt: string | null; outCents: number | null; netCents: number | null }
interface RoomData {
  room: Omit<RoomSummary, "players" | "myNetCents" | "imIn"> & { memo: string };
  players: Player[];
  totals: { buyIns: number; potCents: number; chipsInPlay: number; chipsCounted: number; allCounted: boolean; difference: number };
  transfers: Transfer[];
  explanation: string[];
  me: { userId: string; pid: string | null; isHost: boolean };
}

const useRooms = () => useData<RoomsData>("rooms", () => api<RoomsData>("GET", "/api/rooms"));
const plainAmount = (c: number) => `${Math.floor(c / 100)}.${String(c % 100).padStart(2, "0")}`;
const n = (x: number) => x.toLocaleString("en-CA");
const chipValue = (r: { buyInCents: number; chipsPerBuyIn: number; currency: string }, chips: number) => money(Math.round((chips * r.buyInCents) / r.chipsPerBuyIn), r.currency);

function statusPill(s: RoomSummary["status"]) {
  if (s === "open") return pill("warn", "●", "Playing");
  if (s === "counting") return pill("neutral", "#", "Counting chips");
  return pill("good", "✓", "Settled");
}

export function settingsLine(r: Pick<RoomSummary, "buyInCents" | "chipsPerBuyIn" | "currency" | "maxRebuys" | "smallBlindCents" | "bigBlindCents" | "settleMode">): string {
  const parts = [`Buy-in ${money(r.buyInCents, r.currency)} = ${n(r.chipsPerBuyIn)} chips`];
  parts.push(r.maxRebuys === null ? "Unlimited rebuys" : r.maxRebuys === 0 ? "No rebuys" : `Up to ${r.maxRebuys} rebuy${r.maxRebuys > 1 ? "s" : ""}`);
  if (r.bigBlindCents) parts.push(`Blinds ${money(r.smallBlindCents, r.currency)}/${money(r.bigBlindCents, r.currency)}`);
  parts.push(r.settleMode === "smart" ? "Smart settle" : "Pay the host");
  return parts.join(" · ");
}

// ------------------------------------------------------------------ transfers
export function transferCard(t: Transfer, opts: { isHost?: boolean; showRoom?: boolean; after?: string[] } = {}): Node {
  const meId = S.me!.user.id;
  const iPay = t.fromUser === meId;
  const iGet = t.toUser === meId;
  const canPay = iPay || (!t.fromUser && !!opts.isHost);
  const canGet = iGet || (!t.toUser && !!opts.isHost);
  const run = (action: string, ok: string) => act(() => api("POST", `/api/transfers/${t.id}`, { action }), ok, ["rooms", `room:${t.roomId}`, ...(opts.after ?? [])]);
  const title = iPay ? `You pay ${t.toName}` : iGet ? `${t.fromName} pays you` : `${t.fromName} pays ${t.toName}`;
  const status = t.status === "received" ? pill("good", "✓", "Paid") : t.status === "sent" ? pill("warn", "→", "Sent") : pill("neutral", "○", "To pay");

  let how: Node | null = null;
  if (iPay && t.status === "unpaid") {
    how = t.etransfer
      ? h("div", { class: "card inset" },
        h("div", { class: "small muted", style: "margin-bottom:4px" }, "Send an Interac e-Transfer from your bank app:"),
        [["Email or phone", t.etransfer.handle], ["Amount", plainAmount(t.amountCents)], ["Message", t.memo]].map(([k, v]) => h("div", { class: "copyrow" },
          h("div", { class: "grow" }, h("div", { class: "small muted" }, k), h("div", { class: "num", style: "word-break:break-all" }, v)),
          h("button", { class: "small", "aria-label": `Copy ${k}`, onclick: () => copy(v!, k!.toLowerCase()) }, "Copy"))),
        h("p", { class: "small muted", style: "margin-bottom:0" }, t.etransfer.autodeposit ? "Autodeposit is on, so there's no security question." : "If your bank asks for a security question, share the answer with them separately."))
      : h("p", { class: "small muted" }, t.toUser ? `${t.toName} hasn't added an e-Transfer email yet. Ask them for it, or pay cash.` : `${t.toName} is a guest. Pay them however you agreed.`);
  }
  const buttons: Node[] = [];
  if (t.status === "unpaid" && canPay) buttons.push(h("button", { class: "primary", disabled: S.busy, onclick: () => run("sent", "Marked as sent") }, iPay ? "I sent it" : `${t.fromName} paid`));
  if (t.status !== "received" && canGet) buttons.push(h("button", { class: t.status === "sent" ? "primary" : "", disabled: S.busy, onclick: () => run("received", "Confirmed. All square.") }, iGet ? "Got it" : `${t.toName} got it`));
  if ((t.status === "sent" && canPay) || (t.status === "received" && canGet)) buttons.push(h("button", { class: "ghost small", disabled: S.busy, onclick: () => run("undo", "Undone") }, "Undo"));
  return h("div", { class: "card" },
    h("div", { class: "row between nowrap" },
      h("div", { class: "grow" }, h("div", { style: "font-weight:700" }, title), opts.showRoom ? h("a", { class: "small muted", href: `#/room/${t.roomId}` }, t.roomName) : null),
      h("div", { style: "text-align:right" }, h("div", { class: "num", style: "font-size:20px;font-weight:800" }, money(t.amountCents, t.currency)), status)),
    t.status === "sent" && t.sentAt ? h("p", { class: "small muted" }, `Marked sent ${timeAgo(t.sentAt)}.${iGet ? " Tap \"Got it\" once it's in your account." : ""}`) : null,
    how,
    buttons.length ? h("div", { class: "row", style: "margin-top:8px" }, buttons) : null);
}

// ------------------------------------------------------------------ home
export function gamesPage(): Kids {
  const me = S.me!;
  const { data, error } = useRooms();
  if (error) return [h("div", { class: "banner bad" }, error)];
  const showJoin = !!S.ui.showJoin;
  const roomRow = (r: RoomSummary) => h("a", { class: "card link", href: `#/room/${r.id}` },
    h("div", { class: "row between nowrap" },
      h("div", { class: "grow" }, h("h3", { style: "margin:0" }, r.name), h("div", { class: "small muted" }, `${fmtDate(r.createdAt)} · ${r.players} players · ${money(r.buyInCents, r.currency)} buy-in`)),
      h("div", { style: "text-align:right" }, statusPill(r.status),
        r.myNetCents !== null ? h("div", { class: `num ${signClass(r.myNetCents)}`, style: "margin-top:4px;font-weight:700" }, signed(r.myNetCents, r.currency)) : null)));
  const transfers = data?.transfers ?? [];
  const isNew = data && !data.live.length && !data.past.length;
  return [
    h("h1", null, "Games"),
    me.counts.chipsNeeded ? h("div", { class: "banner warn" }, "🧮 A game has ended. Enter your chip count so everyone can settle up.") : null,
    h("div", { class: "grid2" },
      h("a", { class: "btn primary big", href: "#/new" }, "+ New game room"),
      h("button", { class: "big", onclick: () => { S.ui.showJoin = !showJoin; render(); } }, "Join with a code")),
    showJoin ? h("form", { class: "card row", onsubmit: (e: Event) => { e.preventDefault(); joinRoom(draft("roomcode")); } },
      h("div", { class: "grow" }, input("roomcode", { placeholder: "Room code, e.g. K7M2QX", "aria-label": "Room code", maxlength: "8", autocapitalize: "characters", style: "text-transform:uppercase;letter-spacing:.12em" })),
      h("button", { class: "primary", type: "submit", disabled: S.busy }, "Join")) : null,
    !me.etransfer ? h("div", { class: "banner info row between" }, h("span", null, "Add your e-Transfer email so friends can pay you."), h("a", { class: "btn small primary", href: "#/profile" }, "Add it")) : null,
    !data ? h("p", { class: "muted" }, "Loading…") : null,
    transfers.length ? [h("h2", null, "Settle up"), transfers.map((t) => transferCard(t, { showRoom: true }))] : null,
    data?.live.length ? [h("h2", null, "Live"), data.live.map(roomRow)] : null,
    isNew ? h("div", { class: "card" },
      h("h2", { style: "margin-top:0" }, "How it works"),
      h("ol", { class: "steps" },
        h("li", null, h("b", null, "Add your friends"), " by username on the Friends tab."),
        h("li", null, h("b", null, "Make a group"), " for your regular table (optional). It keeps a profit/loss leaderboard."),
        h("li", null, h("b", null, "Start a game room."), " Set the buy-in and chips, invite people. Log rebuys as you play."),
        h("li", null, h("b", null, "Count your chips"), " at the end. Stacks works out the fewest e-Transfers to settle everyone.")),
      h("a", { class: "btn block", href: "#/friends" }, "Add friends first")) : null,
    data?.past.length ? [h("h2", null, "Past games"), data.past.slice(0, 15).map(roomRow)] : null,
  ];
}

export function joinRoom(code: string) {
  act(async () => {
    const { id } = await api<{ id: string }>("POST", "/api/rooms/join", { code });
    clearDrafts("roomcode");
    S.ui.showJoin = false;
    refresh("rooms");
    go(`room/${id}`);
  }, "You're in the game");
}

export function joinPage(code: string): Kids {
  return [
    h("h1", null, "Join a game"),
    h("div", { class: "card" }, h("p", null, "You've been invited to a game room with code ", h("b", { style: "letter-spacing:.12em" }, code.toUpperCase()), "."),
      h("button", { class: "primary block big", disabled: S.busy, onclick: () => joinRoom(code) }, "Join the game")),
  ];
}

// ------------------------------------------------------------------ new room
interface NewRoomUi { groupId: string; players: string[]; guests: string[]; rebuys: "none" | "limit" | "unlimited"; settleMode: "smart" | "host"; currency: string }

export function newRoomPage(presetGroup?: string): Kids {
  const meId = S.me!.user.id;
  const friends = useData<FriendsData>("friends", () => api<FriendsData>("GET", "/api/friends")).data;
  const groups = useData<GroupsData>("groups", () => api<GroupsData>("GET", "/api/groups")).data;
  let ui = S.ui.newRoom as NewRoomUi | undefined;
  if (!ui || (presetGroup && ui.groupId !== presetGroup)) {
    ui = { groupId: presetGroup ?? "", players: [], guests: [], rebuys: "unlimited", settleMode: "smart", currency: "CAD" };
    S.ui.newRoom = ui;
  }
  const u: NewRoomUi = ui;
  const group = u.groupId ? useData<GroupData>(`group:${u.groupId}`, () => api<GroupData>("GET", `/api/groups/${u.groupId}`)).data : undefined;
  const pool = u.groupId ? (group?.members ?? []).filter((m) => m.id !== meId) : friends?.friends ?? [];
  const currency = group?.group.currency ?? u.currency;
  const defaultName = `Poker night ${new Date().toLocaleDateString("en-CA", { month: "short", day: "numeric" })}`;
  const toggle = (id: string) => { u.players = u.players.includes(id) ? u.players.filter((x) => x !== id) : [...u.players, id]; render(); };
  const addGuest = () => { const v = draft("nrguest").trim().slice(0, 30); if (v) { u.guests.push(v); S.drafts.nrguest = ""; render(); } };

  let preview = "";
  try {
    const b = parseMoney(draft("nrbuyin", "20"));
    const c = Number(draft("nrchips", "1000"));
    if (b > 0 && Number.isInteger(c) && c > 0) {
      const per = b / c; // cents per chip, for display only
      preview = Number.isInteger(per) ? `1 chip = ${money(per, currency)}` : `1 chip ≈ ${(per / 100).toFixed(4)} ${currency}`;
    }
  } catch { /* still typing */ }

  const create = () => act(async () => {
    const buyIn = parseMoney(draft("nrbuyin", "20"));
    if (buyIn <= 0) throw new Error("The buy-in must be more than $0.");
    const chipsRaw = draft("nrchips", "1000").trim();
    if (!/^\d+$/.test(chipsRaw) || Number(chipsRaw) < 1) throw new Error("Chips per buy-in must be a whole number.");
    const limitRaw = draft("nrlimit", "1").trim();
    if (u.rebuys === "limit" && !/^\d+$/.test(limitRaw)) throw new Error("Enter how many rebuys each player can make.");
    const blind = (k: string) => { const v = draft(k).trim(); return v ? parseMoney(v) : 0; };
    const players = u.players.filter((id) => pool.some((p) => p.id === id));
    const { id } = await api<{ id: string }>("POST", "/api/rooms", {
      name: draft("nrname", defaultName), groupId: u.groupId || undefined, currency, buyInCents: buyIn, chipsPerBuyIn: Number(chipsRaw),
      maxRebuys: u.rebuys === "unlimited" ? null : u.rebuys === "none" ? 0 : Number(limitRaw),
      smallBlindCents: blind("nrsb"), bigBlindCents: blind("nrbb"), settleMode: u.settleMode, playerIds: players, guests: u.guests,
    });
    S.ui.newRoom = undefined;
    clearDrafts("nrname", "nrbuyin", "nrchips", "nrlimit", "nrsb", "nrbb", "nrguest");
    refresh("rooms");
    go(`room/${id}`);
  }, "Game room created");

  const seg = <T extends string>(label: string, value: T, options: [T, string][], set: (v: T) => void) =>
    h("div", { class: "seg full", role: "group", "aria-label": label }, options.map(([v, l]) => h("button", { type: "button", "aria-pressed": String(value === v), onclick: () => { set(v); render(); } }, l)));

  return [
    h("a", { class: "back", href: presetGroup ? `#/group/${presetGroup}` : "#/games" }, "‹ Back"),
    h("h1", null, "New game room"),
    h("p", { class: "muted small" }, "Set the rules before anyone sits down. These can't change once the game starts."),

    h("div", { class: "card" }, h("h3", null, "1. The game"),
      h("label", { class: "field", for: "nrname" }, "Name"), input("nrname", { id: "nrname", maxlength: "60" }, defaultName),
      h("label", { class: "field", for: "nrgroup" }, "Who's it for?"),
      h("select", { id: "nrgroup", onchange: (e: Event) => { u.groupId = (e.target as HTMLSelectElement).value; u.players = []; render(); } },
        h("option", { value: "", selected: !u.groupId }, "Just friends (no group)"),
        (groups?.groups ?? []).map((g) => h("option", { value: g.id, selected: u.groupId === g.id }, `Group: ${g.name}`))),
      h("p", { class: "small muted" }, u.groupId ? "Results count toward this group's leaderboard." : "Pick a group to add this game to its leaderboard."),
      !u.groupId ? [h("label", { class: "field" }, "Currency"), seg("Currency", u.currency, [["CAD", "CAD $"], ["USD", "USD $"]], (v) => (u.currency = v))] : null),

    h("div", { class: "card" }, h("h3", null, "2. Buy-in and chips"),
      h("div", { class: "grid2" },
        h("div", null, h("label", { class: "field", for: "nrbuyin" }, `Buy-in (${currency})`), input("nrbuyin", { id: "nrbuyin", inputmode: "decimal", oninput: (e: Event) => { S.drafts.nrbuyin = (e.target as HTMLInputElement).value; render(); } }, "20")),
        h("div", null, h("label", { class: "field", for: "nrchips" }, "Chips per buy-in"), input("nrchips", { id: "nrchips", inputmode: "numeric", oninput: (e: Event) => { S.drafts.nrchips = (e.target as HTMLInputElement).value; render(); } }, "1000"))),
      preview ? h("p", { class: "small muted" }, preview) : null,
      h("label", { class: "field" }, "Rebuys"),
      seg("Rebuys", u.rebuys, [["none", "None"], ["limit", "Limited"], ["unlimited", "Unlimited"]], (v) => (u.rebuys = v)),
      u.rebuys === "limit" ? h("div", { class: "row", style: "margin-top:8px" }, h("span", { class: "small" }, "Up to"), h("div", { style: "width:80px" }, input("nrlimit", { inputmode: "numeric", "aria-label": "Rebuy limit" }, "1")), h("span", { class: "small" }, "rebuys per player")) : null,
      h("details", { style: "margin-top:12px" }, h("summary", { class: "small" }, "Blinds (optional)"),
        h("div", { class: "grid2", style: "margin-top:6px" },
          h("div", null, h("label", { class: "field", for: "nrsb" }, "Small blind"), input("nrsb", { id: "nrsb", inputmode: "decimal", placeholder: "0.10" })),
          h("div", null, h("label", { class: "field", for: "nrbb" }, "Big blind"), input("nrbb", { id: "nrbb", inputmode: "decimal", placeholder: "0.25" }))))),

    h("div", { class: "card" }, h("h3", null, "3. Settling up"),
      seg("Settle up", u.settleMode, [["smart", "Fewest transfers"], ["host", "Everyone pays the host"]], (v) => (u.settleMode = v)),
      h("p", { class: "small muted" }, u.settleMode === "smart"
        ? "Stacks searches every way to pair people up and picks the plan with the fewest e-Transfers."
        : "Losers send to the host, the host sends to winners. Handy if the host held the cash.")),

    h("div", { class: "card" }, h("h3", null, "4. Players"),
      h("div", { class: "item" }, avatar(S.me!.user.displayName, meId, { small: true }), h("span", { class: "grow" }, S.me!.user.displayName, " (you, host)")),
      pool.map((p) => h("label", { class: "item", style: "cursor:pointer" },
        h("input", { type: "checkbox", checked: u.players.includes(p.id), onchange: () => toggle(p.id), "aria-label": p.displayName }),
        avatar(p.displayName, p.id, { small: true }), h("span", { class: "grow" }, p.displayName, h("span", { class: "small muted" }, ` @${p.username}`)))),
      !pool.length ? h("p", { class: "small muted" }, u.groupId ? "Nobody else is in this group yet." : h("span", null, "No friends yet. ", h("a", { href: "#/friends" }, "Add friends"), " or share the room code once it's made.")) : null,
      u.guests.map((g, i) => h("div", { class: "item" }, avatar(g, g, { guest: true, small: true }), h("span", { class: "grow" }, g, " ", h("span", { class: "chip" }, "guest")),
        h("button", { class: "ghost small", "aria-label": `Remove ${g}`, onclick: () => { u.guests.splice(i, 1); render(); } }, "Remove"))),
      h("div", { class: "row", style: "margin-top:8px" },
        h("div", { class: "grow" }, input("nrguest", { placeholder: "Guest without the app", "aria-label": "Guest name", maxlength: "30", onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); addGuest(); } } })),
        h("button", { onclick: addGuest }, "Add guest")),
      h("p", { class: "small muted" }, "Anyone else can join with the room code. You'll enter guests' chip counts for them.")),

    h("button", { class: "primary block big", disabled: S.busy, onclick: create }, "Create game room"),
  ];
}

// ------------------------------------------------------------------ room
export function roomPage(id: string): Kids {
  watchRoom(id, () => refresh(`room:${id}`, "rooms"));
  const { data, error } = useData<RoomData>(`room:${id}`, () => api<RoomData>("GET", `/api/rooms/${id}`));
  if (error) return [h("a", { class: "back", href: "#/games" }, "‹ Games"), h("div", { class: "banner bad" }, error)];
  if (!data) return [h("p", { class: "muted" }, "Loading…")];
  const r = data.room;
  const link = `${location.origin}/#/join/${r.code}`;
  return [
    h("a", { class: "back", href: r.groupId ? `#/group/${r.groupId}` : "#/games" }, "‹ Back"),
    h("div", { class: "row between" }, h("h1", { style: "margin-bottom:0" }, r.name), statusPill(r.status)),
    h("p", { class: "small muted" }, `${fmtDate(r.createdAt)} · ${settingsLine(r)}`),
    r.status === "open" ? h("div", { class: "card row between" },
      h("div", null, h("div", { class: "small muted" }, "Room code"), h("code", { class: "roomcode" }, r.code)),
      h("div", { class: "row" },
        h("button", { class: "small", onclick: () => copy(r.code, "room code") }, "Copy code"),
        h("button", { class: "small primary", onclick: () => ("share" in navigator ? navigator.share({ title: `Join ${r.name} on Stacks`, url: link }).catch(() => {}) : copy(link, "invite link")) }, "Invite"))) : null,
    r.status === "open" ? playingView(data) : r.status === "counting" ? countingView(data) : settledView(data),
  ];
}

function playerLine(p: Player, d: RoomData, right: Node | Node[] | null): Node {
  return h("div", { class: "item" },
    avatar(p.name, p.pid, { guest: p.isGuest }),
    h("div", { class: "grow" },
      h("div", { style: "font-weight:650" }, p.name, p.pid === d.me.pid ? " (you)" : "", p.userId === d.room.hostId ? h("span", { class: "chip", style: "margin-left:6px" }, "host") : null, p.isGuest ? h("span", { class: "chip", style: "margin-left:6px" }, "guest") : null),
      h("div", { class: "small muted" }, `${p.buyIns} buy-in${p.buyIns === 1 ? "" : "s"} · ${money(p.inCents, d.room.currency)} · ${n(p.buyIns * d.room.chipsPerBuyIn)} chips`)),
    right);
}

function playingView(d: RoomData): Kids {
  const r = d.room;
  const buy = (pid: string, delta: 1 | -1, name: string) => act(() => api("POST", `/api/rooms/${r.id}/buyin`, { playerId: pid, delta }),
    delta === 1 ? `${name} rebought ${money(r.buyInCents, r.currency)}` : "Rebuy undone", [`room:${r.id}`]);
  const canRebuy = (p: Player) => r.maxRebuys === null || p.buyIns - 1 < r.maxRebuys;
  return [
    h("div", { class: "grid2" },
      h("div", { class: "stat" }, h("div", { class: "k" }, "In the pot"), h("div", { class: "v" }, money(d.totals.potCents, r.currency))),
      h("div", { class: "stat" }, h("div", { class: "k" }, "Chips in play"), h("div", { class: "v" }, n(d.totals.chipsInPlay)))),
    h("div", { class: "card" }, h("h3", null, `Players (${d.players.length})`),
      d.players.map((p) => {
        const mine = p.pid === d.me.pid || d.me.isHost;
        return playerLine(p, d, mine ? h("div", { class: "row nowrap" },
          p.buyIns > 1 ? h("button", { class: "ghost small", disabled: S.busy, "aria-label": `Undo a rebuy for ${p.name}`, onclick: () => buy(p.pid, -1, p.name) }, "Undo") : null,
          r.maxRebuys !== 0 ? h("button", { class: "small", disabled: S.busy || !canRebuy(p), "aria-label": `Rebuy for ${p.name}`, onclick: () => buy(p.pid, 1, p.name) }, canRebuy(p) ? "+ Rebuy" : "Max") : null) : null);
      })),
    d.me.isHost ? addPlayerCard(d) : null,
    d.me.isHost ? h("button", { class: "primary block big", disabled: S.busy, onclick: () => {
      if (S.ui.confirmEnd !== r.id) { S.ui.confirmEnd = r.id; return render(); }
      act(() => api("POST", `/api/rooms/${r.id}/end`), "Game over. Everyone can enter their chips now.", [`room:${r.id}`, "rooms"]);
    } }, S.ui.confirmEnd === r.id ? "Tap again: end the game and count chips" : "End game & count chips")
      : h("p", { class: "small muted center" }, "Log your rebuys here as you play. When the host ends the game, you'll enter your chip count."),
    d.me.isHost ? h("button", { class: "ghost danger block", style: "margin-top:8px", onclick: () => {
      if (S.ui.confirmDelete !== r.id) { S.ui.confirmDelete = r.id; return render(); }
      act(async () => { await api("DELETE", `/api/rooms/${r.id}`); refresh("rooms"); go("games"); }, "Game deleted");
    } }, S.ui.confirmDelete === r.id ? "Tap again to delete this game" : "Delete game") : null,
  ];
}

function addPlayerCard(d: RoomData): Node {
  const r = d.room;
  const friends = useData<FriendsData>("friends", () => api<FriendsData>("GET", "/api/friends")).data;
  const group = r.groupId ? useData<GroupData>(`group:${r.groupId}`, () => api<GroupData>("GET", `/api/groups/${r.groupId}`)).data : undefined;
  const pool = (r.groupId ? group?.members ?? [] : friends?.friends ?? []).filter((m) => !d.players.some((p) => p.userId === m.id));
  if (!S.ui.addPlayer) return h("button", { class: "block", onclick: () => { S.ui.addPlayer = true; render(); } }, "+ Add a player");
  const add = (body: Record<string, unknown>) => act(async () => { await api("POST", `/api/rooms/${r.id}/players`, body); S.ui.addPlayer = false; clearDrafts("rpguest"); },
    `Added with a ${money(r.buyInCents, r.currency)} buy-in`, [`room:${r.id}`]);
  return h("div", { class: "card" }, h("h3", null, "Add a player"),
    pool.map((m) => h("div", { class: "item" }, avatar(m.displayName, m.id, { small: true }), h("span", { class: "grow" }, m.displayName), h("button", { class: "small", onclick: () => add({ userId: m.id }) }, "Add"))),
    h("form", { class: "row", style: "margin-top:8px", onsubmit: (e: Event) => { e.preventDefault(); add({ guestName: draft("rpguest").trim() }); } },
      h("div", { class: "grow" }, input("rpguest", { placeholder: "Guest name", "aria-label": "Guest name", maxlength: "30" })), h("button", { type: "submit" }, "Add guest")),
    h("button", { class: "ghost small", onclick: () => { S.ui.addPlayer = false; render(); } }, "Cancel"));
}

function chipForm(d: RoomData, p: Player, big: boolean): Node {
  const r = d.room;
  const k = `chips:${p.pid}`;
  const raw = draft(k, p.chips === null ? "" : String(p.chips));
  const valid = /^\d+$/.test(raw.trim());
  const submit = (e: Event) => {
    e.preventDefault();
    act(async () => {
      if (!valid) throw new Error("Enter a whole number of chips (0 if you have none).");
      const res = await api<{ settled: boolean }>("POST", `/api/rooms/${r.id}/chips`, { playerId: p.pid, chips: Number(raw.trim()) });
      clearDrafts(k);
      S.ui.editChips = undefined;
      if (res.settled) S.ui.justSettled = r.id;
    }, "Chip count saved", [`room:${r.id}`, "rooms"]);
  };
  return h("form", { class: big ? "card" : "", style: big ? "border-color:var(--accent)" : "margin-top:6px", onsubmit: submit },
    big ? h("h3", null, p.chips === null ? "How many chips do you have?" : "Your chip count") : null,
    h("div", { class: "row nowrap" },
      h("div", { class: "grow" }, input(k, { inputmode: "numeric", placeholder: "Chip count", "aria-label": `Chip count for ${p.name}`, style: big ? "font-size:22px;font-weight:700" : "",
        oninput: (e: Event) => { S.drafts[k] = (e.target as HTMLInputElement).value; render(); } }, p.chips === null ? "" : String(p.chips))),
      h("button", { class: "primary", type: "submit", disabled: S.busy }, p.chips === null ? "Submit" : "Update")),
    valid ? h("p", { class: "small muted", style: "margin-bottom:0" }, `Worth about ${chipValue(r, Number(raw))} at ${n(r.chipsPerBuyIn)} chips per ${money(r.buyInCents, r.currency)}.`) : null);
}

function countingView(d: RoomData): Kids {
  const r = d.room;
  const t = d.totals;
  const mine = d.players.find((p) => p.pid === d.me.pid);
  const counted = d.players.filter((p) => p.chips !== null).length;
  const pct = Math.min(100, (t.chipsCounted / Math.max(1, t.chipsInPlay)) * 100);
  return [
    mine ? chipForm(d, mine, true) : null,
    h("div", { class: "card" },
      h("div", { class: "row between" }, h("b", null, `${counted} of ${d.players.length} counted`), h("span", { class: "small muted num" }, `${n(t.chipsCounted)} / ${n(t.chipsInPlay)} chips`)),
      h("div", { class: "bar", style: "margin-top:8px", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(t.chipsInPlay), "aria-valuenow": String(t.chipsCounted) }, h("i", { style: `width:${pct}%` })),
      d.players.map((p) => h("div", null,
        playerLine(p, d, h("div", { style: "text-align:right" },
          p.chips !== null ? h("div", { class: "num", style: "font-weight:700" }, `${n(p.chips)} ✓`) : h("span", { class: "small muted" }, "waiting…"),
          d.me.isHost && p.pid !== d.me.pid ? h("button", { class: "ghost small", onclick: () => { S.ui.editChips = S.ui.editChips === p.pid ? undefined : p.pid; render(); } }, p.chips === null ? "Enter" : "Edit") : null)),
        S.ui.editChips === p.pid ? chipForm(d, p, false) : null))),
    t.allCounted && t.difference !== 0 ? h("div", { class: "card", style: "border-color:var(--warn)" },
      h("h3", null, "⚠ The chips don't add up"),
      h("p", { class: "small" }, `Everyone's counts total ${n(t.chipsCounted)} chips, but ${n(t.chipsInPlay)} were bought: ${t.difference > 0 ? `${n(t.difference)} too many` : `${n(-t.difference)} missing`}.`),
      h("p", { class: "small muted" }, "Recount and update above. If you can't find it, the host can settle anyway: the pot is then shared in proportion to everyone's stack, so the difference is spread fairly."),
      d.me.isHost ? h("button", { class: "block", disabled: S.busy, onclick: () => act(() => api("POST", `/api/rooms/${r.id}/settle`, { acceptDifference: true }), "Settled", [`room:${r.id}`, "rooms"]) }, "Settle anyway") : null) : null,
    !t.allCounted ? h("p", { class: "small muted center" }, "As soon as the last count is in and the chips add up, Stacks works out who pays whom.") : null,
    d.me.isHost ? h("button", { class: "ghost block", disabled: S.busy, onclick: () => act(() => api("POST", `/api/rooms/${r.id}/reopen`), "Back to playing", [`room:${r.id}`]) }, "Oops, keep playing") : null,
  ];
}

function settledView(d: RoomData): Kids {
  const r = d.room;
  const mine = d.players.find((p) => p.pid === d.me.pid);
  const sorted = [...d.players].sort((a, b) => b.netCents! - a.netCents!);
  return [
    mine ? h("div", { class: "card center" },
      h("div", { class: "small muted" }, "Your result"),
      h("div", { class: `num ${signClass(mine.netCents!)}`, style: "font-size:36px;font-weight:850" }, signed(mine.netCents!, r.currency)),
      mine.netCents! < 0 ? h("p", { class: "small muted" }, "Losing nights happen to everyone. Stick to what you planned to spend.") : null) : null,
    r.chipNote ? h("div", { class: "banner warn" }, r.chipNote) : null,
    h("h2", null, "Who pays whom"),
    d.explanation.length ? h("div", { class: "card inset" }, h("div", { class: "row nowrap", style: "align-items:flex-start" }, h("span", { "aria-hidden": "true", style: "font-size:22px" }, "🧠"),
      h("div", null, d.explanation.map((x) => h("p", { class: "small", style: "margin:2px 0" }, x))))) : null,
    d.transfers.length ? d.transfers.map((t) => transferCard(t, { isHost: d.me.isHost })) : h("div", { class: "banner good" }, "✓ Everyone broke even. Nobody owes anybody."),
    h("h2", null, "Results"),
    h("div", { class: "card" }, h("table", null,
      h("thead", null, h("tr", null, h("th", null, "Player"), h("th", { class: "r" }, "In"), h("th", { class: "r" }, "Chips"), h("th", { class: "r" }, "Out"), h("th", { class: "r" }, "P/L"))),
      h("tbody", null, sorted.map((p) => h("tr", null,
        h("td", null, p.name, p.pid === d.me.pid ? " (you)" : ""),
        h("td", { class: "r num" }, money(p.inCents, r.currency)), h("td", { class: "r num" }, n(p.chips!)),
        h("td", { class: "r num" }, money(p.outCents!, r.currency)), h("td", { class: `r num ${signClass(p.netCents!)}` }, signed(p.netCents!, r.currency))))))),
    h("p", { class: "small muted" }, `${r.endedAt ? `Ended ${fmtTime(r.endedAt)}` : "Settled"} · Payouts share the ${money(d.totals.potCents, r.currency)} pot by chip count, exact to the cent. Stacks never moves money: you pay each other in your bank app.`),
  ];
}
