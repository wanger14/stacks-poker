/** Home: quick actions, money in flight, your scores and recent games. */
import { computeEdgeScore, computeForm, computeStats, type Session } from "@poker/core";
import { api, money, S, signed, useData } from "../lib/app";
import { fmtDate, fmtHours, h, ring, signClass, stat, type Kids } from "../lib/dom";
import { LESSONS } from "../learn/lessons";
import { useProgress } from "./learn";

type Sess = Session & { gameName: string; groupId: string };

export function homePage(): Kids {
  const me = S.me!;
  const { data } = useData<{ sessions: Sess[] }>("sessions", () => api<{ sessions: Sess[] }>("GET", "/api/me/sessions"));
  const prog = useProgress().data;
  const sessions = data?.sessions ?? [];
  const verified = sessions.filter((s) => s.verified);
  const cur = sessions[0]?.currency ?? me.groups[0]?.currency ?? "CAD";
  const hour = new Date().getHours();
  const hello = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const lessonsDone = prog ? Object.keys(prog.lessons).length : 0;
  const nextLesson = LESSONS.find((l) => prog && prog.lessons[l.id] === undefined);

  const edge = computeEdgeScore(verified, { now: new Date() });
  const form = computeForm(verified);
  const stats = sessions.length ? computeStats(sessions) : null;

  return [
    h("h1", null, `${hello}, ${me.user.displayName}`),
    me.openPayments ? h("a", { class: "banner warn row between", href: "#/payments", style: "text-decoration:none;color:inherit" },
      h("span", null, `💸 ${me.openPayments} payment${me.openPayments > 1 ? "s" : ""} to sort out`), h("b", null, "Open Pay ›")) : null,

    !me.groups.length ? h("div", { class: "card" },
      h("h2", { style: "margin-top:0" }, "Welcome to Stacks 👋"),
      h("ol", { class: "small" },
        h("li", null, "Create a group for your regular table, or join one with an invite code."),
        h("li", null, "Start a game and log buy-ins as people sit down."),
        h("li", null, "Cash everyone out at the end. Stacks tells you who pays whom."),
        h("li", null, "New to poker? Start with the lessons, then practise with the coach.")),
      h("div", { class: "grid2" }, h("a", { class: "btn primary", href: "#/groups" }, "Set up a group"), h("a", { class: "btn", href: "#/learn" }, "Learn to play"))) :
      h("div", { class: "grid2" },
        h("a", { class: "card link center", href: me.groups.length === 1 ? `#/group/${me.groups[0]!.id}/new` : "#/groups" }, h("div", { class: "big-ico", "aria-hidden": "true" }, "🃏"), h("b", null, "Start a game")),
        h("a", { class: "card link center", href: "#/train/table" }, h("div", { class: "big-ico", "aria-hidden": "true" }, "🤖"), h("b", null, "Practice hand"))),

    h("h2", null, "Your game"),
    h("div", { class: "grid2" },
      h("div", { class: "card center" },
        edge.status === "ready" ? ring(edge.score, "Edge") : h("div", null, h("div", { class: "big-ico", "aria-hidden": "true" }, "⏳"), h("b", null, "Edge Score"),
          h("p", { class: "small muted" }, `Calibrating: ${edge.sessions}/${edge.needSessions} verified games`))),
      h("div", { class: "card center" },
        form.status === "ready" ? h("div", null, h("div", { class: `formdot ${form.state}`, "aria-hidden": "true" }), h("b", null, `Form: ${form.label}`), h("p", { class: "small muted" }, form.reason)) :
          h("div", null, h("div", { class: "big-ico", "aria-hidden": "true" }, "📈"), h("b", null, "Form"), h("p", { class: "small muted" }, "Play a few verified games to see your form.")))),
    stats ? h("div", { class: "grid3" },
      stat("Games", String(stats.sessions)),
      stat("Hours", fmtHours(stats.hours)),
      stat("Win rate", `${Math.round(stats.winRate * 100)}%`)) : null,
    edge.status === "ready" ? h("p", { class: "small muted" }, "Your Edge Score is built from verified games only: results adjusted for how much you've played, consistency, discipline and how quickly you settle up.") : null,

    h("h2", null, "Learning"),
    h("a", { class: "card link", href: nextLesson ? `#/learn/${nextLesson.id}` : "#/train" },
      h("div", { class: "row between" }, h("b", null, nextLesson ? (lessonsDone ? `Next lesson: ${nextLesson.title}` : "Start poker school") : "All lessons done 🎓"), h("span", { class: "small muted" }, `${lessonsDone}/${LESSONS.length}`)),
      h("div", { class: "bar", style: "margin-top:8px" }, h("i", { style: `width:${(lessonsDone / LESSONS.length) * 100}%` }))),

    sessions.length ? [h("h2", null, "Recent games"), h("div", { class: "card" }, [...sessions].reverse().slice(0, 6).map((s) => {
      const net = s.cashedOutCents - s.boughtInCents;
      return h("a", { class: "item", href: `#/game/${s.gameId}`, style: "color:inherit;text-decoration:none" },
        h("div", { class: "grow" }, h("div", { style: "font-weight:650" }, s.gameName), h("div", { class: "small muted" }, `${fmtDate(s.startedAt)}${s.verified ? " · verified" : ""}`)),
        h("span", { class: `num ${signClass(net)}` }, signed(net, s.currency)));
    }))] : null,
    stats && stats.sessions >= 3 ? h("p", { class: "small muted" }, `Lifetime: ${signed(stats.netCents, cur)} over ${stats.sessions} games (avg buy-in ${money(stats.avgBuyInCents, cur)}).`) : null,

    h("div", { class: "card inset", style: "margin-top:16px" }, h("p", { class: "small", style: "margin:0" },
      "🧭 Poker should be fun. Decide what you'll spend before the game, and walk away when it's gone. ", h("a", { href: "#/profile" }, "Get help"))),
  ];
}
