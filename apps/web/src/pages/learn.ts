/** Poker school: lesson list, lesson reader with quiz, glossary. */
import { HAND_RANKINGS } from "@poker/core";
import { GLOSSARY, LESSONS, type Block, type Lesson } from "../learn/lessons";
import { api, draft, input, refresh, render, S, useData } from "../lib/app";
import { card, cards, h, pill, type Kids } from "../lib/dom";

interface Progress { lessons: Record<string, number>; trainer: Record<string, { attempts: number; correct: number }> }
export const useProgress = () => useData<Progress>("progress", () => api<Progress>("GET", "/api/learn/progress"));

export function learnHome(): Kids {
  const prog = useProgress().data;
  const done = LESSONS.filter((l) => prog?.lessons[l.id] !== undefined).length;
  const next = LESSONS.find((l) => prog?.lessons[l.id] === undefined);
  const units = [...new Set(LESSONS.map((l) => l.unit))];
  return [
    h("h1", null, "Poker school"),
    h("p", { class: "muted" }, "Short lessons for complete beginners. Each one ends with a quick quiz."),
    h("div", { class: "card" },
      h("div", { class: "row between" }, h("b", null, `${done} of ${LESSONS.length} lessons done`), h("span", { class: "small muted" }, `${Math.round((done / LESSONS.length) * 100)}%`)),
      h("div", { class: "bar", style: "margin-top:8px", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(LESSONS.length), "aria-valuenow": String(done) },
        h("i", { style: `width:${(done / LESSONS.length) * 100}%` })),
      next ? h("a", { class: "btn primary block", style: "margin-top:12px", href: `#/learn/${next.id}` }, done ? `Continue: ${next.title}` : "Start with lesson 1") : h("p", { class: "small" }, "You've finished every lesson. Try the trainer to keep sharp.")),
    units.map((u) => [
      h("h2", null, u),
      h("div", { class: "card" }, LESSONS.filter((l) => l.unit === u).map((l) => {
        const score = prog?.lessons[l.id];
        return h("a", { class: "item", href: `#/learn/${l.id}`, style: "text-decoration:none;color:inherit" },
          h("span", { class: `progress-dot ${score !== undefined ? "done" : "todo"}`, "aria-hidden": "true" }, score !== undefined ? "✓" : String(LESSONS.indexOf(l) + 1)),
          h("div", { class: "grow" }, h("div", { style: "font-weight:650" }, l.title), h("div", { class: "small muted" }, l.summary)),
          h("span", { class: "small muted" }, score !== undefined ? `${score}%` : `${l.minutes} min`));
      })),
    ]),
    h("h2", null, "Reference"),
    h("div", { class: "grid2" },
      h("a", { class: "card link", href: "#/learn/glossary" }, h("h3", null, "📖 Glossary"), h("p", { class: "small muted" }, `${GLOSSARY.length} poker words in plain English.`)),
      h("a", { class: "card link", href: "#/train" }, h("h3", null, "🎯 Trainer"), h("p", { class: "small muted" }, "Drills and a practice table with a coach."))),
  ];
}

function rankingsBlock() {
  return h("div", { class: "stack" }, HAND_RANKINGS.map((r, i) => h("div", { class: "card inset", style: "margin:6px 0" },
    h("div", { class: "row between" }, h("b", null, `${i + 1}. ${r.name}`), h("span", { class: "small muted" }, `1 in ${r.oneIn.toLocaleString("en-CA")}`)),
    h("div", { style: "margin:6px 0" }, cards(r.example)),
    h("p", { class: "small muted" }, r.description))));
}

function streetsBlock() {
  const row = (name: string, what: Node | string, faces?: string[], hidden = 0) => h("div", { class: "street" },
    h("b", null, name), h("div", null, faces || hidden ? h("div", { class: "cards", style: "margin-bottom:4px" }, faces?.map((f) => card(f)), Array.from({ length: hidden }, () => h("span", { class: "pc back", "aria-hidden": "true" }))) : null, h("div", { class: "small" }, what)));
  return h("div", { class: "diagram" },
    row("Deal", "Everyone gets two face-down cards.", undefined, 2),
    row("Preflop", "First betting round. Starts left of the big blind."),
    row("Flop", "Three shared cards face up, then a betting round.", ["Kd", "9c", "4h"]),
    row("Turn", "A fourth shared card, then a betting round.", ["Kd", "9c", "4h", "Qs"]),
    row("River", "The fifth and last card, then a final betting round.", ["Kd", "9c", "4h", "Qs", "2d"]),
    row("Showdown", "Players still in show their cards. Best five-card hand wins."));
}

function positionsBlock() {
  const seats: [string, string][] = [["Button (BTN)", "Best seat. Acts last after the flop."], ["Small blind (SB)", "Posts half a big blind. Acts first after the flop."], ["Big blind (BB)", "Posts the big blind. Acts last before the flop."], ["Under the gun (UTG)", "First to act before the flop."], ["Middle seats", "Between UTG and the cutoff."], ["Cutoff (CO)", "Right of the button. Second-best seat."]];
  return h("div", { class: "card inset" }, h("ul", { class: "clean small" }, seats.map(([a, b]) => h("li", null, h("b", null, a), " · ", b))));
}

function renderBlock(b: Block): Node {
  switch (b.t) {
    case "p": return h("p", null, b.text);
    case "list": return h(b.ordered ? "ol" : "ul", null, b.items.map((i) => h("li", null, i)));
    case "tip": return h("div", { class: "callout" }, h("b", null, "Tip: "), b.text);
    case "example": return h("div", { class: "card inset" }, h("h3", null, b.title), b.lines.map((l) => h("p", { class: "small" }, l)));
    case "cards": return h("figure", { class: "card inset", style: "margin:10px 0" },
      h("div", { class: "row" }, cards(b.cards, { big: true }), b.board ? [h("span", { class: "muted", "aria-hidden": "true" }, "+"), cards(b.board, { big: true })] : null),
      h("figcaption", { class: "small muted", style: "margin-top:8px" }, b.caption));
    case "streets": return streetsBlock();
    case "rankings": return rankingsBlock();
    case "positions": return positionsBlock();
  }
}

interface QuizState { lesson: string; answers: (number | null)[]; saved: boolean }

export function lessonPage(id: string): Kids {
  if (id === "glossary") return glossaryPage();
  const lesson = LESSONS.find((l) => l.id === id);
  if (!lesson) return [h("p", null, "Lesson not found. ", h("a", { href: "#/learn" }, "Back to lessons"))];
  const idx = LESSONS.indexOf(lesson);
  const next = LESSONS[idx + 1];
  let q = S.ui.quiz as QuizState | undefined;
  if (!q || q.lesson !== id) q = S.ui.quiz = { lesson: id, answers: lesson.quiz.map(() => null), saved: false };
  const quiz = q;
  const answered = quiz.answers.filter((a) => a !== null).length;
  const correct = quiz.answers.filter((a, i) => a === lesson.quiz[i]!.answer).length;
  const finished = answered === lesson.quiz.length;
  if (finished && !quiz.saved) {
    quiz.saved = true;
    const score = Math.round((correct / lesson.quiz.length) * 100);
    api("POST", "/api/learn/lesson", { lessonId: id, score }).then(() => refresh("progress")).catch(() => { quiz.saved = false; });
  }
  return [
    h("a", { class: "back", href: "#/learn" }, "‹ All lessons"),
    h("p", { class: "small muted", style: "margin:8px 0 0" }, `${lesson.unit} · Lesson ${idx + 1} of ${LESSONS.length} · ${lesson.minutes} min`),
    h("h1", null, lesson.title),
    h("article", { class: "lesson-body" }, lesson.blocks.map(renderBlock)),
    h("h2", null, "Quick quiz"),
    lesson.quiz.map((question, qi) => quizCard(lesson, qi, quiz)),
    finished ? h("div", { class: "card" },
      h("h3", null, correct === lesson.quiz.length ? "Perfect score! 🎉" : `You got ${correct} of ${lesson.quiz.length}`),
      h("p", { class: "small muted" }, correct === lesson.quiz.length ? "Lesson complete." : "Lesson complete. Read the explanations above and try again any time."),
      h("div", { class: "row" },
        h("button", { onclick: () => { S.ui.quiz = undefined; render(); window.scrollTo({ top: 0 }); } }, "Retake quiz"),
        next ? h("a", { class: "btn primary", href: `#/learn/${next.id}` }, `Next: ${next.title}`) : h("a", { class: "btn primary", href: "#/train" }, "Go to the trainer"))) : null,
  ];
}

function quizCard(lesson: Lesson, qi: number, quiz: QuizState) {
  const question = lesson.quiz[qi]!;
  const picked = quiz.answers[qi];
  return h("div", { class: "card" },
    h("p", { style: "font-weight:650;margin-top:0" }, `${qi + 1}. ${question.q}`),
    question.cards || question.board ? h("div", { class: "row", style: "margin-bottom:6px" }, question.cards ? cards(question.cards) : null, question.board ? [h("span", { class: "small muted" }, "Board:"), cards(question.board)] : null) : null,
    question.options.map((o, oi) => h("button", {
      class: `quiz-opt${picked !== null ? (oi === question.answer ? " right" : oi === picked ? " wrong" : "") : ""}`,
      disabled: picked !== null, "aria-pressed": String(picked === oi),
      onclick: () => { quiz.answers[qi] = oi; render(); },
    }, picked !== null && oi === question.answer ? "✓ " : picked === oi ? "✗ " : "", o)),
    picked !== null ? h("p", { class: "small" }, picked === question.answer ? pill("good", "✓", "Correct") : pill("bad", "✗", "Not quite"), " ", question.why) : null);
}

function glossaryPage(): Kids {
  const term = draft("gloss").trim().toLowerCase();
  const list = GLOSSARY.filter(([w, d]) => !term || w.toLowerCase().includes(term) || d.toLowerCase().includes(term));
  return [
    h("a", { class: "back", href: "#/learn" }, "‹ All lessons"),
    h("h1", null, "Glossary"),
    input("gloss", { type: "search", placeholder: "Search, e.g. kicker", "aria-label": "Search the glossary", oninput: (e: Event) => { S.drafts.gloss = (e.target as HTMLInputElement).value; render(); } }),
    h("div", { class: "card" }, list.length ? h("ul", { class: "clean" }, list.map(([w, d]) => h("li", null, h("b", null, w), h("div", { class: "small muted" }, d)))) : h("p", { class: "muted" }, "No matches.")),
  ];
}
