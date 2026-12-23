/** Boot, auth gate, app shell and routes. */
import { api, ApiError, refresh, reloadMe, render, route, S, setRoot, watchRoom, type Me } from "./lib/app";
import { avatar, h, type Kids } from "./lib/dom";
import { launchPage } from "./pages/launch";
import { gamesPage, joinPage, newRoomPage, roomPage } from "./pages/games";
import { friendsPage } from "./pages/friends";
import { groupPage, groupsPage } from "./pages/groups";
import { learnHome, lessonPage } from "./pages/learn";
import { drillPage, tablePage, trainHome } from "./pages/train";
import { oddsPage } from "./pages/odds";
import { profilePage } from "./pages/profile";

const TABS: [string, string, string, string[]][] = [
  ["games", "Games", "♠", ["games", "new", "room", "join"]],
  ["friends", "Friends", "👥", ["friends"]],
  ["groups", "Groups", "🏆", ["groups", "group"]],
  ["learn", "Learn", "🎓", ["learn", "train"]],
  ["odds", "Odds", "🎲", ["odds"]],
];

function page(r: string[]): Kids {
  const [a, b] = r;
  switch (a) {
    case "games": return gamesPage();
    case "new": return newRoomPage(b);
    case "room": return b ? roomPage(b) : gamesPage();
    case "join": return b ? joinPage(b) : gamesPage();
    case "friends": return friendsPage();
    case "groups": return groupsPage();
    case "group": return b ? groupPage(b) : groupsPage();
    case "learn": return b ? lessonPage(b) : learnHome();
    case "train": return b === "table" ? tablePage() : b ? drillPage(b) : trainHome();
    case "odds": return oddsPage();
    case "profile": return profilePage();
    default: return [h("h1", null, "Page not found"), h("a", { href: "#/games" }, "Go to your games")];
  }
}

function shell(): Kids {
  if (!S.booted) return [h("p", { class: "boot" }, "Loading Stacks…")];
  if (!S.me) return launchPage();
  const me = S.me;
  const r = route();
  if (r[0] === "home" || !r[0]) r[0] = "games";
  if (r[0] !== "room") watchRoom(undefined, () => {});
  const badge = (n: number, what: string) => (n ? h("span", { class: "badge", "aria-label": `${n} ${what}` }, n > 9 ? "9+" : String(n)) : null);
  const gamesBadge = me.counts.toPay + me.counts.toConfirm + me.counts.chipsNeeded;
  return [
    h("a", { class: "skip", href: "#main", onclick: (e: Event) => { e.preventDefault(); document.getElementById("main")?.focus(); } }, "Skip to content"),
    h("header", { class: "top" },
      h("a", { class: "brand", href: "#/games" }, h("img", { class: "logo", src: "/icon.svg", alt: "" }), "Stacks"),
      h("span", { class: "spacer" }),
      h("a", { class: "iconbtn", href: "#/profile", "aria-label": "Your profile and settings", style: "padding:0;overflow:hidden" }, avatar(me.user.displayName, me.user.id))),
    h("main", { class: "page", id: "main", tabindex: "-1" }, page(r)),
    h("nav", { class: "tabs", "aria-label": "Main" }, TABS.map(([path, label, ico, match]) =>
      h("a", { href: `#/${path}`, "aria-current": match.includes(r[0]!) ? "page" : null },
        h("span", { class: "ico", "aria-hidden": "true" }, ico), h("span", null, label),
        path === "games" ? badge(gamesBadge, "things to do") : path === "friends" ? badge(me.counts.friendRequests, "friend requests") : null))),
  ];
}

let lastRoute = location.hash;
window.addEventListener("hashchange", () => {
  const prevTop = lastRoute.split("/")[1];
  lastRoute = location.hash;
  if (location.hash.split("/")[1] !== prevTop) {
    for (const k of ["confirmDelete", "confirmLeave", "confirmEnd", "confirmUnfriend", "addPlayer", "editChips", "lastAdd", "showJoin", "showCreate"]) delete S.ui[k];
  }
  window.scrollTo({ top: 0 });
  // Someone else may have changed things since we last looked: reload cached data (old data stays on screen meanwhile).
  if (S.me) { refresh(""); reloadMe().catch(() => {}); }
  render();
});

// Keep the badges fresh while the app is open.
setInterval(() => { if (S.me && !document.hidden) reloadMe().catch(() => {}); }, 20000);

async function boot() {
  setRoot(shell);
  try {
    S.me = await api<Me>("GET", "/api/me");
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401) console.warn(e);
    S.me = null;
  }
  S.booted = true;
  render();
}

if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("/sw.js").catch(() => {});
void boot();
