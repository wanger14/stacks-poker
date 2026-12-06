/** App state, API client, cached data loading, actions with toasts, and the render loop. */
import { formatMoney, formatSigned } from "@poker/core";
import { flat, h, type Kids } from "./dom";

export interface Me {
  user: { id: string; username: string; displayName: string; email: string };
  groups: { id: string; name: string; currency: string; role: string }[];
  unread: number;
  openPayments: number;
  methods: { kind: string; handle: string; autodeposit: boolean; preferred: boolean }[];
}

export const S = {
  booted: false,
  me: null as Me | null,
  cache: new Map<string, unknown>(),
  drafts: {} as Record<string, string>,
  ui: {} as Record<string, unknown>,
  toast: null as { msg: string; bad: boolean; id: number } | null,
  busy: false,
};

// ---------------------------------------------------------------- API
export class ApiError extends Error {
  constructor(public status: number, message: string, public field?: string) {
    super(message);
  }
}

export async function api<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: method === "GET" ? {} : { "content-type": "application/json", "x-stacks": "1" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach Stacks. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (res.status === 401 && S.me && !path.startsWith("/api/auth/")) {
      S.me = null;
      S.cache.clear();
      render();
    }
    throw new ApiError(res.status, (data.error as string) ?? "Something went wrong.", data.field as string | undefined);
  }
  return data as T;
}

// ---------------------------------------------------------------- cached data
interface Entry { data?: unknown; error?: string; loading: boolean; loader: () => Promise<unknown> }
const cache = S.cache as unknown as Map<string, Entry>;

function load(e: Entry) {
  e.loading = true;
  e.loader()
    .then((d) => { e.data = d; e.error = undefined; })
    .catch((err: Error) => { e.error = err.message; })
    .finally(() => { e.loading = false; render(); });
}

/** Returns cached data for `key`, loading it the first time. Old data stays visible while reloading. */
export function useData<T>(key: string, loader: () => Promise<T>): { data?: T; error?: string; loading: boolean } {
  let e = cache.get(key);
  if (!e) {
    e = { loading: true, loader };
    cache.set(key, e);
    load(e);
  }
  e.loader = loader;
  return e as { data?: T; error?: string; loading: boolean };
}

/** Reload cached data whose key starts with any of the prefixes. */
export function refresh(...prefixes: string[]) {
  for (const [k, e] of cache) if (prefixes.some((p) => k.startsWith(p)) && !e.loading) load(e);
  render();
}

export async function reloadMe() {
  S.me = await api<Me>("GET", "/api/me");
  render();
}

// ---------------------------------------------------------------- feedback
export function toast(msg: string, bad = false) {
  const id = Date.now() + Math.random();
  S.toast = { msg, bad, id };
  render();
  setTimeout(() => {
    if (S.toast?.id === id) {
      S.toast = null;
      render();
    }
  }, bad ? 5000 : 2800);
}

/** Run an action once at a time, show success or the server's message. */
export async function act(fn: () => Promise<unknown>, ok?: string, after: string[] = []) {
  if (S.busy) return;
  S.busy = true;
  render();
  try {
    await fn();
    if (ok) toast(ok);
    if (after.length) refresh(...after);
  } catch (e) {
    toast((e as Error).message || "Something went wrong.", true);
  } finally {
    S.busy = false;
    render();
  }
}

export async function copy(text: string, what: string) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.append(ta);
    ta.select();
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
  }
  toast(ok ? `Copied ${what}` : `Couldn't copy. Select it and copy by hand: ${text}`, !ok);
}

// ---------------------------------------------------------------- forms
export function draft(key: string, fallback = ""): string {
  return key in S.drafts ? S.drafts[key]! : fallback;
}
export function clearDrafts(...keys: string[]) {
  for (const k of keys) delete S.drafts[k];
}
export function input(key: string, props: Record<string, unknown> = {}, fallback = "") {
  return h("input", { key, value: draft(key, fallback), oninput: (e: Event) => { S.drafts[key] = (e.target as HTMLInputElement).value; }, ...props });
}
export const money = (c: number, cur = "CAD") => formatMoney(Math.round(c), cur);
export const signed = (c: number, cur = "CAD") => formatSigned(Math.round(c), cur);

// ---------------------------------------------------------------- rendering
type View = () => Node | Kids;
let rootView: View = () => h("p", null, "Loading…");
let scheduled = false;

export function setRoot(v: View) {
  rootView = v;
}

export function render() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    paint();
  });
}

function paint() {
  const app = document.getElementById("app")!;
  const active = document.activeElement as HTMLElement | null;
  const focusKey = active?.dataset?.key;
  const sel = focusKey && active && "selectionStart" in active ? [(active as HTMLInputElement).selectionStart, (active as HTMLInputElement).selectionEnd] : null;
  let out: Node | Kids;
  try {
    out = rootView();
  } catch (e) {
    console.error(e);
    out = h("main", { class: "page" }, h("div", { class: "banner bad" }, `Something broke on this screen: ${(e as Error).message}`));
  }
  const nodes = flat(out);
  if (S.toast) nodes.push(h("div", { class: `toast${S.toast.bad ? " bad" : ""}`, role: "status", "aria-live": "polite" }, S.toast.msg));
  app.replaceChildren(...nodes);
  if (focusKey) {
    const el = app.querySelector<HTMLInputElement>(`[data-key="${CSS.escape(focusKey)}"]`);
    if (el) {
      el.focus({ preventScroll: true });
      if (sel && el.setSelectionRange && sel[0] != null) try { el.setSelectionRange(sel[0], sel[1] ?? sel[0]); } catch { /* not a text input */ }
    }
  }
}

// ---------------------------------------------------------------- routing
export function route(): string[] {
  return (location.hash.replace(/^#\/?/, "") || "home").split("/").map(decodeURIComponent);
}
export function go(path: string) {
  location.hash = "#/" + path;
}

/** Poll a group's version and refresh its data when someone else changes it. */
let pollTimer: ReturnType<typeof setInterval> | undefined;
let pollKey = "";
export function watchGroup(groupId: string | undefined, onChange: () => void) {
  const key = groupId ?? "";
  if (key === pollKey) return;
  pollKey = key;
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = undefined;
  if (!groupId) return;
  let last = -1;
  pollTimer = setInterval(async () => {
    if (document.hidden || !S.me) return;
    try {
      const { version } = await api<{ version: number }>("GET", `/api/groups/${groupId}/version`);
      if (last !== -1 && version !== last) onChange();
      last = version;
    } catch { /* offline: try again next tick */ }
  }, 4000);
}
