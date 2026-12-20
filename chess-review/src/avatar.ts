// Avatar animado do treinador (personagem original em SVG): pisca, fala em sincronia com a voz e muda de humor.

export type Mood = "neutral" | "happy" | "wow" | "sad" | "think";

let uid = 0;

export function coachAvatar(extraClass = ""): string {
  const id = `cf${++uid}`;
  return `
<svg class="coach-face mood-neutral ${extraClass}" viewBox="0 0 200 200" role="img" aria-label="Treinador">
  <defs>
    <clipPath id="${id}c"><circle cx="100" cy="100" r="100"/></clipPath>
    <radialGradient id="${id}bg" cx="50%" cy="35%" r="75%"><stop offset="0" stop-color="#9bd162"/><stop offset="1" stop-color="#4f8a2c"/></radialGradient>
    <linearGradient id="${id}sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6c99c"/><stop offset="1" stop-color="#e8ad7d"/></linearGradient>
  </defs>
  <g clip-path="url(#${id}c)">
    <circle cx="100" cy="100" r="100" fill="url(#${id}bg)"/>
    <g class="sparkles">
      <path d="M30 40 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4z" fill="#fff6b0"/>
      <path d="M168 54 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" fill="#fff6b0"/>
      <path d="M160 150 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" fill="#fff6b0"/>
    </g>
    <g class="body">
      <path d="M22 205 C26 160 62 146 100 146 C138 146 174 160 178 205 Z" fill="#2c3e57"/>
      <path d="M100 146 L84 147 L100 176 L116 147 Z" fill="#e9eef3"/>
      <path d="M100 160 l-5 6 5 30 5 -30z" fill="#d6453a"/>
      <path d="M84 147 L76 160 L100 176Z M116 147 L124 160 L100 176Z" fill="#1f2d40"/>
      <rect x="88" y="124" width="24" height="26" rx="9" fill="#e3a676"/>
    </g>
    <g class="head">
      <circle cx="57" cy="100" r="11" fill="#eab183"/><circle cx="143" cy="100" r="11" fill="#eab183"/>
      <ellipse cx="100" cy="96" rx="43" ry="49" fill="url(#${id}sk)"/>
      <path d="M58 98 C58 140 82 150 100 150 C118 150 142 140 142 98 C138 122 124 134 100 134 C76 134 62 122 58 98Z" fill="#5b3a22"/>
      <path d="M54 96 C48 52 76 36 104 38 C134 40 154 60 146 98 C142 78 132 66 114 64 C100 70 82 70 66 64 C60 74 56 84 54 96Z" fill="#4a2c18"/>
      <path d="M66 64 C74 44 104 34 124 46 C112 44 96 50 90 58Z" fill="#5e3a20"/>
      <ellipse class="blush" cx="72" cy="112" rx="9" ry="5" fill="#ff8a7a" opacity=".28"/>
      <ellipse class="blush" cx="128" cy="112" rx="9" ry="5" fill="#ff8a7a" opacity=".28"/>
      <g class="eyes">
        <ellipse cx="81" cy="92" rx="9" ry="8" fill="#fff"/><ellipse cx="119" cy="92" rx="9" ry="8" fill="#fff"/>
        <g class="pupils"><circle cx="82" cy="93" r="5" fill="#2b1a0e"/><circle cx="120" cy="93" r="5" fill="#2b1a0e"/>
        <circle cx="84" cy="91" r="1.6" fill="#fff"/><circle cx="122" cy="91" r="1.6" fill="#fff"/></g>
      </g>
      <path class="brow brow-l" d="M69 77 Q80 70 92 76" stroke="#3a2212" stroke-width="5.5" fill="none" stroke-linecap="round"/>
      <path class="brow brow-r" d="M108 76 Q120 70 131 77" stroke="#3a2212" stroke-width="5.5" fill="none" stroke-linecap="round"/>
      <path d="M100 94 Q95 108 99 110 Q103 111 107 108" stroke="#c98a5c" stroke-width="3" fill="none" stroke-linecap="round"/>
      <g class="mouth" transform="translate(100 123)">
        <g class="open"><ellipse rx="12" ry="9" fill="#5a1b1b"/><ellipse cy="5" rx="7" ry="3.5" fill="#d9636a"/><rect x="-9" y="-9" width="18" height="4" rx="2" fill="#fff"/></g>
        <path class="smile" d="M-13 -2 Q0 9 13 -2" stroke="#6b2d1f" stroke-width="3.5" fill="none" stroke-linecap="round"/>
        <path class="frown" d="M-11 5 Q0 -3 11 5" stroke="#6b2d1f" stroke-width="3.5" fill="none" stroke-linecap="round"/>
      </g>
      <path d="M82 116 C90 110 110 110 118 116 C110 114 90 114 82 116Z" fill="#5b3a22"/>
    </g>
  </g>
</svg>`;
}

/** Muda a expressão de todos os avatares na tela. */
export function setMood(mood: Mood) {
  document.querySelectorAll<SVGElement>(".coach-face").forEach((el) => {
    el.classList.remove("mood-neutral", "mood-happy", "mood-wow", "mood-sad", "mood-think", "react");
    el.classList.add(`mood-${mood}`);
    // reinicia a animação de reação
    void (el as unknown as HTMLElement).getBoundingClientRect();
    if (mood !== "neutral" && mood !== "think") el.classList.add("react");
  });
}

// Sincronia labial: o nível vem do áudio da voz (evento "coach-voice").
window.addEventListener("coach-voice", (e) => {
  const { level, speaking } = (e as CustomEvent<{ level: number; speaking: boolean }>).detail;
  document.querySelectorAll<SVGElement>(".coach-face").forEach((el) => {
    el.style.setProperty("--m", speaking ? (0.15 + level * 1.1).toFixed(2) : "0");
    el.classList.toggle("talking", speaking);
  });
});

// Os olhos acompanham o mouse de leve.
window.addEventListener("pointermove", (e) => {
  document.querySelectorAll<SVGElement>(".coach-face .pupils").forEach((p) => {
    const r = (p.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const dx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / 400));
    const dy = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / 400));
    p.setAttribute("transform", `translate(${(dx * 3).toFixed(1)} ${(dy * 2).toFixed(1)})`);
  });
});
