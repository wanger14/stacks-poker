/** Boot, auth gate, app shell and routes. */
import { api, ApiError, refresh, reloadMe, render, route, S, setRoot, watchGroup, type Me } from "./lib/app";
import { avatar, h, type Kids } from "./lib/dom";
import { launchPage } from "./pages/launch";
import { homePage } from "./pages/home";
import { groupPage, groupsPage, joinPage } from "./pages/groups";
import { gamePage } from "./pages/game";
import { paymentsPage } from "./pages/payments";
import { learnHome, lessonPage } from "./pages/learn";
import { drillPage, tablePage, trainHome } from "./pages/train";
import { notificationsPage, profilePage } from "./pages/profile";

const TABS: [string, string, string, string[]][] = [
  ["home", "Home", "⌂", ["home"]],
  ["groups", "Games", "♣", ["groups", "group", "game", "join"]],
  ["payments", "Pay", "💸", ["payments"]],
  ["learn", "Learn", "🎓", ["learn"]],
  ["train", "Train", "🎯", ["train"]],
];

function page(r: string[]): Kids {
  const [a, b, c] = r;
  switch (a) {
    case "home": return homePage();
    case "groups": return groupsPage();
    case "group": return b ? groupPage(b, c) : groupsPage();
    case "join": return b ? joinPage(b) : groupsPage();
    case "game": return b ? gamePage(b) : groupsPage();
    case "payments": return paymentsPage();
    case "learn": return b ? lessonPage(b) : learnHome();
    case "train": return b === "table" ? tablePage() : b ? drillPage(b) : trainHome();
    case "profile": return profilePage();
    case "notifications": return notificationsPage();
    default: return [h("h1", null, "Page not found"), h("a", { href: "#/home" }, "Go home")];
  }
}

function shell(): Kids {
  if (!S.booted) return [h("p", { class: "boot" }, "Loading Stacks…")];
  if (!S.me) return launchPage();
  const me = S.me;
  const r = route();
  if (!r[0] || r[0] === "") r[0] = "home";
  if (!["group", "game"].includes(r[0])) watchGroup(undefined, () => {});
  const badge = (n: number) => (n ? h("span", { class: "badge", "aria-label": `${n} new` }, n > 9 ? "9+" : String(n)) : null);
  return [
    h("a", { class: "skip", href: "#main", onclick: (e: Event) => { e.preventDefault(); document.getElementById("main")?.focus(); } }, "Skip to content"),
    h("header", { class: "top" },
      h("a", { class: "brand", href: "#/home" }, h("img", { class: "logo", src: "/icon.svg", alt: "" }), "Stacks"),
      h("span", { class: "spacer" }),
      h("a", { class: "iconbtn", href: "#/notifications", "aria-label": `Notifications${me.unread ? `, ${me.unread} unread` : ""}` }, h("span", { "aria-hidden": "true" }, "🔔"), badge(me.unread)),
      h("a", { class: "iconbtn", href: "#/profile", "aria-label": "Your profile", style: "padding:0;overflow:hidden" }, avatar(me.user.displayName, me.user.id))),
    h("main", { class: "page", id: "main", tabindex: "-1" }, page(r)),
    h("nav", { class: "tabs", "aria-label": "Main" }, TABS.map(([path, label, ico, match]) =>
      h("a", { href: `#/${path}`, "aria-current": match.includes(r[0]!) ? "page" : null },
        h("span", { class: "ico", "aria-hidden": "true" }, ico), h("span", null, label), path === "payments" ? badge(me.openPayments) : null))),
  ];
}

let lastRoute = location.hash;
window.addEventListener("hashchange", () => {
  const prevTop = lastRoute.split("/")[1];
  lastRoute = location.hash;
  // Reset per-screen UI state when moving between screens, keep it within one.
  if (location.hash.split("/")[1] !== prevTop) {
    for (const k of ["confirmDelete", "confirmLeave", "openPlayer", "customFor", "addPlayer", "showAllHistory", "settleMode"]) delete S.ui[k];
  }
  window.scrollTo({ top: 0 });
  // Someone else may have changed things since we last looked: reload cached data (old data stays on screen meanwhile).
  if (S.me) { refresh(""); reloadMe().catch(() => {}); }
  render();
});

// Refresh the badge counts every so often while the app is open.
setInterval(() => { if (S.me && !document.hidden) reloadMe().catch(() => {}); }, 30000);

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
