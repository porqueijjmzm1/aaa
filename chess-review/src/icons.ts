// Ícones de classificação de lances: círculos com brilho, borda escura e símbolo branco.
import type { MoveClass } from "./storage";

const COLORS: Record<MoveClass, [string, string]> = {
  // [cor clara (topo), cor base]
  brilliant: ["#5fe0c4", "#1fae93"],
  great: ["#a9c7dd", "#6f9bbd"],
  best: ["#a8d66e", "#6ea83a"],
  excellent: ["#a8d66e", "#6ea83a"],
  good: ["#a8d66e", "#77ad3f"],
  book: ["#ecc3a6", "#c98f6c"],
  forced: ["#c4c4c4", "#8d8d8d"],
  inaccuracy: ["#ffd75a", "#efb21a"],
  mistake: ["#ffbf94", "#ec8a54"],
  miss: ["#ff7a6e", "#d9342b"],
  blunder: ["#ff7a6e", "#d9342b"],
};

const TXT = (s: string, size = 21) =>
  `<text x="20" y="21.5" text-anchor="middle" dominant-baseline="central" font-family="Arial Black,Arial,Helvetica,sans-serif" font-weight="900" font-size="${size}" fill="#fff" stroke="rgba(0,0,0,.18)" stroke-width="1" paint-order="stroke" letter-spacing="-1">${s}</text>`;

const GLYPH: Record<MoveClass, string> = {
  brilliant: TXT("!!"),
  great: TXT("!"),
  inaccuracy: TXT("?!", 19),
  mistake: TXT("?"),
  blunder: TXT("??", 19),
  best: `<path d="M20 8.5l3.5 7.3 8 1.1-5.8 5.6 1.4 7.9L20 26.6l-7.1 3.8 1.4-7.9-5.8-5.6 8-1.1z" fill="#fff"/>`,
  excellent: `<path d="M12 18.5h3.6v11.8H12zM17.2 30.3V18.6l4.3-7.5c.4-.7 1.4-.9 2-.3.6.5.8 1.3.6 2l-1.3 4.6h6.6c1.3 0 2.2 1.2 1.9 2.5l-2 8.5c-.2 1.1-1.2 1.9-2.3 1.9z" fill="#fff"/>`,
  good: `<path d="M11.5 20.5l5.7 5.7 11.6-12" fill="none" stroke="#fff" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  miss: `<path d="M13.5 13.5l13 13M26.5 13.5l-13 13" stroke="#fff" stroke-width="4.8" stroke-linecap="round"/>`,
  book: `<path d="M20 14.5c-2.5-1.8-5.8-2.4-9-2v15.2c3.2-.4 6.5.2 9 2 2.5-1.8 5.8-2.4 9-2V12.5c-3.2-.4-6.5.2-9 2z" fill="#fff"/><path d="M20 14.5v15.2" stroke="${"#c98f6c"}" stroke-width="1.4"/>`,
  forced: `<path d="M11 20h15M21 14l6 6-6 6" fill="none" stroke="#fff" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>`,
};

/** Sprite com todos os ícones (inserido uma vez no documento). */
export function installIconSprite() {
  if (document.getElementById("ci-sprite")) return;
  const defs = (Object.keys(COLORS) as MoveClass[])
    .map((c) => {
      const [hi, base] = COLORS[c];
      return `
      <radialGradient id="ci-g-${c}" cx="50%" cy="30%" r="75%"><stop offset="0" stop-color="${hi}"/><stop offset=".75" stop-color="${base}"/><stop offset="1" stop-color="${base}"/></radialGradient>
      <symbol id="ci-${c}" viewBox="0 0 40 40">
        <circle cx="20" cy="20" r="19" fill="#2b2b2b"/>
        <circle cx="20" cy="20" r="17.2" fill="#f4f4f4"/>
        <circle cx="20" cy="20" r="15.6" fill="url(#ci-g-${c})"/>
        <ellipse cx="20" cy="12.5" rx="11" ry="6" fill="#fff" opacity=".18"/>
        ${GLYPH[c]}
      </symbol>`;
    })
    .join("");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.id = "ci-sprite";
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("style", "position:absolute;width:0;height:0;overflow:hidden");
  svg.innerHTML = `<defs>${defs}</defs>`;
  document.body.prepend(svg);
}

export function clsIcon(c: MoveClass, extra = ""): string {
  return `<svg class="ci ${extra}" viewBox="0 0 40 40" aria-hidden="true"><use href="#ci-${c}"/></svg>`;
}
