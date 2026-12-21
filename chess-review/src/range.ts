// Período das estatísticas: atalhos (7/30/90 dias, 1 ano, tudo), "começar a contar agora"
// e datas personalizadas. Guardado nos ajustes (vai junto para a conta).
import { lang, locale } from "./i18n";
import { saveSettings, settings, type StatsRange } from "./storage";

const L = (pt: string, en: string) => (lang() === "pt" ? pt : en);
const DAY = 86_400_000;

export function getRange(): StatsRange {
  return settings().statsRange ?? { mode: "all" };
}
export function setRange(r: StatsRange) {
  saveSettings({ statsRange: r });
}

/** Limites [de, até] em ms. */
export function rangeBounds(r = getRange()): { from: number; to: number } {
  const now = Date.now();
  switch (r.mode) {
    case "7":
    case "30":
    case "90":
    case "365":
      return { from: now - Number(r.mode) * DAY, to: Infinity };
    case "since":
      return { from: r.from ?? now, to: Infinity };
    case "custom":
      return { from: r.from ?? 0, to: r.to ?? Infinity };
    default:
      return { from: 0, to: Infinity };
  }
}

export function inRange(t: number, r = getRange()) {
  const b = rangeBounds(r);
  return t >= b.from && t <= b.to;
}

const fmtDate = (t: number, withTime = false) =>
  new Date(t).toLocaleString(locale(), withTime ? { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "short", year: "numeric" });

export function rangeLabel(r = getRange()): string {
  switch (r.mode) {
    case "7":
      return L("Últimos 7 dias", "Last 7 days");
    case "30":
      return L("Últimos 30 dias", "Last 30 days");
    case "90":
      return L("Últimos 90 dias", "Last 90 days");
    case "365":
      return L("Último ano", "Last year");
    case "since":
      return L(`Desde ${fmtDate(r.from ?? Date.now(), true)}`, `Since ${fmtDate(r.from ?? Date.now(), true)}`);
    case "custom":
      return `${r.from ? fmtDate(r.from) : "…"} – ${r.to ? fmtDate(r.to) : L("hoje", "today")}`;
    default:
      return L("Todo o período", "All time");
  }
}

const toInput = (t?: number) => {
  if (!t) return "";
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fromInput = (s: string, endOfDay = false) => {
  if (!s) return undefined;
  const [y, m, d] = s.split("-").map(Number);
  return endOfDay ? new Date(y, m - 1, d, 23, 59, 59, 999).getTime() : new Date(y, m - 1, d).getTime();
};

/** Botão com o período atual + painel para trocar. */
export function rangeControlHtml(): string {
  const r = getRange();
  const presets: [StatsRange["mode"], string][] = [["all", L("Tudo", "All")], ["7", L("7 dias", "7 days")], ["30", L("30 dias", "30 days")], ["90", L("90 dias", "90 days")], ["365", L("1 ano", "1 year")]];
  return `<div class="range">
    <button class="range-btn ${r.mode !== "all" ? "active" : ""}" type="button" aria-haspopup="true">📅 <span>${rangeLabel(r)}</span> ▾</button>
    <div class="range-pop hidden">
      <div class="range-sec">${L("Período", "Period")}</div>
      <div class="range-chips">${presets.map(([m, l]) => `<button type="button" data-mode="${m}" class="${r.mode === m ? "on" : ""}">${l}</button>`).join("")}</div>
      <div class="range-sec">${L("Contar do zero", "Start fresh")}</div>
      ${r.mode === "since"
        ? `<div class="range-since on"><b>⏱ ${L("Contando desde", "Counting since")} ${fmtDate(r.from!, true)}</b><span class="muted">${L("Só as partidas jogadas depois disso entram nas estatísticas.", "Only games played after that count.")}</span>
           <div class="row"><button type="button" class="btn small" data-act="restart">↻ ${L("Recomeçar agora", "Restart now")}</button><button type="button" class="btn small ghost" data-mode="all">${L("Voltar para tudo", "Back to all")}</button></div></div>`
        : `<button type="button" class="btn primary range-now" data-act="now">⏱ ${L("Começar a contar agora", "Start counting now")}</button>
           <span class="muted small">${L("Zera taxa de vitórias, resultados e variação de rating. Só partidas futuras vão contar. Suas partidas não são apagadas.", "Resets win rate, results and rating change. Only future games will count. Your games aren't deleted.")}</span>`}
      <div class="range-sec">${L("Datas personalizadas", "Custom dates")}</div>
      <div class="range-custom">
        <label>${L("De", "From")} <input type="date" data-in="from" value="${r.mode === "custom" ? toInput(r.from) : ""}"/></label>
        <label>${L("Até", "To")} <input type="date" data-in="to" value="${r.mode === "custom" ? toInput(r.to) : ""}"/></label>
        <button type="button" class="btn small" data-act="custom">${L("Aplicar", "Apply")}</button>
      </div>
    </div>
  </div>`;
}

/** Liga o controle; `onChange` é chamado depois de salvar o novo período. */
export function bindRangeControl(root: ParentNode, onChange: () => void) {
  const wrap = root.querySelector<HTMLElement>(".range");
  if (!wrap) return;
  const pop = wrap.querySelector<HTMLElement>(".range-pop")!;
  const btn = wrap.querySelector<HTMLButtonElement>(".range-btn")!;
  const close = (e: Event) => {
    if (!wrap.isConnected) return document.removeEventListener("pointerdown", close);
    if (!wrap.contains(e.target as Node)) {
      pop.classList.add("hidden");
      document.removeEventListener("pointerdown", close);
    }
  };
  btn.onclick = () => {
    const open = pop.classList.toggle("hidden") === false;
    if (open) document.addEventListener("pointerdown", close);
  };
  const apply = (r: StatsRange) => {
    setRange(r);
    pop.classList.add("hidden");
    onChange();
  };
  wrap.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) => (b.onclick = () => apply({ mode: b.dataset.mode as StatsRange["mode"] })));
  wrap.querySelectorAll<HTMLButtonElement>("[data-act=now], [data-act=restart]").forEach((b) => (b.onclick = () => apply({ mode: "since", from: Date.now() })));
  const custom = wrap.querySelector<HTMLButtonElement>("[data-act=custom]");
  if (custom)
    custom.onclick = () => {
      const from = fromInput(wrap.querySelector<HTMLInputElement>("[data-in=from]")!.value);
      const to = fromInput(wrap.querySelector<HTMLInputElement>("[data-in=to]")!.value, true);
      if (!from && !to) return;
      apply({ mode: "custom", from, to: from && to && to < from ? undefined : to });
    };
}
