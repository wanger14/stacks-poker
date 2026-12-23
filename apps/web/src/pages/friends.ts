/** Friends: add by username, accept requests, see your list. */
import { act, api, copy, draft, clearDrafts, input, reloadMe, render, S, useData } from "../lib/app";
import { avatar, h, type Kids } from "../lib/dom";

export interface Person { id: string; username: string; displayName: string }
export interface FriendsData { friends: Person[]; incoming: Person[]; outgoing: Person[] }

export const useFriends = () => useData<FriendsData>("friends", () => api<FriendsData>("GET", "/api/friends"));

export function friendsPage(): Kids {
  const me = S.me!.user;
  const { data } = useFriends();
  const after = ["friends", "groups"];
  const add = () => act(async () => {
    const res = await api<{ status: string; friend: Person }>("POST", "/api/friends/request", { username: draft("addfriend").trim() });
    clearDrafts("addfriend");
    S.ui.lastAdd = res.status === "friends" ? `You and ${res.friend.displayName} are now friends.` : `Request sent to ${res.friend.displayName}. They'll see it on their Friends tab.`;
  }, undefined, after);
  const accept = (p: Person) => act(async () => { await api("POST", `/api/friends/${p.id}/accept`); await reloadMe(); }, `You and ${p.displayName} are friends`, after);
  const drop = (p: Person, msg: string) => act(async () => { await api("DELETE", `/api/friends/${p.id}`); await reloadMe(); }, msg, after);
  const row = (p: Person, ...right: (Node | null)[]) => h("div", { class: "item" }, avatar(p.displayName, p.id),
    h("div", { class: "grow" }, h("div", { style: "font-weight:650" }, p.displayName), h("div", { class: "small muted" }, `@${p.username}`)), ...right);

  return [
    h("h1", null, "Friends"),
    h("div", { class: "card row between" },
      h("div", null, h("div", { class: "small muted" }, "Your username"), h("div", { style: "font-size:20px;font-weight:800" }, `@${me.username}`)),
      h("button", { class: "small", onclick: () => copy(me.username, "username") }, "Copy")),
    h("form", { class: "card", onsubmit: (e: Event) => { e.preventDefault(); add(); } },
      h("label", { class: "field", for: "addfriend" }, "Add a friend by username"),
      h("div", { class: "row nowrap" },
        h("div", { class: "grow" }, input("addfriend", { id: "addfriend", placeholder: "their_username", autocapitalize: "none", spellcheck: "false", maxlength: "40" })),
        h("button", { class: "primary", type: "submit", disabled: S.busy }, "Add")),
      S.ui.lastAdd ? h("p", { class: "small", style: "margin-bottom:0" }, String(S.ui.lastAdd)) : null),
    data?.incoming.length ? h("div", { class: "card", style: "border-color:var(--accent)" }, h("h3", null, `Friend requests (${data.incoming.length})`),
      data.incoming.map((p) => row(p,
        h("button", { class: "primary small", disabled: S.busy, onclick: () => accept(p) }, "Accept"),
        h("button", { class: "ghost small", disabled: S.busy, onclick: () => drop(p, "Request declined") }, "Decline")))) : null,
    h("div", { class: "card" }, h("h3", null, `Your friends${data ? ` (${data.friends.length})` : ""}`),
      !data ? h("p", { class: "muted" }, "Loading…") : data.friends.length ? data.friends.map((p) => row(p,
        h("button", { class: "ghost small danger", "aria-label": `Remove ${p.displayName}`, onclick: () => {
          if (S.ui.confirmUnfriend !== p.id) { S.ui.confirmUnfriend = p.id; return render(); }
          drop(p, `Removed ${p.displayName}`);
        } }, S.ui.confirmUnfriend === p.id ? "Tap to confirm" : "Remove"))) :
        h("p", { class: "small muted" }, "No friends yet. Ask your poker crew for their usernames, or send them yours.")),
    data?.outgoing.length ? h("div", { class: "card" }, h("h3", null, "Waiting for them to accept"),
      data.outgoing.map((p) => row(p, h("button", { class: "ghost small", disabled: S.busy, onclick: () => drop(p, "Request cancelled") }, "Cancel")))) : null,
  ];
}
