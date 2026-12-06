/**
 * Trainer: scenario drills and a practice table against bots with a coach.
 * Play chips only. All maths runs in the browser using @poker/core.
 */
import {
  applyAction, botAction, coachAdvice, DRILL_KINDS, gradeDecision, legalActions, makeDrill, nextHand, potSize, startHand,
  type BotStyle, type CoachAdvice, type DecisionGrade, type Drill, type TableAction, type TableState,
} from "@poker/core";
import { api, refresh, render, S } from "../lib/app";
import { card, cardBack, cards, h, pill, type Kids } from "../lib/dom";
import { useProgress } from "./learn";

const rng = () => Math.random();
type Kind = (typeof DRILL_KINDS)[number];
const KIND_LABEL: Record<Kind, string> = {
  best_hand: "Best hand", who_wins: "Who wins?", outs: "Count outs", pot_odds: "Call or fold?", preflop: "Raise or fold?", side_pot: "Side pots",
};
const KIND_HELP: Record<Kind, string> = {
  best_hand: "Name the hand you've made.", who_wins: "Compare hands at showdown.", outs: "Count cards that complete a draw.",
  pot_odds: "Decide with pot odds.", preflop: "Pick starting hands by position.", side_pot: "Work out who can win what.",
};

// ------------------------------------------------------------------ hub
export function trainHome(): Kids {
  const prog = useProgress().data;
  const practice = prog?.trainer.practice;
  return [
    h("h1", null, "Trainer"),
    h("p", { class: "muted" }, "Practise real situations. Every answer comes with the reasoning."),
    h("a", { class: "card link felt", href: "#/train/table", style: "display:block" },
      h("div", { class: "row between" }, h("h3", { style: "margin:0;color:#fff" }, "🃏 Practice table"), h("span", { class: "chip" }, "Play chips")),
      h("p", { class: "small muted" }, "Play Texas Hold'em against three bots. Ask the coach before you act, and get feedback on every decision."),
      practice ? h("p", { class: "small muted" }, `${practice.attempts} decisions graded · ${Math.round((practice.correct / Math.max(1, practice.attempts)) * 100)}% matched the coach`) : null),
    h("h2", null, "Scenario drills"),
    h("div", { class: "grid2" },
      DRILL_KINDS.map((k) => {
        const s = prog?.trainer[k];
        return h("a", { class: "card link", href: `#/train/drill/${k}` },
          h("h3", null, KIND_LABEL[k]), h("p", { class: "small muted" }, KIND_HELP[k]),
          s ? h("p", { class: "small" }, `${s.correct}/${s.attempts} right`) : h("p", { class: "small muted" }, "Not tried yet"));
      }),
      h("a", { class: "card link", href: "#/train/drill/mixed" }, h("h3", null, "🔀 Mixed"), h("p", { class: "small muted" }, "A bit of everything."))),
  ];
}

// ------------------------------------------------------------------ drills
interface DrillState { kind: Kind | "mixed"; drill: Drill; picked: number | null; streak: number; right: number; total: number }

export function drillPage(kind: string): Kids {
  const k = (DRILL_KINDS as readonly string[]).includes(kind) ? (kind as Kind) : "mixed";
  const newDrill = (): Drill => makeDrill(k === "mixed" ? DRILL_KINDS[Math.floor(Math.random() * DRILL_KINDS.length)]! : k, rng);
  let st = S.ui.drill as DrillState | undefined;
  if (!st || st.kind !== k) {
    st = { kind: k, drill: newDrill(), picked: null, streak: 0, right: 0, total: 0 };
    S.ui.drill = st;
  }
  const s: DrillState = st;
  const d = s.drill;
  const answer = (i: number) => {
    if (s.picked !== null) return;
    s.picked = i;
    s.total++;
    const ok = i === d.answer;
    if (ok) { s.right++; s.streak++; } else s.streak = 0;
    api("POST", "/api/learn/trainer", { kind: d.kind, correct: ok }).then(() => refresh("progress")).catch(() => {});
    render();
  };
  return [
    h("a", { class: "back", href: "#/train" }, "‹ Trainer"),
    h("div", { class: "row between" }, h("h1", null, d.title), h("span", { class: "small muted" }, `${s.right}/${s.total}${s.streak >= 3 ? ` · 🔥 ${s.streak} in a row` : ""}`)),
    h("p", null, d.prompt),
    d.hole || d.board ? h("div", { class: "felt row", style: "gap:16px" },
      d.hole ? h("div", null, h("div", { class: "small muted" }, "Your cards"), cards(d.hole, { big: true })) : null,
      d.board ? h("div", null, h("div", { class: "small muted" }, "Board"), cards(d.board, { big: true })) : null) : null,
    d.hands ? h("div", { class: "grid3", style: "margin-top:10px" }, d.hands.map((hand, i) => h("div", { class: "card inset", style: "margin:0" }, h("div", { class: "small muted" }, `Player ${i + 1}`), cards(hand)))) : null,
    d.facts ? h("div", { class: "grid2", style: "margin-top:10px" }, d.facts.map((f) => h("div", { class: "stat" }, h("div", { class: "k" }, f.label), h("div", { class: "v" }, f.value)))) : null,
    h("div", { style: "margin-top:10px" }, d.options.map((o, i) => h("button", {
      class: `quiz-opt${s.picked !== null ? (i === d.answer ? " right" : i === s.picked ? " wrong" : "") : ""}`,
      disabled: s.picked !== null, onclick: () => answer(i),
    }, s.picked !== null && i === d.answer ? "✓ " : s.picked === i ? "✗ " : "", o))),
    s.picked !== null ? h("div", { class: "card coach" },
      s.picked === d.answer ? pill("good", "✓", "Correct") : pill("bad", "✗", `Answer: ${d.options[d.answer]}`),
      d.explanation.map((e) => h("p", { class: "small" }, e)),
      h("button", { class: "primary block", onclick: () => { s.drill = newDrill(); s.picked = null; render(); window.scrollTo({ top: 0 }); } }, "Next scenario")) : null,
  ];
}

// ------------------------------------------------------------------ practice table
interface TableUi {
  state: TableState;
  styles: BotStyle[];
  advice: CoachAdvice | null;
  adviceFor: string;
  feedback: (DecisionGrade & { advice: CoachAdvice }) | null;
  autoCoach: boolean;
  raise: number;
  stats: { hands: number; good: number; ok: number; mistake: number };
  botTimer?: ReturnType<typeof setTimeout>;
}

const BOTS: { name: string; style: BotStyle }[] = [{ name: "Tight Tess", style: "tight" }, { name: "Loose Leo", style: "loose" }, { name: "Calling Cal", style: "calling" }];

function newTable(): TableUi {
  const players = [{ id: "you", name: "You", isBot: false, stack: 1000 }, ...BOTS.map((b, i) => ({ id: "bot" + i, name: b.name, isBot: true, stack: 1000 }))];
  return {
    state: startHand(players, { button: Math.floor(Math.random() * 4), smallBlind: 5, bigBlind: 10, rng }),
    styles: ["tight", ...BOTS.map((b) => b.style)], advice: null, adviceFor: "", feedback: null, autoCoach: true, raise: 0,
    stats: { hands: 0, good: 0, ok: 0, mistake: 0 },
  };
}

const decisionKey = (s: TableState) => `${s.handNumber}:${s.log.length}`;

function runBots(t: TableUi) {
  if (t.botTimer || t.state.handOver || t.state.toAct < 0) return;
  if (!t.state.seats[t.state.toAct]!.isBot) return;
  t.botTimer = setTimeout(() => {
    t.botTimer = undefined;
    if (S.ui.table !== t || t.state.handOver) return;
    t.state = applyAction(t.state, botAction(t.state, rng, t.styles[t.state.toAct]));
    if (t.state.handOver) t.stats.hands++;
    render();
  }, 650);
}

function heroAct(t: TableUi, action: TableAction) {
  let advice = t.adviceFor === decisionKey(t.state) ? t.advice : null;
  if (t.autoCoach && !advice) advice = coachAdvice(t.state, rng, 1200);
  try {
    t.state = applyAction(t.state, action);
  } catch (e) {
    S.toast = { msg: (e as Error).message, bad: true, id: Date.now() };
    return render();
  }
  if (advice) {
    const g = gradeDecision(advice, action);
    t.feedback = { ...g, advice };
    t.stats[g.verdict]++;
    api("POST", "/api/learn/trainer", { kind: "practice", correct: g.verdict === "good" }).then(() => refresh("progress")).catch(() => {});
  }
  t.advice = null;
  if (t.state.handOver) t.stats.hands++;
  render();
}

export function tablePage(): Kids {
  let t = S.ui.table as TableUi | undefined;
  if (!t) t = S.ui.table = newTable();
  const tbl = t;
  const s = tbl.state;
  const heroIdx = 0;
  const hero = s.seats[heroIdx]!;
  const heroTurn = !s.handOver && s.toAct === heroIdx;
  runBots(tbl);
  const legal = heroTurn ? legalActions(s) : null;
  if (legal && (tbl.raise < legal.minRaiseTo || tbl.raise > legal.maxRaiseTo)) tbl.raise = legal.minRaiseTo;
  const pot = s.handOver ? s.result!.pots.reduce((a, p) => a + p.amount, 0) : potSize(s);

  const seat = (i: number) => {
    const p = s.seats[i]!;
    const showCards = i === heroIdx || (s.handOver && s.result && !s.result.uncontested && !p.folded && !p.out);
    return h("div", { class: `seat${s.toAct === i ? " acting" : ""}${p.folded || p.out ? " folded" : ""}` },
      h("div", { class: "cards" }, p.out ? null : showCards ? p.hole.map((c) => card(c)) : [cardBack(), cardBack()]),
      h("div", { class: "grow" },
        h("div", { style: "font-weight:700" }, p.name, " ", s.button === i ? h("span", { class: "dealer", title: "Dealer button" }, "D") : null),
        h("div", { class: "small chipcount" }, p.out ? "Out of chips" : `${p.stack} chips`, p.allIn && !s.handOver ? " · all-in" : "", p.folded ? " · folded" : ""),
        s.handOver && s.result?.shown[i] ? h("div", { class: "small" }, s.result.shown[i]!) : null),
      p.bet > 0 && !s.handOver ? h("span", { class: "betchip" }, String(p.bet)) : null,
      s.handOver && s.result!.won[i]! > 0 ? h("span", { class: "betchip" }, `+${s.result!.won[i]}`) : null);
  };

  const askCoach = () => { tbl.advice = coachAdvice(s, rng, 2000); tbl.adviceFor = decisionKey(s); render(); };
  const advice = tbl.adviceFor === decisionKey(s) ? tbl.advice : null;
  const bustedHero = s.handOver && hero.stack === 0;
  const tableOver = s.handOver && s.seats.filter((x) => x.stack > 0).length < 2;

  const presets = legal?.canRaise ? [
    ["Min", legal.minRaiseTo],
    ["½ pot", s.currentBet + Math.round((pot + legal.toCall) / 2)],
    ["Pot", s.currentBet + pot + legal.toCall],
    ["All-in", legal.maxRaiseTo],
  ].map(([l, v]) => [l, Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, v as number))] as [string, number]) : [];

  return [
    h("a", { class: "back", href: "#/train" }, "‹ Trainer"),
    h("div", { class: "row between" }, h("h1", null, "Practice table"),
      h("span", { class: "small muted" }, `Hand ${s.handNumber} · blinds ${s.smallBlind}/${s.bigBlind}`)),
    h("div", { class: "felt stack" },
      h("div", { class: "stack" }, [1, 2, 3].map(seat)),
      h("div", { class: "center", style: "padding:10px 0" },
        h("div", { class: "row", style: "justify-content:center;min-height:66px" }, s.board.length ? s.board.map((c) => card(c, { big: true })) : h("span", { class: "muted small" }, s.street === "preflop" ? "Preflop: no shared cards yet" : "")),
        h("div", { style: "font-weight:800;margin-top:6px" }, `Pot ${pot}`)),
      seat(heroIdx)),
    heroTurn && legal ? h("div", { class: "card" },
      h("div", { class: "row between" }, h("b", null, "Your turn"), h("span", { class: "small muted" }, legal.toCall ? `${legal.toCall} to call` : "No bet to call")),
      h("div", { class: "grid3", style: "margin-top:8px" },
        h("button", { class: "big", onclick: () => heroAct(tbl, { type: "fold" }) }, "Fold"),
        legal.canCheck ? h("button", { class: "big", onclick: () => heroAct(tbl, { type: "check" }) }, "Check")
          : h("button", { class: "big", onclick: () => heroAct(tbl, { type: "call" }) }, `Call ${legal.toCall}`),
        h("button", { class: "big primary", disabled: !legal.canRaise, onclick: () => heroAct(tbl, { type: "raise", to: tbl.raise }) },
          `${s.currentBet === 0 ? "Bet" : "Raise to"} ${tbl.raise}`)),
      legal.canRaise ? h("div", { style: "margin-top:8px" },
        h("input", { type: "range", min: String(legal.minRaiseTo), max: String(legal.maxRaiseTo), step: String(s.bigBlind / 2), value: String(tbl.raise), "aria-label": "Raise amount",
          oninput: (e: Event) => { tbl.raise = Number((e.target as HTMLInputElement).value); render(); } }),
        h("div", { class: "row" }, presets.map(([l, v]) => h("button", { class: "small", "aria-pressed": String(tbl.raise === v), onclick: () => { tbl.raise = v; render(); } }, l)))) : null,
      h("div", { class: "row between", style: "margin-top:10px" },
        h("button", { onclick: askCoach }, "🧑‍🏫 Ask the coach"),
        h("label", { class: "check small" }, h("input", { type: "checkbox", checked: tbl.autoCoach, onchange: (e: Event) => { tbl.autoCoach = (e.target as HTMLInputElement).checked; } }), "Grade my decisions"))) : null,
    advice ? coachCard(advice) : null,
    tbl.feedback ? h("div", { class: `card coach verdict-${tbl.feedback.verdict}` },
      h("div", { class: "row between" }, h("b", null, "Coach feedback"),
        tbl.feedback.verdict === "good" ? pill("good", "✓", "Good") : tbl.feedback.verdict === "ok" ? pill("warn", "~", "OK") : pill("bad", "!", "Mistake")),
      h("p", { class: "small" }, tbl.feedback.message),
      h("details", null, h("summary", { class: "small" }, "Why?"), tbl.feedback.advice.reasons.map((r) => h("p", { class: "small muted" }, r)))) : null,
    s.handOver ? h("div", { class: "card" },
      h("b", null, s.result!.uncontested ? `${s.seats[s.result!.won.findIndex((w) => w > 0)]!.name} wins ${pot} (everyone else folded)` : "Showdown"),
      !s.result!.uncontested ? s.result!.pots.map((p, i) => h("p", { class: "small" },
        `${s.result!.pots.length > 1 ? (i === 0 ? "Main pot" : `Side pot ${i}`) : "Pot"} (${p.amount}): ${p.winners.map((w) => s.seats[w]!.name).join(" and ")}${p.winners.length > 1 ? " split it" : ""} with ${s.result!.shown[p.winners[0]!]?.toLowerCase()}`)) : null,
      tableOver || bustedHero
        ? [h("p", { class: "small muted" }, bustedHero ? "You're out of play chips. That's what practice is for." : "You've won all the chips!"),
          h("button", { class: "primary block", onclick: () => { S.ui.table = newTable(); render(); } }, "New practice table")]
        : h("button", { class: "primary block big", onclick: () => { tbl.state = nextHand(s, rng); tbl.feedback = null; tbl.advice = null; render(); } }, "Deal next hand")) : null,
    !heroTurn && !s.handOver ? h("p", { class: "small muted center" }, `${s.seats[s.toAct]!.name} is thinking…`) : null,
    h("details", { class: "card" }, h("summary", null, "Hand history"),
      h("div", { class: "log" }, s.log.map((l) => h("div", null, h("span", { class: "muted" }, `${l.street} · `), `${s.seats[l.seat]!.name} ${l.text}`)))),
    h("div", { class: "card small muted" },
      `This session: ${tbl.stats.hands} hands · ${tbl.stats.good} good · ${tbl.stats.ok} OK · ${tbl.stats.mistake} mistakes. `,
      "Bots: Tight Tess plays few hands, Loose Leo plays lots, Calling Cal rarely folds. Play chips only; nothing here is real money."),
  ];
}

function coachCard(a: CoachAdvice) {
  const label = { fold: "Fold", check: "Check", call: "Call", raise: a.raiseTo ? `${a.toCall === 0 ? "Bet" : "Raise to"} ${a.raiseTo}` : "Raise" }[a.recommendation];
  return h("div", { class: "card coach" },
    h("div", { class: "row between" }, h("b", null, "🧑‍🏫 Coach suggests: ", label), h("span", { class: "chip" }, a.handClass)),
    h("div", { class: "grid3", style: "margin:8px 0" },
      h("div", { class: "stat" }, h("div", { class: "k" }, "Your equity"), h("div", { class: "v" }, `${Math.round(a.equity * 100)}%`)),
      h("div", { class: "stat" }, h("div", { class: "k" }, "Pot odds"), h("div", { class: "v" }, a.toCall ? `${Math.round(a.potOdds * 100)}%` : "–")),
      h("div", { class: "stat" }, h("div", { class: "k" }, "Opponents"), h("div", { class: "v" }, String(a.opponents)))),
    a.madeHand ? h("p", { class: "small" }, "You have: ", h("b", null, a.madeHand)) : null,
    a.reasons.map((r) => h("p", { class: "small" }, r)),
    h("p", { class: "small muted" }, "Equity = how often your hand wins if everyone shows down, estimated by dealing out the rest of the hand thousands of times."));
}
