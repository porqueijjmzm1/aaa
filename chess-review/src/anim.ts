// Animações de entrada reutilizáveis: elementos que aparecem ao rolar, números que contam,
// barras que enchem, anéis de progresso e linhas de gráfico que se desenham.
// Respeita "reduzir movimento" do sistema.

const reduce = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function countUp(el: HTMLElement) {
  const target = Number(el.dataset.count);
  const dec = Number(el.dataset.dec ?? 0);
  const suffix = el.dataset.suffix ?? "";
  if (!Number.isFinite(target)) return;
  const fmt = (x: number) => x.toLocaleString(document.documentElement.lang || "pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: false }) + suffix;
  if (reduce()) {
    el.textContent = fmt(target);
    return;
  }
  const dur = Math.min(1600, 600 + Math.abs(target) * 2);
  const start = performance.now();
  const from = Number(el.dataset.from ?? 0);
  const step = (now: number) => {
    const k = Math.min(1, (now - start) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(from + (target - from) * e);
    if (k < 1 && el.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function play(el: HTMLElement) {
  el.classList.add("in");
  el.querySelectorAll<HTMLElement>("[data-count]").forEach(countUp);
  if (el.dataset.count) countUp(el);
  // barras: largura guardada em data-w
  el.querySelectorAll<HTMLElement>("[data-w]").forEach((b, i) => {
    b.style.transitionDelay = `${i * 60}ms`;
    requestAnimationFrame(() => (b.style.width = b.dataset.w!));
  });
  // anéis: data-p de 0 a 1
  el.querySelectorAll<SVGCircleElement>("circle[data-p]").forEach((c) => {
    const r = Number(c.getAttribute("r"));
    const len = 2 * Math.PI * r;
    c.style.strokeDasharray = `${len}`;
    requestAnimationFrame(() => (c.style.strokeDashoffset = `${len * (1 - Number(c.dataset.p))}`));
  });
  // linhas: desenham-se
  el.querySelectorAll<SVGPathElement>("path.draw").forEach((p) => {
    const len = p.getTotalLength?.() ?? 1000;
    p.style.strokeDasharray = `${len}`;
    p.style.strokeDashoffset = `${len}`;
    p.getBoundingClientRect();
    p.style.transition = "stroke-dashoffset 1.4s cubic-bezier(.4,.1,.2,1)";
    requestAnimationFrame(() => (p.style.strokeDashoffset = "0"));
  });
}

/** Prepara as animações dentro de `root`. Elementos `.reveal` animam quando entram na tela. */
export function animate(root: ParentNode) {
  // estado inicial dos anéis (vazios)
  root.querySelectorAll<SVGCircleElement>("circle[data-p]").forEach((c) => {
    const len = 2 * Math.PI * Number(c.getAttribute("r"));
    c.style.strokeDasharray = `${len}`;
    c.style.strokeDashoffset = `${len}`;
  });
  const items = [...root.querySelectorAll<HTMLElement>(".reveal")];
  if (reduce() || !("IntersectionObserver" in window)) {
    items.forEach(play);
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        play(e.target as HTMLElement);
      }
    },
    { threshold: 0.15, rootMargin: "0px 0px -40px 0px" },
  );
  items.forEach((el, i) => {
    el.style.setProperty("--d", `${(Number(el.dataset.delay ?? i % 6)) * 70}ms`);
    io.observe(el);
  });
}
