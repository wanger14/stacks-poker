/** Profile: name, how you get paid, password, export, delete, log out. Plus notifications. */
import { PAYMENT_METHODS, validateHandle, validatePassword, type PaymentMethodKind } from "@poker/core";
import { act, api, ApiError, clearDrafts, draft, input, reloadMe, render, S, useData } from "../lib/app";
import { avatar, h, timeAgo, type Kids } from "../lib/dom";
import { methodLabel, type Method } from "./payments";

type EditMethod = Method & { kind: PaymentMethodKind };

export function profilePage(): Kids {
  const me = S.me!;
  const u = me.user;
  let edit = S.ui.methods as EditMethod[] | undefined;
  if (!edit) edit = S.ui.methods = me.methods.map((m) => ({ ...m, kind: m.kind as PaymentMethodKind }));
  const list = edit;
  const unused = PAYMENT_METHODS.filter((p) => !list.some((m) => m.kind === p.kind));
  const errs = (S.ui.profileErrors ??= {}) as Record<string, string>;

  const saveMethods = () => act(async () => {
    for (const k of Object.keys(errs)) delete errs[k];
    for (const m of list) {
      const v = validateHandle(m.kind, m.handle);
      if (!v.ok) { errs[m.kind] = v.message ?? "Check this."; throw new Error(`${methodLabel(m.kind)}: ${v.message}`); }
    }
    await api("PUT", "/api/me/payment-methods", { methods: list });
    S.ui.methods = undefined;
    await reloadMe();
  }, "Payment methods saved");

  const changePw = () => act(async () => {
    const pw = validatePassword(draft("pwnext"), { username: u.username, email: u.email });
    if (!pw.ok) throw new Error(pw.message);
    try {
      await api("POST", "/api/me/password", { current: draft("pwcur"), next: draft("pwnext") });
    } catch (e) { throw new Error((e as ApiError).message); }
    clearDrafts("pwcur", "pwnext");
    S.ui.showPw = false;
  }, "Password changed. Other devices were logged out.");

  const exportData = () => act(async () => {
    const data = await api("GET", "/api/me/export");
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `stacks-export-${u.username}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, "Export downloaded");

  return [
    h("div", { class: "card row" }, avatar(u.displayName, u.id),
      h("div", { class: "grow" }, h("h2", { style: "margin:0" }, u.displayName), h("div", { class: "small muted" }, `@${u.username} · ${u.email}`))),

    h("form", { class: "card", onsubmit: (e: Event) => { e.preventDefault(); act(async () => { await api("PATCH", "/api/me", { displayName: draft("dname", u.displayName) }); clearDrafts("dname"); await reloadMe(); }, "Name saved"); } },
      h("label", { class: "field", for: "dname" }, "Display name (what friends see)"),
      h("div", { class: "row" }, h("div", { class: "grow" }, input("dname", { id: "dname", maxlength: "40" }, u.displayName)), h("button", { type: "submit", disabled: S.busy }, "Save"))),

    h("div", { class: "card" }, h("h3", null, "How you get paid"),
      h("p", { class: "small muted" }, "When someone owes you, Stacks shows them these details with the amount and a memo ready to copy. Stacks never sees or moves the money."),
      list.map((m, i) => {
        const meta = PAYMENT_METHODS.find((p) => p.kind === m.kind)!;
        return h("div", { class: "card inset", style: "margin:8px 0" },
          h("div", { class: "row between" }, h("b", null, meta.label),
            h("label", { class: "check small" }, h("input", { type: "radio", name: "preferred", checked: m.preferred, onchange: () => { list.forEach((x) => { x.preferred = x === m; }); render(); } }), "Preferred")),
          m.kind !== "cash" ? [
            h("input", { key: `pm:${m.kind}`, value: m.handle, placeholder: meta.placeholder, "aria-label": meta.hint, "aria-invalid": errs[m.kind] ? "true" : null, autocapitalize: "none", spellcheck: "false",
              oninput: (e: Event) => { m.handle = (e.target as HTMLInputElement).value; } }),
            h("div", { class: errs[m.kind] ? "err" : "small muted" }, errs[m.kind] ?? meta.hint),
          ] : h("p", { class: "small muted" }, "People can settle with you in person."),
          m.kind === "interac" ? h("label", { class: "check small", style: "margin-top:6px" }, h("input", { type: "checkbox", checked: m.autodeposit, onchange: (e: Event) => { m.autodeposit = (e.target as HTMLInputElement).checked; } }), "Autodeposit is on (no security question needed)") : null,
          h("button", { class: "ghost small danger", onclick: () => { list.splice(i, 1); render(); } }, "Remove"));
      }),
      unused.length ? h("select", { "aria-label": "Add a payment method", onchange: (e: Event) => {
        const k = (e.target as HTMLSelectElement).value as PaymentMethodKind;
        if (k) { list.push({ kind: k, handle: "", autodeposit: false, preferred: !list.length }); render(); }
      } }, h("option", { value: "" }, "+ Add a payment method…"), unused.map((p) => h("option", { value: p.kind }, p.label))) : null,
      h("button", { class: "primary block", style: "margin-top:10px", disabled: S.busy, onclick: saveMethods }, "Save payment methods")),

    h("div", { class: "card" }, h("h3", null, "Security"),
      S.ui.showPw ? h("form", { onsubmit: (e: Event) => { e.preventDefault(); changePw(); } },
        h("label", { class: "field", for: "pwcur" }, "Current password"), input("pwcur", { id: "pwcur", type: "password", autocomplete: "current-password" }),
        h("label", { class: "field", for: "pwnext" }, "New password"), input("pwnext", { id: "pwnext", type: "password", autocomplete: "new-password", minlength: "8" }),
        h("div", { class: "row", style: "margin-top:10px" }, h("button", { class: "primary", type: "submit", disabled: S.busy }, "Change password"), h("button", { type: "button", class: "ghost", onclick: () => { S.ui.showPw = false; render(); } }, "Cancel"))) :
        h("button", { onclick: () => { S.ui.showPw = true; render(); } }, "Change password")),

    h("div", { class: "card" }, h("h3", null, "Your data"),
      h("p", { class: "small muted" }, "Download everything Stacks stores about you as a JSON file."),
      h("button", { disabled: S.busy, onclick: exportData }, "Download my data")),

    h("div", { class: "card" }, h("h3", null, "Playing responsibly"),
      h("p", { class: "small" }, "Set a budget before you sit down and stop when it's gone. Never chase losses. If poker stops being fun, take a break."),
      h("p", { class: "small muted" }, "Need to talk to someone? ConnexOntario 1-866-531-2600 (Canada) or 1-800-GAMBLER (US). Free and confidential.")),

    h("button", { class: "block big", disabled: S.busy, onclick: () => act(async () => { await api("POST", "/api/auth/logout"); S.me = null; S.cache.clear(); S.ui = {}; S.drafts = {}; location.hash = "#/"; }) }, "Log out"),

    h("details", { class: "card", style: "margin-top:16px" }, h("summary", { class: "danger" }, "Delete account"),
      h("p", { class: "small muted" }, "Your name, email, payment methods and progress are removed. Past games stay in your friends' history as \"Deleted player\" so their numbers still add up. This can't be undone."),
      h("label", { class: "field", for: "delpw" }, "Enter your password to confirm"), input("delpw", { id: "delpw", type: "password", autocomplete: "current-password" }),
      h("button", { class: "danger block", style: "margin-top:10px", disabled: S.busy, onclick: () => act(async () => {
        await api("DELETE", "/api/me", { password: draft("delpw") });
        S.me = null; S.cache.clear(); S.ui = {}; S.drafts = {}; location.hash = "#/";
      }, "Your account was deleted") }, "Delete my account")),
  ];
}

interface Notes { notifications: { id: number; text: string; link: string | null; createdAt: string; readAt: string | null }[] }

export function notificationsPage(): Kids {
  const { data } = useData<Notes>("notes", () => api<Notes>("GET", "/api/notifications"));
  if (data && S.me!.unread > 0 && !S.ui.markingRead) {
    S.ui.markingRead = true;
    api("POST", "/api/notifications/read").then(reloadMe).finally(() => { S.ui.markingRead = false; });
  }
  return [
    h("h1", null, "Notifications"),
    !data ? h("p", { class: "muted" }, "Loading…") : data.notifications.length ? h("div", { class: "card" }, data.notifications.map((n) =>
      h(n.link ? "a" : "div", { class: `item${n.readAt ? "" : " unread"}`, href: n.link ?? undefined, style: "color:inherit;text-decoration:none" },
        h("span", { class: `dot${n.readAt ? "" : " on"}`, "aria-hidden": "true" }),
        h("div", { class: "grow" }, h("div", null, n.text), h("div", { class: "small muted" }, timeAgo(n.createdAt)))))) :
      h("div", { class: "card empty" }, h("div", { class: "big", "aria-hidden": "true" }, "🔔"), h("h3", null, "All caught up"), h("p", { class: "small muted" }, "You'll hear about games, confirmations and payments here.")),
  ];
}
