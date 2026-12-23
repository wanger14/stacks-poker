/** Public launch page: what Stacks is, plus create-account / log-in. Nothing else is reachable signed out. */
import { emailOk, validatePassword, validateUsername } from "@poker/core";
import { api, ApiError, clearDrafts, draft, input, reloadMe, render, S } from "../lib/app";
import { h, type Kids } from "../lib/dom";

type Mode = "signup" | "login";
const ui = () => (S.ui.auth ??= { mode: "signup" as Mode, errors: {} as Record<string, string>, showPw: false, age: false, top: "" }) as {
  mode: Mode; errors: Record<string, string>; showPw: boolean; age: boolean; top: string;
};

function field(label: string, key: string, props: Record<string, unknown>, hint?: string) {
  const err = ui().errors[key];
  const id = `f-${key}`;
  return h("div", null,
    h("label", { class: "field", for: id }, label),
    input(key, { id, "aria-invalid": err ? "true" : null, "aria-describedby": err ? `${id}-err` : hint ? `${id}-hint` : null, ...props }),
    err ? h("div", { class: "err", id: `${id}-err` }, err) : hint ? h("div", { class: "small muted", id: `${id}-hint` }, hint) : null);
}

function passwordField(autocomplete: string) {
  const u = ui();
  const err = u.errors.password;
  return h("div", null,
    h("label", { class: "field", for: "f-password" }, "Password"),
    h("div", { class: "pwwrap" },
      input("password", { id: "f-password", type: u.showPw ? "text" : "password", autocomplete, "aria-invalid": err ? "true" : null, minlength: "8", maxlength: "200" }),
      h("button", { type: "button", "aria-label": u.showPw ? "Hide password" : "Show password", onclick: () => { u.showPw = !u.showPw; render(); } }, u.showPw ? "Hide" : "Show")),
    err ? h("div", { class: "err" }, err) : u.mode === "signup" ? h("div", { class: "small muted" }, "At least 8 characters. A short phrase works well.") : null);
}

async function submit(e: Event) {
  e.preventDefault();
  const u = ui();
  if (S.busy) return;
  u.errors = {};
  u.top = "";
  const email = draft("email").trim();
  const username = draft("username").trim();
  const login = draft("login").trim();
  const password = draft("password");
  if (u.mode === "signup") {
    if (!emailOk(email.toLowerCase())) u.errors.email = "Enter a valid email address.";
    const un = validateUsername(username);
    if (!un.ok) u.errors.username = un.message;
    const pw = validatePassword(password, { username, email });
    if (!pw.ok) u.errors.password = pw.message!;
    if (!u.age) u.errors.age = "Please confirm your age to continue.";
  } else {
    if (!login) u.errors.login = "Enter your email or username.";
    if (!password) u.errors.password = "Enter your password.";
  }
  if (Object.keys(u.errors).length) return render();
  S.busy = true;
  render();
  try {
    if (u.mode === "signup") await api("POST", "/api/auth/signup", { email, username, password, ageConfirmed: true });
    else await api("POST", "/api/auth/login", { login, password });
    clearDrafts("password", "email", "username", "login");
    await reloadMe();
    const pending = sessionStorage.getItem("stacks.join");
    if (pending) {
      sessionStorage.removeItem("stacks.join");
      location.hash = `#/join/${pending}`;
    } else if (!location.hash || location.hash === "#/") location.hash = "#/home";
  } catch (err) {
    const a = err as ApiError;
    if (a.field === "ageConfirmed") u.errors.age = a.message;
    else if (a.field) u.errors[a.field] = a.message;
    else u.top = a.message;
  } finally {
    S.busy = false;
    render();
  }
}

export function launchPage(): Kids {
  const u = ui();
  const joinCode = location.hash.match(/^#\/join\/([A-Za-z0-9]+)/)?.[1];
  if (joinCode) sessionStorage.setItem("stacks.join", joinCode.toUpperCase());
  const setMode = (m: Mode) => { u.mode = m; u.errors = {}; u.top = ""; render(); };

  const form = h("form", { class: "card authcard", onsubmit: submit, novalidate: true, "aria-labelledby": "auth-title" },
    h("div", { class: "seg full", role: "tablist", "aria-label": "Account" },
      h("button", { type: "button", role: "tab", "aria-selected": String(u.mode === "signup"), "aria-pressed": String(u.mode === "signup"), onclick: () => setMode("signup") }, "Create account"),
      h("button", { type: "button", role: "tab", "aria-selected": String(u.mode === "login"), "aria-pressed": String(u.mode === "login"), onclick: () => setMode("login") }, "Log in")),
    h("h2", { id: "auth-title" }, u.mode === "signup" ? "Create your account" : "Welcome back"),
    joinCode ? h("div", { class: "banner info" }, "You've been invited to a group. Create an account or log in to join it.") : null,
    u.top ? h("div", { class: "banner bad", role: "alert" }, u.top) : null,
    u.mode === "signup"
      ? [
        field("Email", "email", { type: "email", autocomplete: "email", inputmode: "email", maxlength: "254" }),
        field("Username", "username", { autocomplete: "username", autocapitalize: "none", spellcheck: "false", maxlength: "20" }, "3–20 letters, numbers or underscores. Friends find you by this."),
        passwordField("new-password"),
        h("label", { class: "check", style: "margin-top:14px" },
          h("input", { type: "checkbox", checked: u.age, onchange: (e: Event) => { u.age = (e.target as HTMLInputElement).checked; } }),
          h("span", { class: "small" }, "I'm old enough to play poker where I live (19+ in most of Canada, 21+ in the US). Stacks only keeps score; it never handles money.")),
        u.errors.age ? h("div", { class: "err" }, u.errors.age) : null,
      ]
      : [
        field("Email or username", "login", { autocomplete: "username", autocapitalize: "none", spellcheck: "false", maxlength: "254" }),
        passwordField("current-password"),
      ],
    h("button", { class: "primary block big", type: "submit", style: "margin-top:16px", disabled: S.busy }, S.busy ? "One moment…" : u.mode === "signup" ? "Create account" : "Log in"),
    h("p", { class: "small muted center" }, u.mode === "signup" ? "Already have an account? " : "New here? ",
      h("a", { href: "#", onclick: (e: Event) => { e.preventDefault(); setMode(u.mode === "signup" ? "login" : "signup"); } }, u.mode === "signup" ? "Log in" : "Create an account")));

  const feature = (ico: string, title: string, text: string) => h("div", { class: "feature" }, h("div", { class: "ico", "aria-hidden": "true" }, ico), h("h3", null, title), h("p", { class: "small muted" }, text));
  return [
    h("header", { class: "top" }, h("span", { class: "brand" }, h("img", { class: "logo", src: "/icon.svg", alt: "" }), "Stacks")),
    h("main", { class: "page" },
      h("section", { class: "hero" },
        h("h1", null, "Poker night, minus the math."),
        h("p", { class: "lead" }, "Start a game room with your friends, count your chips at the end, and Stacks tells everyone exactly who e-Transfers whom.")),
      form,
      h("div", { class: "features" },
        feature("👥", "Friends and groups", "Add friends by username and put your regular table in a group."),
        feature("🃏", "Game rooms", "Set the buy-in, chips and rebuy rules up front. Log rebuys as you play."),
        feature("💸", "Smart settle-up", "Everyone enters their chips. Stacks finds the fewest e-Transfers to square everyone."),
        feature("🏆", "Group leaderboard", "Every game in a group adds to its profit/loss leaderboard."),
        feature("🎓", "Learn to play", "Fifteen short lessons with quizzes take you from \"what's a flop?\" to pot odds."),
        feature("🎲", "Hand odds", "Pick your cards and the flop to see your exact chance of winning.")),
      h("p", { class: "small muted center" }, "Stacks never holds, sends or requests money, and has no real-money games.")),
  ];
}
