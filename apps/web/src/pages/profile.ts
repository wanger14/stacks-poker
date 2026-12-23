/** Profile: your name, how friends pay you, password, data, log out, delete. */
import { validatePassword } from "@poker/core";
import { act, api, clearDrafts, draft, input, reloadMe, render, S } from "../lib/app";
import { avatar, h, type Kids } from "../lib/dom";

export function profilePage(): Kids {
  const me = S.me!;
  const u = me.user;
  const auto = (S.ui.autodeposit as boolean | undefined) ?? me.etransfer?.autodeposit ?? false;
  const signOut = () => { S.me = null; S.cache.clear(); S.ui = {}; S.drafts = {}; location.hash = "#/"; };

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

    h("form", { class: "card", onsubmit: (e: Event) => { e.preventDefault(); act(async () => {
      await api("PUT", "/api/me/etransfer", { handle: draft("etr", me.etransfer?.handle ?? ""), autodeposit: auto });
      clearDrafts("etr"); S.ui.autodeposit = undefined; await reloadMe();
    }, "Saved"); } },
      h("h3", null, "How friends pay you"),
      h("label", { class: "field", for: "etr" }, "Interac e-Transfer email or mobile number"),
      input("etr", { id: "etr", type: "text", inputmode: "email", autocapitalize: "none", spellcheck: "false", placeholder: "you@example.com" }, me.etransfer?.handle ?? ""),
      h("label", { class: "check small", style: "margin-top:8px" }, h("input", { type: "checkbox", checked: auto, onchange: (e: Event) => { S.ui.autodeposit = (e.target as HTMLInputElement).checked; } }), "Autodeposit is on (no security question needed)"),
      h("p", { class: "small muted" }, "When someone owes you, Stacks shows them this with the amount and a message ready to copy. Stacks never touches the money."),
      h("button", { class: "primary", type: "submit", disabled: S.busy }, "Save")),

    h("form", { class: "card", onsubmit: (e: Event) => { e.preventDefault(); act(async () => { await api("PATCH", "/api/me", { displayName: draft("dname", u.displayName) }); clearDrafts("dname"); await reloadMe(); }, "Name saved"); } },
      h("label", { class: "field", for: "dname" }, "Display name (what friends see)"),
      h("div", { class: "row nowrap" }, h("div", { class: "grow" }, input("dname", { id: "dname", maxlength: "40" }, u.displayName)), h("button", { type: "submit", disabled: S.busy }, "Save"))),

    h("div", { class: "card" }, h("h3", null, "Password"),
      S.ui.showPw ? h("form", { onsubmit: (e: Event) => { e.preventDefault(); act(async () => {
        const pw = validatePassword(draft("pwnext"), { username: u.username, email: u.email });
        if (!pw.ok) throw new Error(pw.message);
        await api("POST", "/api/me/password", { current: draft("pwcur"), next: draft("pwnext") });
        clearDrafts("pwcur", "pwnext"); S.ui.showPw = false;
      }, "Password changed. Other devices were logged out."); } },
        h("label", { class: "field", for: "pwcur" }, "Current password"), input("pwcur", { id: "pwcur", type: "password", autocomplete: "current-password" }),
        h("label", { class: "field", for: "pwnext" }, "New password"), input("pwnext", { id: "pwnext", type: "password", autocomplete: "new-password", minlength: "8" }),
        h("div", { class: "row", style: "margin-top:10px" }, h("button", { class: "primary", type: "submit", disabled: S.busy }, "Change password"), h("button", { type: "button", class: "ghost", onclick: () => { S.ui.showPw = false; render(); } }, "Cancel"))) :
        h("button", { onclick: () => { S.ui.showPw = true; render(); } }, "Change password")),

    h("div", { class: "card" }, h("h3", null, "Playing responsibly"),
      h("p", { class: "small" }, "Set a budget before you sit down and stop when it's gone. Never chase losses. If poker stops being fun, take a break."),
      h("p", { class: "small muted", style: "margin-bottom:0" }, "Need to talk to someone? ConnexOntario 1-866-531-2600 (Canada) or 1-800-GAMBLER (US). Free and confidential.")),

    h("div", { class: "grid2" },
      h("button", { disabled: S.busy, onclick: exportData }, "Download my data"),
      h("button", { disabled: S.busy, onclick: () => act(async () => { await api("POST", "/api/auth/logout"); signOut(); }) }, "Log out")),

    h("details", { class: "card", style: "margin-top:16px" }, h("summary", { class: "danger" }, "Delete account"),
      h("p", { class: "small muted" }, "Your name, email and progress are removed. Past games stay in your friends' history as \"Deleted player\" so their numbers still add up. This can't be undone."),
      h("label", { class: "field", for: "delpw" }, "Enter your password to confirm"), input("delpw", { id: "delpw", type: "password", autocomplete: "current-password" }),
      h("button", { class: "danger block", style: "margin-top:10px", disabled: S.busy, onclick: () => act(async () => { await api("DELETE", "/api/me", { password: draft("delpw") }); signOut(); }, "Your account was deleted") }, "Delete my account")),
  ];
}
