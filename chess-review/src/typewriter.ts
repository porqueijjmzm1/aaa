// Efeito de máquina de escrever nas falas do treinador.
// Se a fala começar logo depois (voz ligada), o texto acompanha a voz; senão, digita em ritmo fixo.
import { onSpeech, speechSeqNow } from "./voice";

const CPS = 55; // caracteres por segundo sem voz
const WAIT_VOICE_MS = 1800; // sem nenhum progresso da voz nesse tempo: digita sozinho

const running = new WeakMap<HTMLElement, () => void>();

function reduced() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Mostra `html` em `el` letra por letra. Devolve uma função que encerra (mostrando tudo). */
export function typeHtml(el: HTMLElement, html: string): () => void {
  running.get(el)?.();
  el.innerHTML = html;
  if (reduced()) return () => undefined;

  const nodes: { node: Text; full: string }[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push({ node: n as Text, full: (n as Text).data });
  const total = nodes.reduce((a, x) => a + x.full.length, 0);
  if (!total) return () => undefined;

  let shown = -1;
  const render = (count: number) => {
    count = Math.max(0, Math.min(total, Math.round(count)));
    if (count <= shown) return;
    shown = count;
    let left = count;
    for (const x of nodes) {
      const k = Math.min(left, x.full.length);
      const txt = x.full.slice(0, k);
      if (x.node.data !== txt) x.node.data = txt;
      left -= k;
    }
    el.classList.toggle("typing", count < total);
  };
  render(0);

  let raf = 0;
  let timer = 0;
  let unsub: (() => void) | null = null;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    unsub?.();
    render(total);
    el.classList.remove("typing");
    if (running.get(el) === finish) running.delete(el);
  };
  running.set(el, finish);

  const fixed = (cps = CPS) => {
    if (done) return;
    unsub?.();
    unsub = null;
    const from = Math.max(0, shown);
    const t0 = performance.now();
    const step = () => {
      if (done) return;
      if (!el.isConnected) return finish();
      render(from + ((performance.now() - t0) / 1000) * cps);
      if (shown >= total) finish();
      else raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };

  // a fala é disparada logo depois de mostrar o texto (no mesmo ciclo)
  const seq0 = speechSeqNow();
  timer = window.setTimeout(() => {
    if (done) return;
    const seq = speechSeqNow();
    if (seq === seq0) return fixed();
    let last = performance.now();
    // a voz parou sem avisar (interrompida): termina de digitar sozinho
    const watch = window.setInterval(() => {
      if (done || !unsub) return clearInterval(watch);
      if (performance.now() - last > 2500) {
        clearInterval(watch);
        fixed();
      }
    }, 500);
    unsub = onSpeech((e) => {
      if (e.seq !== seq) {
        if (e.kind === "start") finish(); // outra fala começou
        return;
      }
      if (!el.isConnected) return finish();
      if (e.kind === "progress") {
        last = performance.now();
        render(e.frac * total);
      } else if (e.kind === "end") {
        // a voz acabou (ou falhou) antes do texto: termina de digitar sozinho
        if (shown >= total) finish();
        else fixed(shown > total / 2 ? CPS * 2 : CPS);
      }
    });
    last = performance.now() + WAIT_VOICE_MS - 2500; // a voz tem WAIT_VOICE_MS para começar
  }, 0);

  return finish;
}

/** Atalho para texto simples. */
export function typeText(el: HTMLElement, text: string) {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return typeHtml(el, esc);
}
