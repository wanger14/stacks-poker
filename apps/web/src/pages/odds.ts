/** Odds calculator: pick your two cards (and the flop), see your exact chance of winning. */
import { calculateOdds, fullDeck, seededRng, type OddsInput, type OddsResult } from "@poker/core";
import { render, S } from "../lib/app";
import { card, h, type Kids } from "../lib/dom";

const SLOT_LABELS = ["Card 1", "Card 2", "Flop 1", "Flop 2", "Flop 3", "Turn", "River"];
const SUIT_ROWS: [string, string, string][] = [["s", "♠", "spades"], ["h", "♥", "hearts"], ["d", "♦", "diamonds"], ["c", "♣", "clubs"]];
const RANKS = "AKQJT98765432";

interface OddsUi { slots: (string | null)[]; active: number; opponents: number; result?: OddsResult; error?: string; busy: boolean; key: string; reqId: number }
const ui = (): OddsUi => (S.ui.odds ??= { slots: Array(7).fill(null), active: 0, opponents: 1, busy: false, key: "", reqId: 0 }) as OddsUi;

let worker: Worker | null | undefined;
function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL("../odds.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent) => {
      const u = ui();
      const { id, result, error } = e.data as { id: number; result?: OddsResult; error?: string };
      if (id !== u.reqId) return; // an older request
      u.busy = false; u.result = result; u.error = error;
      render();
    };
  } catch {
    worker = null;
  }
  return worker;
}

function inputOf(u: OddsUi): Omit<OddsInput, "rng"> | string {
  const hole = u.slots.slice(0, 2).filter(Boolean) as string[];
  const flop = u.slots.slice(2, 5).filter(Boolean) as string[];
  const turn = u.slots[5], river = u.slots[6];
  if (hole.length < 2) return "Pick your two cards to see your odds.";
  if (flop.length > 0 && flop.length < 3) return "Add all three flop cards (or clear them for odds before the flop).";
  if ((turn || river) && flop.length < 3) return "Add the flop first.";
  if (river && !turn) return "Add the turn before the river.";
  return { hole, board: [...flop, ...(turn ? [turn] : []), ...(river ? [river] : [])], opponents: u.opponents };
}

function compute() {
  const u = ui();
  const inp = inputOf(u);
  const key = JSON.stringify(inp);
  if (key === u.key) return;
  u.key = key;
  u.result = undefined; u.error = undefined;
  if (typeof inp === "string") { u.busy = false; return; }
  u.busy = true;
  const id = ++u.reqId;
  const w = getWorker();
  if (w) w.postMessage({ id, input: inp });
  else setTimeout(() => {
    try { u.result = calculateOdds({ ...inp, rng: seededRng(Date.now() >>> 0) }); } catch (e) { u.error = (e as Error).message; }
    if (id === u.reqId) { u.busy = false; render(); }
  }, 10);
}

function pickCard(face: string) {
  const u = ui();
  if (u.slots.includes(face)) return;
  u.slots[u.active] = face;
  const next = u.slots.findIndex((s, i) => i > u.active && !s);
  const first = u.slots.findIndex((s) => !s);
  u.active = next >= 0 ? next : first >= 0 ? first : u.active;
  render();
}

function randomFill(upTo: number) {
  const u = ui();
  const used = new Set(u.slots.filter(Boolean));
  const deck = fullDeck().filter((c) => !used.has(c));
  for (let i = 0; i < upTo; i++) {
    if (u.slots[i]) continue;
    const j = Math.floor(Math.random() * deck.length);
    u.slots[i] = deck.splice(j, 1)[0]!;
  }
  u.active = Math.max(0, u.slots.findIndex((s) => !s));
  render();
}

const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;

export function oddsPage(): Kids {
  const u = ui();
  compute();
  const used = new Set(u.slots.filter(Boolean));
  const slot = (i: number) => {
    const face = u.slots[i];
    return h("button", { class: `slot${u.active === i ? " active" : ""}`, "aria-label": face ? `${SLOT_LABELS[i]}: ${face}. Tap to clear.` : `${SLOT_LABELS[i]}: empty. Tap to choose.`,
      onclick: () => { if (face) u.slots[i] = null; u.active = i; render(); } },
      face ? card(face, { big: true }) : h("span", { class: "slot-empty" }, SLOT_LABELS[i]!.replace(" ", "\n")));
  };
  const inp = inputOf(u);
  const r = u.result;

  return [
    h("h1", null, "Hand odds"),
    h("p", { class: "muted small" }, "Pick your two cards and the flop. Stacks works out your chance of winning: exactly, by counting every way the hand can finish."),
    h("div", { class: "felt" },
      h("div", { class: "small muted" }, "Your hand"),
      h("div", { class: "row", style: "margin:4px 0 10px" }, slot(0), slot(1)),
      h("div", { class: "small muted" }, "Board"),
      h("div", { class: "row", style: "margin-top:4px" }, slot(2), slot(3), slot(4), h("span", { class: "board-gap" }), slot(5), slot(6))),
    h("div", { class: "row between", style: "margin:10px 0" },
      h("div", { class: "row nowrap" }, h("span", { class: "small" }, "Opponents"),
        h("button", { class: "small", "aria-label": "Fewer opponents", disabled: u.opponents <= 1, onclick: () => { u.opponents--; render(); } }, "−"),
        h("b", { class: "num", "aria-live": "polite", style: "min-width:18px;text-align:center" }, String(u.opponents)),
        h("button", { class: "small", "aria-label": "More opponents", disabled: u.opponents >= 8, onclick: () => { u.opponents++; render(); } }, "+")),
      h("div", { class: "row nowrap" },
        h("button", { class: "small", onclick: () => randomFill(u.slots[0] && u.slots[1] ? 5 : 2) }, u.slots[0] && u.slots[1] ? "Deal flop" : "Random hand"),
        h("button", { class: "small ghost", onclick: () => { u.slots = Array(7).fill(null); u.active = 0; render(); } }, "Clear"))),

    h("div", { class: "card", style: "padding:10px" },
      h("div", { class: "small muted", style: "margin-bottom:6px" }, `Choose ${SLOT_LABELS[u.active]!.toLowerCase()}`),
      SUIT_ROWS.map(([s, sym, name]) => h("div", { class: "pickrow", role: "group", "aria-label": name },
        [...RANKS].map((rk) => {
          const face = rk + s;
          return h("button", { class: `pick${s === "h" || s === "d" ? " red" : ""}`, disabled: used.has(face), "aria-label": `${rk === "T" ? "10" : rk} of ${name}`, onclick: () => pickCard(face) },
            rk === "T" ? "10" : rk, h("span", { "aria-hidden": "true" }, sym));
        })))),

    typeof inp === "string" ? h("p", { class: "muted center" }, inp) : null,
    u.busy ? h("div", { class: "card center" }, h("p", { class: "muted" }, "Counting every possible run-out…")) : null,
    u.error ? h("div", { class: "banner bad" }, u.error) : null,
    r ? resultView(r) : null,
  ];
}

function resultView(r: OddsResult): Kids {
  return [
    h("div", { class: "card center" },
      h("div", { class: "small muted" }, "Your chance of winning"),
      h("div", { class: "num", style: "font-size:46px;font-weight:850;color:var(--accent)" }, pct(r.equity)),
      h("div", { class: "oddsbar", role: "img", "aria-label": `Win ${pct(r.win)}, tie ${pct(r.tie)}, lose ${pct(r.lose)}` },
        ...[["win", r.win], ["tie", r.tie], ["lose", r.lose]].map(([k, v]) => { const el = h("i", { class: String(k) }); el.style.width = `${(v as number) * 100}%`; return el; })),
      h("div", { class: "row between small", style: "margin-top:6px" },
        h("span", { class: "pos" }, `Win ${pct(r.win)}`), h("span", null, `Tie ${pct(r.tie)}`), h("span", { class: "neg" }, `Lose ${pct(r.lose)}`)),
      h("div", { style: "margin-top:8px" }, r.method === "exact" ? h("span", { class: "pill good" }, "✓ Exact") : h("span", { class: "pill neutral" }, `≈ Simulated, ±${(r.margin! * 100).toFixed(1)}%`))),

    r.current ? h("div", { class: "card" }, h("div", { class: "row between" }, h("span", { class: "small muted" }, "You have"), h("b", null, r.current.name))) : null,

    r.outs ? h("div", { class: "card" }, h("h3", null, `Outs: ${r.outs.cards.length}`),
      r.outs.cards.length ? [
        h("p", { class: "small muted" }, "Cards that would improve your hand:"),
        h("div", { class: "cards", style: "flex-wrap:wrap" }, r.outs.cards.map((c) => card(c))),
        h("div", { class: "grid2", style: "margin-top:10px" },
          h("div", { class: "stat" }, h("div", { class: "k" }, "On the next card"), h("div", { class: "v" }, pct(r.outs.nextCard))),
          r.outs.byRiver !== undefined ? h("div", { class: "stat" }, h("div", { class: "k" }, "By the river"), h("div", { class: "v" }, pct(r.outs.byRiver))) : null),
      ] : h("p", { class: "small muted" }, "No single card improves your hand type from here.")) : null,

    r.finalHand ? h("div", { class: "card" }, h("h3", null, "What you'll end up with"),
      r.finalHand.map((f) => h("div", { class: "distrow" },
        h("span", { class: "small", style: "width:120px" }, f.name),
        h("div", { class: "bar grow" }, (() => { const el = h("i"); el.style.width = `${f.probability * 100}%`; return el; })()),
        h("span", { class: "small num", style: "width:56px;text-align:right" }, pct(f.probability))))) : null,

    h("details", { class: "card" }, h("summary", null, h("b", null, "How this is worked out")),
      r.explanation.map((x) => h("p", { class: "small" }, x)),
      h("ul", { class: "small muted" },
        h("li", null, "Your chance of winning = (hands you win + half the ties) ÷ every showdown counted."),
        r.outs && r.outs.byRiver !== undefined ? h("li", null, `Outs by the river: 1 − C(${47 - r.outs.cards.length}, 2) ÷ C(47, 2). That's one minus the chance that neither the turn nor the river is one of your ${r.outs.cards.length} outs.`) : null,
        r.method === "simulation" ? h("li", null, "Margin = 1.96 × standard deviation ÷ √(number of deals): a 95% confidence interval.") : null,
        h("li", null, "Opponents hold random cards. Real players fold weak hands, so treat this as a guide, not a promise."))),
  ];
}
