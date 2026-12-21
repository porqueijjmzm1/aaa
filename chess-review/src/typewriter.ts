// Efeito de máquina de escrever nas falas do treinador.
// O texto já ocupa o espaço final (nada pula); as letras aparecem com um leve esmaecer e o cursor
// desliza de forma contínua. Com a voz ligada o texto acompanha a fala; senão, digita em ritmo fixo.
import { onSpeech, speechSeqNow } from "./voice";

const CPS = 85; // caracteres por segundo sem voz
const WAIT_VOICE_MS = 1800; // sem nenhum progresso da voz nesse tempo: digita sozinho
const FADE = 1.6; // largura do esmaecer (em letras), atrás do cursor

const running = new WeakMap<HTMLElement, () => void>();

function reduced() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Mostra `html` em `el` letra por letra. Devolve uma função que encerra (mostrando tudo). */
export function typeHtml(el: HTMLElement, html: string): () => void {
  running.get(el)?.();
  el.innerHTML = html;
  if (reduced()) return () => undefined;

  // cada letra num <span> (o layout final já fica pronto)
  const chars: HTMLSpanElement[] = [];
  const texts: Text[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
  for (const tn of texts) {
    const frag = document.createDocumentFragment();
    for (const ch of Array.from(tn.data)) {
      const s = document.createElement("span");
      s.className = "tw-c";
      s.textContent = ch;
      frag.appendChild(s);
      chars.push(s);
    }
    tn.replaceWith(frag);
  }
  const total = chars.length;
  if (!total) return () => undefined;

  const caret = document.createElement("i");
  caret.className = "tw-caret";
  el.classList.add("tw");
  el.appendChild(caret);

  // posições das letras (relativas ao elemento)
  let boxes: { x: number; y: number; w: number; h: number }[] = [];
  const measure = () => {
    const base = el.getBoundingClientRect();
    boxes = chars.map((c) => {
      const r = c.getBoundingClientRect();
      return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
    });
  };
  measure();

  let target = 0; // até onde a fonte (voz ou relógio) já chegou
  let pos = 0; // posição exibida (contínua)
  let painted = 0; // letras com opacidade aplicada até aqui
  let raf = 0;
  let timer = 0;
  let last = performance.now();
  let unsub: (() => void) | null = null;
  let done = false;
  let clock: { from: number; t0: number; cps: number } | null = null;

  const paint = () => {
    // opacidade: a letra surge enquanto o cursor passa por ela e termina de acender logo atrás dele
    const upto = Math.min(total, Math.ceil(pos + 1));
    for (let i = 0; i < Math.max(upto, painted); i++) {
      const o = i >= upto ? 0 : Math.max(0, Math.min(1, (pos - i + 0.3) / FADE));
      const v = o >= 0.995 ? "" : o.toFixed(3);
      if (chars[i].style.opacity !== v) chars[i].style.opacity = v;
    }
    painted = upto;
    // cursor: desliza dentro da letra atual (e só salta na quebra de linha)
    const i = Math.min(total - 1, Math.floor(pos));
    const b = boxes[i];
    if (!b) return;
    const frac = pos >= total ? 1 : pos - i;
    caret.style.transform = `translate(${(b.x + b.w * frac).toFixed(2)}px, ${b.y.toFixed(2)}px)`;
    caret.style.height = `${b.h}px`;
  };

  function finish() {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    unsub?.();
    window.removeEventListener("resize", measure);
    for (const c of chars) c.style.opacity = "";
    caret.remove();
    el.classList.remove("tw");
    if (running.get(el) === finish) running.delete(el);
  }

  const frame = (now: number) => {
    if (done) return;
    if (!el.isConnected) return finish();
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (clock) target = clock.from + ((now - clock.t0) / 1000) * clock.cps;
    target = Math.min(total, target);
    // segue o alvo suavemente: sem saltos, mas sem ficar muito atrás
    const gap = target - pos;
    if (gap > 0) pos += Math.min(gap, Math.max(gap * (1 - Math.exp(-dt * 14)), dt * 25));
    paint();
    if (pos >= total - 0.001) return finish();
    raf = requestAnimationFrame(frame);
  };

  running.set(el, finish);
  window.addEventListener("resize", measure);
  for (const c of chars) c.style.opacity = "0";
  painted = total;
  paint();
  raf = requestAnimationFrame((t) => {
    last = t;
    frame(t);
  });

  const fixed = (cps = CPS) => {
    if (done) return;
    unsub?.();
    unsub = null;
    clock = { from: Math.max(target, pos), t0: performance.now(), cps };
  };

  // a fala é disparada logo depois de mostrar o texto (no mesmo ciclo)
  const seq0 = speechSeqNow();
  timer = window.setTimeout(() => {
    if (done) return;
    const seq = speechSeqNow();
    if (seq === seq0) return fixed();
    let lastEvt = performance.now() + WAIT_VOICE_MS - 2500; // a voz tem WAIT_VOICE_MS para começar
    // a voz parou sem avisar (interrompida): termina de digitar sozinho
    const watch = window.setInterval(() => {
      if (done || !unsub) return clearInterval(watch);
      if (performance.now() - lastEvt > 2500) {
        clearInterval(watch);
        fixed();
      }
    }, 400);
    unsub = onSpeech((e) => {
      if (e.seq !== seq) {
        if (e.kind === "start") finish(); // outra fala começou
        return;
      }
      if (e.kind === "progress") {
        lastEvt = performance.now();
        target = Math.max(target, e.frac * total);
      } else if (e.kind === "end") {
        // a voz acabou (ou falhou) antes do texto: termina de digitar sozinho
        fixed(target > total / 2 ? CPS * 2 : CPS);
      }
    });
  }, 0);

  return finish;
}

/** Atalho para texto simples. */
export function typeText(el: HTMLElement, text: string) {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return typeHtml(el, esc);
}
