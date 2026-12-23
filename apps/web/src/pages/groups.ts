/** Groups: your regular tables, each with a profit/loss leaderboard over its settled games. */
import { act, api, clearDrafts, draft, go, input, money, refresh, render, S, signed, useData } from "../lib/app";
import { avatar, fmtDate, h, pill, signClass, type Kids } from "../lib/dom";
import { useFriends, type Person } from "./friends";
import type { RoomSummary } from "./games";

export interface GroupsData { groups: { id: string; name: string; currency: string; role: string; members: number; games: number }[] }
export interface GroupData {
  group: { id: string; name: string; currency: string; myRole: string };
  members: (Person & { role: string; isFriend: boolean })[];
  rooms: RoomSummary[];
  leaderboard: { userId: string; displayName: string; games: number; wins: number; netCents: number; bestCents: number | null; worstCents: number | null; avgCents: number | null; member: boolean }[];
  settledGames: number;
}

export function groupsPage(): Kids {
  const { data } = useData<GroupsData>("groups", () => api<GroupsData>("GET", "/api/groups"));
  const friends = useFriends().data?.friends ?? [];
  const show = !!S.ui.showCreate;
  const picked = (S.ui.groupPick ??= []) as string[];
  const create = () => act(async () => {
    const { id } = await api<{ id: string }>("POST", "/api/groups", { name: draft("gname"), currency: draft("gcur", "CAD"), memberIds: picked });
    clearDrafts("gname");
    S.ui.showCreate = false;
    S.ui.groupPick = [];
    refresh("groups");
    go(`group/${id}`);
  }, "Group created");
  return [
    h("h1", null, "Groups"),
    h("p", { class: "muted small" }, "Put the friends you play with into a group. Every game played in the group adds to its leaderboard."),
    !data ? h("p", { class: "muted" }, "Loading…") : data.groups.length ? data.groups.map((g) => h("a", { class: "card link", href: `#/group/${g.id}` },
      h("div", { class: "row between" }, h("h3", { style: "margin:0" }, g.name), h("span", { class: "small muted" }, `${g.members} people · ${g.games} game${g.games === 1 ? "" : "s"}`)))) :
      h("div", { class: "card empty" }, h("div", { class: "big", "aria-hidden": "true" }, "🏆"), h("h3", null, "No groups yet"), h("p", { class: "small muted" }, "Make one for your regular table.")),
    h("button", { class: "primary block big", onclick: () => { S.ui.showCreate = !show; render(); } }, "+ New group"),
    show ? h("form", { class: "card", onsubmit: (e: Event) => { e.preventDefault(); create(); } },
      h("label", { class: "field", for: "gname" }, "Group name"), input("gname", { id: "gname", maxlength: "40", placeholder: "Friday Night Poker" }),
      h("label", { class: "field", for: "gcur" }, "Currency"),
      h("select", { id: "gcur", onchange: (e: Event) => { S.drafts.gcur = (e.target as HTMLSelectElement).value; } },
        ["CAD", "USD"].map((c) => h("option", { value: c, selected: draft("gcur", "CAD") === c }, c === "CAD" ? "Canadian dollars" : "US dollars"))),
      h("label", { class: "field" }, "Add friends"),
      friends.length ? friends.map((f) => h("label", { class: "item", style: "cursor:pointer" },
        h("input", { type: "checkbox", checked: picked.includes(f.id), "aria-label": f.displayName, onchange: () => { S.ui.groupPick = picked.includes(f.id) ? picked.filter((x) => x !== f.id) : [...picked, f.id]; render(); } }),
        avatar(f.displayName, f.id, { small: true }), h("span", { class: "grow" }, f.displayName))) :
        h("p", { class: "small muted" }, "Add friends first, or create the group now and add them later. ", h("a", { href: "#/friends" }, "Go to Friends")),
      h("button", { class: "primary block", type: "submit", style: "margin-top:12px", disabled: S.busy }, "Create group")) : null,
  ];
}

const MEDALS = ["🥇", "🥈", "🥉"];

export function groupPage(id: string): Kids {
  const { data, error } = useData<GroupData>(`group:${id}`, () => api<GroupData>("GET", `/api/groups/${id}`));
  const friends = useFriends().data?.friends ?? [];
  if (error) return [h("a", { class: "back", href: "#/groups" }, "‹ Groups"), h("div", { class: "banner bad" }, error)];
  if (!data) return [h("p", { class: "muted" }, "Loading…")];
  const g = data.group;
  const meId = S.me!.user.id;
  const ranked = data.leaderboard.filter((x) => x.games > 0);
  const addable = friends.filter((f) => !data.members.some((m) => m.id === f.id));
  return [
    h("a", { class: "back", href: "#/groups" }, "‹ Groups"),
    h("h1", null, g.name),
    h("a", { class: "btn primary block big", href: `#/new/${g.id}` }, "+ New game in this group"),

    h("h2", null, "Leaderboard"),
    ranked.length ? h("div", { class: "card" },
      h("table", { class: "board" },
        h("thead", null, h("tr", null, h("th", null, "#"), h("th", null, "Player"), h("th", { class: "r" }, "Games"), h("th", { class: "r" }, "P/L"))),
        h("tbody", null, ranked.map((x, i) => h("tr", { class: x.userId === meId ? "me" : "" },
          h("td", null, MEDALS[i] ?? String(i + 1)),
          h("td", null, x.displayName, x.userId === meId ? " (you)" : "", h("div", { class: "small muted" }, `${x.wins} win${x.wins === 1 ? "" : "s"} · best ${signed(x.bestCents ?? 0, g.currency)}`)),
          h("td", { class: "r num" }, String(x.games)),
          h("td", { class: `r num ${signClass(x.netCents)}`, style: "font-weight:800" }, signed(x.netCents, g.currency)))))),
      h("p", { class: "small muted", style: "margin-bottom:0" }, `Profit/loss over ${data.settledGames} settled game${data.settledGames === 1 ? "" : "s"} in this group. Avg per game: ${ranked.map((x) => `${x.displayName} ${signed(x.avgCents ?? 0, g.currency)}`).join(", ")}.`)) :
      h("div", { class: "card empty" }, h("div", { class: "big", "aria-hidden": "true" }, "📊"), h("p", { class: "small muted" }, "The leaderboard fills in after the first game in this group is settled.")),

    h("h2", null, "Games"),
    data.rooms.length ? h("div", { class: "card" }, data.rooms.map((r) => h("a", { class: "item", href: `#/room/${r.id}`, style: "color:inherit;text-decoration:none" },
      h("div", { class: "grow" }, h("div", { style: "font-weight:650" }, r.name), h("div", { class: "small muted" }, `${fmtDate(r.createdAt)} · ${r.players} players · ${money(r.buyInCents, r.currency)} buy-in`)),
      r.status === "settled" ? (r.myNetCents !== null ? h("span", { class: `num ${signClass(r.myNetCents)}` }, signed(r.myNetCents, r.currency)) : pill("good", "✓", "Settled")) : pill("warn", "●", r.status === "open" ? "Playing" : "Counting")))) :
      h("p", { class: "small muted" }, "No games yet."),

    h("h2", null, `People (${data.members.length})`),
    h("div", { class: "card" },
      data.members.map((m) => h("div", { class: "item" }, avatar(m.displayName, m.id),
        h("div", { class: "grow" }, h("div", { style: "font-weight:650" }, m.displayName, m.id === meId ? " (you)" : ""), h("div", { class: "small muted" }, `@${m.username}`)),
        m.role === "owner" ? h("span", { class: "chip" }, "owner") : null,
        g.myRole === "owner" && m.id !== meId ? h("button", { class: "ghost small danger", "aria-label": `Remove ${m.displayName}`,
          onclick: () => act(() => api("DELETE", `/api/groups/${g.id}/members/${m.id}`), `Removed ${m.displayName}`, [`group:${g.id}`, "groups"]) }, "Remove") : null)),
      addable.length ? h("select", { "aria-label": "Add a friend to this group", style: "margin-top:10px",
        onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value; if (v) act(() => api("POST", `/api/groups/${g.id}/members`, { userId: v }), "Added to the group", [`group:${g.id}`, "groups"]); } },
        h("option", { value: "" }, "+ Add a friend…"), addable.map((f) => h("option", { value: f.id }, f.displayName))) :
        h("p", { class: "small muted", style: "margin-bottom:0" }, "To add someone, make them your friend first."),
    ),
    h("button", { class: "ghost danger block", onclick: () => {
      if (S.ui.confirmLeave !== g.id) { S.ui.confirmLeave = g.id; return render(); }
      act(async () => { await api("DELETE", `/api/groups/${g.id}/members/${meId}`); refresh("groups"); go("groups"); }, "You left the group");
    } }, S.ui.confirmLeave === g.id ? "Tap again to leave this group" : "Leave group"),
  ];
}
