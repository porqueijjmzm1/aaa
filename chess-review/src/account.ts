// Página da conta (opcional) e o chip de status da nuvem na barra lateral.
import { cloudAvailable, cloudState, onCloud, resetPassword, signIn, signInGoogle, signOutCloud, signUp, syncNow, type CloudState } from "./cloud";
import { lang } from "./i18n";
import { getPuzzles, reviewIds, getUser } from "./storage";
import { isDone } from "./srs";

const L = (pt: string, en: string) => (lang() === "pt" ? pt : en);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function statusText(s: CloudState) {
  switch (s.status) {
    case "loading":
      return L("Conectando…", "Connecting…");
    case "syncing":
      return L("Sincronizando…", "Syncing…");
    case "synced":
      return L("Tudo salvo na nuvem", "Everything saved to the cloud");
    case "error":
      return s.error ?? L("Erro ao sincronizar", "Sync error");
    default:
      return L("Entrar / criar conta", "Sign in / sign up");
  }
}

/** Chip da barra lateral. */
export function accountChipHtml() {
  if (!cloudAvailable()) return "";
  const s = cloudState();
  const on = s.status === "synced" || s.status === "syncing" || s.status === "error" || s.status === "loading";
  return `<a class="cloud-chip ${s.status}" id="cloudChip" href="#/account">
    <span class="cloud-ico">${s.status === "syncing" || s.status === "loading" ? `<span class="spinner"></span>` : s.status === "error" ? "⚠" : "☁"}</span>
    <span class="cloud-txt">${on && s.email ? esc(s.email) : L("Entrar", "Sign in")}<small>${on ? statusText(s) : L("Salve seu progresso", "Save your progress")}</small></span>
  </a>`;
}

onCloud(() => {
  const chip = document.getElementById("cloudChip");
  if (chip) chip.outerHTML = accountChipHtml();
  const v = document.getElementById("accountView");
  if (v) accountView(v.parentElement as HTMLElement);
});

let mode: "in" | "up" = "in";
let note = "";

export function accountView(v: HTMLElement) {
  if (!cloudAvailable()) {
    v.innerHTML = `<section class="account" id="accountView"><div class="acc-card"><h1>${L("Conta", "Account")}</h1>
      <p class="muted">${L("As contas ainda não foram ativadas neste site. Seu progresso continua salvo neste navegador.", "Accounts aren't enabled on this site yet. Your progress stays saved in this browser.")}</p></div></section>`;
    return;
  }
  const s = cloudState();
  if (s.status === "signedout" || s.status === "off") return signedOut(v);
  const puzzles = getPuzzles();
  const done = puzzles.filter(isDone).length;
  const when = s.lastSync ? new Date(s.lastSync).toLocaleTimeString(lang() === "pt" ? "pt-BR" : "en-US", { hour: "2-digit", minute: "2-digit" }) : "—";
  v.innerHTML = `
    <section class="account" id="accountView">
      <div class="acc-card">
        <div class="acc-head">
          <span class="acc-avatar">${esc((s.name || s.email || "?")[0].toUpperCase())}</span>
          <div><h1>${esc(s.name || s.email || "")}</h1><p class="muted">${s.name ? esc(s.email ?? "") : L("Conta conectada", "Signed in")}</p></div>
        </div>
        <div class="acc-status ${s.status}">${s.status === "syncing" || s.status === "loading" ? `<span class="spinner"></span>` : s.status === "error" ? "⚠" : "✓"} ${statusText(s)} ${s.status === "synced" ? `<span class="muted">· ${L("às", "at")} ${when}</span>` : ""}</div>
        <div class="acc-grid">
          <div><b>${esc(getUser() || "—")}</b><span>Chess.com</span></div>
          <div><b>${done}</b><span>${L("exercícios resolvidos", "puzzles solved")}</span></div>
          <div><b>${puzzles.length - done}</b><span>${L("a resolver", "to solve")}</span></div>
          <div><b>${reviewIds().length}</b><span>${L("revisões salvas", "saved reviews")}</span></div>
        </div>
        <p class="muted small">${L("Tudo isso fica salvo na sua conta. Entre em outro aparelho com o mesmo login e continue de onde parou.", "All of this is saved to your account. Sign in on another device to pick up where you left off.")}</p>
        <div class="row">
          <button class="btn" id="syncNow">⟳ ${L("Sincronizar agora", "Sync now")}</button>
          <button class="btn ghost" id="signOut">${L("Sair da conta", "Sign out")}</button>
        </div>
      </div>
    </section>`;
  v.querySelector<HTMLButtonElement>("#syncNow")!.onclick = () => void syncNow().catch(() => undefined);
  v.querySelector<HTMLButtonElement>("#signOut")!.onclick = () => void signOutCloud();
}

function signedOut(v: HTMLElement) {
  v.innerHTML = `
    <section class="account" id="accountView">
      <div class="acc-card">
        <h1>${mode === "in" ? L("Entrar na conta", "Sign in") : L("Criar conta", "Create account")}</h1>
        <p class="muted">${L("A conta é opcional. Ela guarda na nuvem os exercícios que você já resolveu, suas revisões, ajustes e sequência, para usar em qualquer aparelho.", "Accounts are optional. Yours keeps your solved puzzles, reviews, settings and streak in the cloud, on any device.")}</p>
        <div class="tabs acc-tabs">
          <a href="#/account" data-m="in" class="${mode === "in" ? "on" : ""}">${L("Entrar", "Sign in")}</a>
          <a href="#/account" data-m="up" class="${mode === "up" ? "on" : ""}">${L("Criar conta", "Sign up")}</a>
        </div>
        <button class="btn big google" id="google"><svg viewBox="0 0 48 48" width="20" height="20"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.6 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2A12 12 0 0 1 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg> ${L("Continuar com Google", "Continue with Google")}</button>
        <div class="or"><span>${L("ou com e-mail", "or with email")}</span></div>
        <form id="accForm" class="acc-form">
          <input id="email" type="email" autocomplete="email" placeholder="${L("seu e-mail", "your email")}" required />
          <input id="pw" type="password" autocomplete="${mode === "in" ? "current-password" : "new-password"}" placeholder="${mode === "in" ? L("senha", "password") : L("crie uma senha (mín. 6)", "create a password (6+)")}" required minlength="6" />
          <button class="btn primary big" type="submit">${mode === "in" ? L("Entrar", "Sign in") : L("Criar conta", "Create account")}</button>
        </form>
        ${mode === "in" ? `<a href="#/account" class="small" id="forgot">${L("Esqueci minha senha", "Forgot password")}</a>` : ""}
        <p class="acc-note ${note.startsWith("✓") ? "ok" : note ? "err" : ""}" id="accNote">${esc(note)}</p>
      </div>
    </section>`;
  const setNote = (n: string) => {
    note = n;
    const el = v.querySelector("#accNote");
    if (el) {
      el.textContent = n;
      el.className = `acc-note ${n.startsWith("✓") ? "ok" : n ? "err" : ""}`;
    }
  };
  v.querySelectorAll<HTMLAnchorElement>("[data-m]").forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      mode = a.dataset.m as "in" | "up";
      note = "";
      signedOut(v);
    };
  });
  const busy = (on: boolean) => v.querySelectorAll<HTMLButtonElement>("button").forEach((b) => (b.disabled = on));
  v.querySelector<HTMLButtonElement>("#google")!.onclick = async () => {
    busy(true);
    setNote("");
    try {
      await signInGoogle();
      note = "";
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      busy(false);
    }
  };
  v.querySelector<HTMLFormElement>("#accForm")!.onsubmit = async (e) => {
    e.preventDefault();
    const email = v.querySelector<HTMLInputElement>("#email")!.value;
    const pw = v.querySelector<HTMLInputElement>("#pw")!.value;
    busy(true);
    setNote("");
    try {
      await (mode === "in" ? signIn(email, pw) : signUp(email, pw));
      note = "";
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      busy(false);
    }
  };
  const forgot = v.querySelector<HTMLAnchorElement>("#forgot");
  if (forgot)
    forgot.onclick = async (e) => {
      e.preventDefault();
      const email = v.querySelector<HTMLInputElement>("#email")!.value;
      if (!email) return setNote(L("Digite seu e-mail acima primeiro.", "Type your email above first."));
      try {
        await resetPassword(email);
        setNote(L("✓ Enviamos um link para redefinir a senha.", "✓ We sent a password reset link."));
      } catch (err) {
        setNote((err as Error).message);
      }
    };
}
