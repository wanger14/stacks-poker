/** Tiny DOM helpers. Text always goes in as text nodes, so user data can never become markup. */
export type Child = Node | string | number | null | undefined | false | Child[];
/** What a screen returns: nodes, possibly nested, with null/false for "nothing here". */
export type Kids = Child[];
export function flat(k: Child): Node[] {
  if (k == null || k === false) return [];
  if (Array.isArray(k)) return k.flatMap(flat);
  return [k instanceof Node ? k : document.createTextNode(String(k))];
}
type Props = Record<string, unknown> | null;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      else if (k === "class") el.className = String(v);
      else if (k === "key") el.dataset.key = String(v);
      else if (k === "value") (el as HTMLInputElement).value = String(v);
      else if (k === "checked") (el as HTMLInputElement).checked = !!v;
      else if (k === "style") el.style.cssText = String(v);
      else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, String(v));
    }
  }
  append(el, kids);
  return el;
}

function append(el: Node, kids: Child[]) {
  for (const c of kids) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** Build SVG from a trusted, static template only (never interpolate user data). */
export function svg(markup: string): SVGElement {
  const t = document.createElement("template");
  t.innerHTML = markup.trim();
  return t.content.firstElementChild as SVGElement;
}

export function pill(kind: "good" | "warn" | "bad" | "neutral", icon: string, text: string) {
  return h("span", { class: `pill ${kind}` }, h("span", { "aria-hidden": "true" }, icon), text);
}

const SUIT = { s: "♠", h: "♥", d: "♦", c: "♣" } as const;
const SUIT_NAME = { s: "spades", h: "hearts", d: "diamonds", c: "clubs" } as const;
const RANK_NAME: Record<string, string> = { A: "Ace", K: "King", Q: "Queen", J: "Jack", T: "Ten" };

export function card(face: string, opts: { big?: boolean; dim?: boolean } = {}) {
  const r = face[0]!;
  const s = face[1] as keyof typeof SUIT;
  const red = s === "h" || s === "d";
  return h("span", { class: `pc${red ? " red" : ""}${opts.big ? " lg" : ""}${opts.dim ? " dim" : ""}`, role: "img", "aria-label": `${RANK_NAME[r] ?? r} of ${SUIT_NAME[s]}` },
    h("span", null, r === "T" ? "10" : r), h("span", null, SUIT[s]));
}
export const cardBack = (big = false) => h("span", { class: `pc back${big ? " lg" : ""}`, role: "img", "aria-label": "Face-down card" });
export const cards = (faces: readonly string[], opts: { big?: boolean } = {}) => h("div", { class: "cards" }, faces.map((f) => card(f, opts)));

export function ring(score: number, label: string) {
  const r = 54, c = 2 * Math.PI * r, pct = Math.max(0, Math.min(100, score)) / 100;
  return h("div", { class: "ring" },
    svg(`<svg viewBox="0 0 128 128" width="100%" height="100%" aria-hidden="true"><circle cx="64" cy="64" r="${r}" fill="none" stroke="var(--surface-2)" stroke-width="12"/><circle cx="64" cy="64" r="${r}" fill="none" stroke="var(--accent)" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(c * pct).toFixed(1)} ${c.toFixed(1)}"/></svg>`),
    h("div", { class: "center" }, h("div", null, h("b", null, String(score)), h("span", { class: "small muted" }, label))));
}

export function stat(k: string, v: string, cls = "") {
  return h("div", { class: "stat" }, h("div", { class: "k" }, k), h("div", { class: `v ${cls}` }, v));
}

const COLORS = ["#a8641a", "#1f7a4a", "#3b6ea8", "#8a3ea8", "#b3261e", "#5a7a1f", "#a83b6e", "#2f7f86"];
export function avatar(name: string, id: string, opts: { guest?: boolean; small?: boolean } = {}) {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const el = h("span", { class: `avatar${opts.small ? " sm" : ""}${opts.guest ? " guest" : ""}`, "aria-hidden": "true" }, (name.trim()[0] ?? "?").toUpperCase());
  el.style.background = COLORS[hash % COLORS.length]!;
  return el;
}

export const signClass = (c: number) => (c > 0 ? "pos" : c < 0 ? "neg" : "");
export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" });
export const fmtHours = (x: number) => (x < 1 ? `${Math.round(x * 60)} min` : `${Math.round(x * 10) / 10} h`);
export const hoursBetween = (a: string, b: string) => Math.max(0, (Date.parse(b) - Date.parse(a)) / 3_600_000);
export function timeAgo(iso: string): string {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const hrs = Math.round(m / 60);
  if (hrs < 24) return `${hrs} h ago`;
  return fmtDate(iso);
}
