// Explica, em linguagem de treinador, o que um lance faz: desenvolve, ocupa o centro,
// roca, ataca, crava, ameaça mate, deixa peça pendurada… (sem motor: só a posição).
import { Chess, type Move, type Square } from "chess.js";
import { lang } from "./i18n";

const V: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const L = (pt: string, en: string) => (lang() === "pt" ? pt : en);

const NAMES_PT: Record<string, [string, string]> = { p: ["peão", "o"], n: ["cavalo", "o"], b: ["bispo", "o"], r: ["torre", "a"], q: ["dama", "a"], k: ["rei", "o"] };
const NAMES_EN: Record<string, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
/** "o cavalo" / "a torre" / "the knight" */
function the(t: string) {
  if (lang() !== "pt") return `the ${NAMES_EN[t]}`;
  const [n, a] = NAMES_PT[t];
  return `${a} ${n}`;
}
const PLURAL_PT: Record<string, string> = { p: "peões", n: "cavalos", b: "bispos", r: "torres", q: "damas", k: "reis" };
function name(t: string) {
  return lang() === "pt" ? NAMES_PT[t][0] : NAMES_EN[t];
}
/** "o cavalo de f6" */
function theOn(t: string, sq: string) {
  return L(`${the(t)} de ${sq}`, `${the(t)} on ${sq}`);
}

type Color = "w" | "b";
const other = (c: Color): Color => (c === "w" ? "b" : "w");

function squaresOf(c: Chess, color: Color) {
  const out: { sq: Square; type: string }[] = [];
  for (const row of c.board()) for (const p of row) if (p && p.color === color) out.push({ sq: p.square, type: p.type });
  return out;
}

/** Peça "pendurada": atacada e sem defesa, ou atacada por algo mais barato. */
function isHanging(c: Chess, sq: Square, color: Color) {
  const p = c.get(sq);
  if (!p || p.type === "k") return false;
  const att = c.attackers(sq, other(color));
  if (!att.length) return false;
  const cheapest = Math.min(...att.map((a) => V[c.get(a)!.type]));
  return !c.isAttacked(sq, color) || cheapest < V[p.type];
}

/** Inimigos atacados pela peça em `from`. */
function targetsOf(c: Chess, from: Square, color: Color) {
  return squaresOf(c, other(color)).filter((t) => c.attackers(t.sq, color).includes(from));
}

const DIRS: Record<string, [number, number][]> = {
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  q: [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]],
};
function sqName(f: number, r: number) {
  return (String.fromCharCode(97 + f) + (r + 1)) as Square;
}

/** Cravada: a peça (bispo/torre/dama) em `from` crava uma peça inimiga contra o rei ou algo mais valioso. */
function pinOf(c: Chess, from: Square, color: Color): { pinned: { sq: Square; type: string }; behind: string } | null {
  const p = c.get(from);
  if (!p || !DIRS[p.type]) return null;
  const f0 = from.charCodeAt(0) - 97, r0 = Number(from[1]) - 1;
  for (const [df, dr] of DIRS[p.type]) {
    let first: { sq: Square; type: string } | null = null;
    for (let f = f0 + df, r = r0 + dr; f >= 0 && f < 8 && r >= 0 && r < 8; f += df, r += dr) {
      const sq = sqName(f, r);
      const q = c.get(sq);
      if (!q) continue;
      if (q.color === color) break;
      if (!first) {
        if (q.type === "k" || q.type === "p") break; // cravar peão raramente é o ponto do lance
        first = { sq, type: q.type };
        continue;
      }
      if (q.type === "k" || (V[q.type] > V[first.type] && q.type !== "p")) return { pinned: first, behind: q.type };
      break;
    }
  }
  return null;
}

/** Existe mate em 1 para `color` nesta posição (como se fosse a vez dela)? */
function mateThreat(fen: string, color: Color): string | null {
  const parts = fen.split(" ");
  parts[1] = color;
  parts[3] = "-";
  let c: Chess;
  try {
    c = new Chess(parts.join(" "), { skipValidation: true });
  } catch {
    return null;
  }
  if (c.isCheck()) return null;
  for (const m of c.moves({ verbose: true })) {
    c.move(m);
    const mate = c.isCheckmate();
    c.undo();
    if (mate) return m.san;
  }
  return null;
}

function isPassed(c: Chess, sq: Square, color: Color) {
  const f = sq.charCodeAt(0) - 97, r = Number(sq[1]) - 1;
  const dir = color === "w" ? 1 : -1;
  for (let ff = f - 1; ff <= f + 1; ff++) {
    if (ff < 0 || ff > 7) continue;
    for (let rr = r + dir; rr >= 0 && rr < 8; rr += dir) {
      const q = c.get(sqName(ff, rr));
      if (q && q.type === "p" && q.color !== color) return false;
    }
  }
  return true;
}

function fileState(c: Chess, file: string, color: Color): "open" | "semi" | null {
  let mine = false, theirs = false;
  for (let r = 1; r <= 8; r++) {
    const q = c.get(`${file}${r}` as Square);
    if (q?.type === "p") q.color === color ? (mine = true) : (theirs = true);
  }
  if (!mine && !theirs) return "open";
  if (!mine) return "semi";
  return null;
}

const HOME: Record<string, string[]> = { wn: ["b1", "g1"], wb: ["c1", "f1"], bn: ["b8", "g8"], bb: ["c8", "f8"] };
const KING_AREA = (c: Chess, color: Color) => {
  const k = squaresOf(c, color).find((p) => p.type === "k")!.sq;
  const f = k.charCodeAt(0) - 97, r = Number(k[1]) - 1;
  const out: Square[] = [];
  for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) if (f + df >= 0 && f + df < 8 && r + dr >= 0 && r + dr < 8) out.push(sqName(f + df, r + dr));
  return out;
};

export interface ExplainOpts {
  ply: number;
  prev?: { to: string; captured: boolean };
  /** inclui avisos de peça pendurada (para lances ruins) */
  warn?: boolean;
  /** só o essencial (sem observações finais) */
  short?: boolean;
}

/** Uma ou duas frases explicando o lance (sem o SAN). */
export function explainMove(fenBefore: string, uci: string, o: ExplainOpts): string {
  const c = new Chess(fenBefore);
  let mv: Move;
  try {
    mv = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return "";
  }
  const before = new Chess(fenBefore);
  const me = mv.color as Color;
  const opp = other(me);
  const to = mv.to as Square;
  const from = mv.from as Square;
  const opening = o.ply < 20;
  const parts: string[] = [];
  const tail: string[] = [];

  // --- o que o lance é ---
  if (mv.flags.includes("k") || mv.flags.includes("q")) {
    parts.push(
      mv.flags.includes("k")
        ? L("Roque pequeno: o rei fica em segurança e as torres se conectam.", "Castles kingside: the king gets safe and the rooks connect.")
        : L("Roque grande: o rei vai para a ala da dama e a torre chega à coluna central.", "Castles queenside: the king tucks away and the rook reaches the center."),
    );
  } else if (mv.promotion) {
    parts.push(L(`O peão chega à última fileira e vira ${the(mv.promotion)}.`, `The pawn reaches the last rank and becomes ${the(mv.promotion)}.`));
  } else if (mv.captured) {
    const cap = mv.captured;
    const wasDefended = before.isAttacked(to, opp);
    const recapture = o.prev?.captured && o.prev.to === to;
    if (recapture) parts.push(L(`Recaptura ${the(cap)} em ${to}.`, `Recaptures ${the(cap)} on ${to}.`));
    else if (!wasDefended && cap !== "p") parts.push(L(`Captura ${the(cap)} de ${to}, que estava sem defesa.`, `Grabs ${the(cap)} on ${to}, which was undefended.`));
    else if (!wasDefended) parts.push(L(`Ganha o peão de ${to}, que estava solto.`, `Picks up the loose pawn on ${to}.`));
    else if (cap === mv.piece) parts.push(L(`Troca de ${PLURAL_PT[cap]} em ${to}.`, `Trades ${name(cap)}s on ${to}.`));
    else if (V[cap] === 3 && V[mv.piece] === 3) parts.push(L(`Troca ${the(mv.piece)} ${cap === "b" ? "pelo bispo" : "pelo cavalo"} em ${to}.`, `Trades ${the(mv.piece)} for ${the(cap)} on ${to}.`));
    else if (V[cap] > V[mv.piece]) parts.push(L(`Captura ${the(cap)} com ${the(mv.piece)}, ganhando material.`, `Takes ${the(cap)} with ${the(mv.piece)}, winning material.`));
    else parts.push(L(`Captura ${the(cap)} de ${to} com ${the(mv.piece)}.`, `Captures ${the(cap)} on ${to} with ${the(mv.piece)}.`));
  } else if ((mv.piece === "n" || mv.piece === "b") && HOME[me + mv.piece]?.includes(from)) {
    const fian = mv.piece === "b" && ["g2", "b2", "g7", "b7"].includes(to);
    if (fian) parts.push(L(`Fianqueto: o bispo vai para ${to} e domina a grande diagonal.`, `Fianchetto: the bishop goes to ${to} and rules the long diagonal.`));
    else {
      const aims = targetsOf(c, to, me).filter((t) => t.type !== "k").sort((a, b) => V[b.type] - V[a.type]);
      const center = ["d4", "e4", "d5", "e5"].filter((s) => c.attackers(s as Square, me).includes(to));
      let why = "";
      const pin0 = pinOf(c, to, me);
      if (pin0) why = L(` cravando ${theOn(pin0.pinned.type, pin0.pinned.sq)} contra ${the(pin0.behind)}`, ` pinning ${theOn(pin0.pinned.type, pin0.pinned.sq)} to ${the(pin0.behind)}`);
      else if (aims.length) why = L(` e já ataca ${theOn(aims[0].type, aims[0].sq)}`, ` and already hits ${theOn(aims[0].type, aims[0].sq)}`);
      else if (mv.piece === "b" && (me === "w" ? c.attackers("f7", me) : c.attackers("f2", me)).includes(to)) why = L(` mirando ${me === "w" ? "f7" : "f2"}, o ponto fraco do rei`, ` eyeing ${me === "w" ? "f7" : "f2"}, the weak spot next to the king`);
      else if (center.length) why = L(` controlando ${center.join(" e ")}`, ` controlling ${center.join(" and ")}`);
      parts.push(L(`Desenvolve ${the(mv.piece)} para ${to}${why}.`, `Develops ${the(mv.piece)} to ${to}${why}.`));
    }
  } else if (mv.piece === "p") {
    const center = ["d4", "e4", "d5", "e5"].includes(to);
    if (center && opening) parts.push(L(`Ocupa o centro com o peão em ${to}.`, `Stakes a claim in the center with ${to}.`));
    else if (opening && ["c4", "c5", "f4", "f5"].includes(to)) parts.push(L(`Luta pelo centro pelo flanco com ${to}.`, `Fights for the center from the side with ${to}.`));
    else if (opening && ["e3", "d3", "e6", "d6", "b3", "g3", "b6", "g6"].includes(to)) {
      const bishopSq = { e3: "f1", d3: "c1", e6: "f8", d6: "c8", b3: "c1", g3: "f1", b6: "c8", g6: "f8" }[to as "e3"];
      const b = c.get(bishopSq as Square);
      if (b?.type === "b" && b.color === me) parts.push(L(`Abre caminho para o bispo de ${bishopSq} e reforça o centro.`, `Opens a path for the ${bishopSq} bishop and supports the center.`));
      else parts.push(L(`Reforça a estrutura de peões.`, `Shores up the pawn structure.`));
    } else if (isPassed(c, to, me) && !opening) parts.push(L(`Avança o peão passado: ninguém pode pará-lo com peões.`, `Pushes the passed pawn: no enemy pawn can stop it.`));
    else if (["a", "h"].includes(to[0]) && opening) parts.push(L(`Lance de flanco; não ajuda no desenvolvimento.`, `A flank move that doesn't help development.`));
  } else if (mv.piece === "k" && before.isCheck()) {
    parts.push(L(`Tira o rei do xeque.`, `Gets the king out of check.`));
  } else if (mv.piece === "k") {
    const rights = fenBefore.split(" ")[2];
    const had = me === "w" ? /[KQ]/.test(rights) : /[kq]/.test(rights);
    if (had && !c.isCheck()) parts.push(L(`Move o rei e perde o direito de rocar.`, `Moves the king and gives up castling.`));
    else if (!opening && squaresOf(c, me).length + squaresOf(c, opp).length <= 14) parts.push(L(`Ativa o rei: no final ele é uma peça forte.`, `Activates the king: in the endgame it's a strong piece.`));
  } else if (mv.piece === "q" && opening && o.ply < 12) {
    tail.push(L(`A dama sai cedo e pode virar alvo das peças menores.`, `The queen comes out early and can be chased by minor pieces.`));
  } else if (mv.piece === "r") {
    const st = fileState(c, to[0], me);
    if (st && to[0] !== from[0]) parts.push(st === "open" ? L(`Coloca a torre na coluna aberta ${to[0]}.`, `Puts the rook on the open ${to[0]}-file.`) : L(`Coloca a torre na coluna semiaberta ${to[0]}, pressionando.`, `Puts the rook on the half-open ${to[0]}-file.`));
  }

  // --- fugiu de um ataque? ---
  if (!parts.length && before.isCheck()) parts.push(mv.captured ? L(`Captura a peça que dava xeque.`, `Takes the checking piece.`) : L(`Bloqueia o xeque.`, `Blocks the check.`));
  const escaped = !mv.captured && isHanging(before, from, me) && !isHanging(c, to, me);
  if (escaped && !parts.length) parts.push(L(`Tira ${the(mv.piece)} do ataque.`, `Gets ${the(mv.piece)} out of danger.`));

  // --- o que o lance cria ---
  const threats: string[] = [];
  const mate = mateThreat(c.fen(), me);
  if (c.isCheck()) {
    const forkT = targetsOf(c, to, me).filter((t) => t.type !== "k" && t.type !== "p" && (V[t.type] > V[mv.piece] || !c.isAttacked(t.sq, opp)));
    if (forkT.length) threats.push(L(`Dá xeque e ataca ${theOn(forkT[0].type, forkT[0].sq)} ao mesmo tempo: garfo!`, `Check, and it hits ${theOn(forkT[0].type, forkT[0].sq)} too: a fork!`));
    else threats.push(L(`Dá xeque.`, `Gives check.`));
  } else if (mate) {
    threats.push(L(`Ameaça mate com [[${mate}]].`, `Threatens mate with [[${mate}]].`));
  } else {
    const traded = !!mv.captured && c.isAttacked(to, opp); // vai ser recapturado: ameaças da peça não contam
    const pin = traded ? null : pinOf(c, to, me);
    const hits = traded ? [] : targetsOf(c, to, me).filter((t) => t.type !== "k" && (V[t.type] > V[mv.piece] || !c.isAttacked(t.sq, opp)) && (t.type !== "p" || !opening || !c.isAttacked(t.sq, opp)))
      .sort((a, b) => V[b.type] - V[a.type]);
    if (pin && parts.some((p) => p.includes(pin.pinned.sq))) {
      /* já dito no desenvolvimento */
    } else if (pin) threats.push(L(`Crava ${theOn(pin.pinned.type, pin.pinned.sq)} contra ${the(pin.behind)}.`, `Pins ${theOn(pin.pinned.type, pin.pinned.sq)} to ${the(pin.behind)}.`));
    else if (hits.length >= 2) threats.push(L(`Ataca ${theOn(hits[0].type, hits[0].sq)} e ${theOn(hits[1].type, hits[1].sq)} ao mesmo tempo.`, `Attacks ${theOn(hits[0].type, hits[0].sq)} and ${theOn(hits[1].type, hits[1].sq)} at once.`));
    else if (hits.length && !parts.some((p) => p.includes(hits[0].sq))) {
      const h = hits[0];
      const free = !c.isAttacked(h.sq, opp);
      threats.push(free ? L(`Ataca ${theOn(h.type, h.sq)}, que está sem defesa.`, `Attacks ${theOn(h.type, h.sq)}, which is undefended.`) : L(`Ataca ${theOn(h.type, h.sq)}.`, `Attacks ${theOn(h.type, h.sq)}.`));
    } else {
      // ataque descoberto: outra peça passou a atacar algo grande
      for (const t of squaresOf(c, opp)) {
        if (!["q", "r"].includes(t.type)) continue;
        const now = c.attackers(t.sq, me).filter((s) => s !== to);
        const was = before.attackers(t.sq, me);
        const fresh = now.find((s) => !was.includes(s));
        if (fresh) {
          threats.push(L(`Ataque descoberto: ${the(c.get(fresh)!.type)} agora ataca ${theOn(t.type, t.sq)}.`, `Discovered attack: ${the(c.get(fresh)!.type)} now hits ${theOn(t.type, t.sq)}.`));
          break;
        }
      }
    }
    // pressão no roque
    if (!threats.length && !opening && ["q", "r", "n", "b"].includes(mv.piece)) {
      const area = KING_AREA(c, opp);
      const n = area.filter((s) => c.attackers(s, me).includes(to)).length;
      if (n >= 2 && !area.some((s) => before.attackers(s, me).includes(from))) threats.push(L(`Aproxima ${the(mv.piece)} do rei adversário.`, `Brings ${the(mv.piece)} closer to the enemy king.`));
    }
  }

  // --- defesa ---
  if (!threats.length && !escaped) {
    const saved = squaresOf(before, me).find((p) => p.sq !== from && isHanging(before, p.sq, me) && !isHanging(c, p.sq, me) && c.attackers(p.sq, me).includes(to));
    if (saved) threats.push(L(`Defende ${theOn(saved.type, saved.sq)}.`, `Defends ${theOn(saved.type, saved.sq)}.`));
  }

  // --- avisos (lances ruins) ---
  if (o.warn) {
    if (isHanging(c, to, me) && !c.isCheck() && !(mv.captured && V[mv.captured] >= V[mv.piece])) tail.push(L(`Mas deixa ${the(mv.piece)} pendurado em ${to}.`.replace("pendurado", mv.piece === "r" || mv.piece === "q" ? "pendurada" : "pendurado"), `But it leaves ${the(mv.piece)} hanging on ${to}.`));
    else {
      const newly = squaresOf(c, me).find((p) => p.sq !== to && isHanging(c, p.sq, me) && !isHanging(before, p.sq, me) && V[p.type] >= 3);
      if (newly) tail.push(L(`Mas deixa ${theOn(newly.type, newly.sq)} sem proteção.`, `But it leaves ${theOn(newly.type, newly.sq)} unprotected.`));
    }
    const oppMate = mateThreat(c.fen(), opp);
    if (oppMate && !c.isCheck()) tail.unshift(L(`Cuidado: agora o adversário tem mate com [[${oppMate}]].`, `Careful: now the opponent has mate with [[${oppMate}]].`));
  }

  const out = [...parts.slice(0, 1), ...threats.slice(0, 1), ...(o.short ? [] : tail.slice(0, 1))];
  if (!out.length && !o.short) {
    if (mv.piece === "p") out.push(L(`Avança o peão e ganha espaço.`, `Pushes the pawn and gains space.`));
    else if (mv.piece !== "k") out.push(L(`Reposiciona ${the(mv.piece)} em ${to}.`, `Repositions ${the(mv.piece)} to ${to}.`));
  }
  return out.join(" ");
}

/** Versão curta (para "o melhor era X, que …"). */
export function explainShort(fen: string, uci: string, ply: number): string {
  const s = explainMove(fen, uci, { ply, short: true }).split(/(?<=\.)\s/)[0] ?? "";
  return s.replace(/\.$/, "");
}

// ---------- nomes de abertura ----------
const FAMILY_PT: [RegExp, string][] = [
  [/^Sicilian Defense/, "Defesa Siciliana"], [/^French Defense/, "Defesa Francesa"], [/^Caro-Kann Defense/, "Defesa Caro-Kann"],
  [/^Italian Game/, "Abertura Italiana"], [/^Ruy Lopez/, "Abertura Espanhola (Ruy López)"], [/^Scotch Game/, "Abertura Escocesa"],
  [/^Queen's Gambit Declined/, "Gambito da Dama Recusado"], [/^Queen's Gambit Accepted/, "Gambito da Dama Aceito"], [/^Queen's Gambit/, "Gambito da Dama"],
  [/^King's Gambit Accepted/, "Gambito do Rei Aceito"], [/^King's Gambit Declined/, "Gambito do Rei Recusado"], [/^King's Gambit/, "Gambito do Rei"],
  [/^King's Indian Defense/, "Defesa Índia do Rei"], [/^King's Indian Attack/, "Ataque Índio do Rei"], [/^Queen's Indian Defense/, "Defesa Índia da Dama"],
  [/^Nimzo-Indian Defense/, "Defesa Nimzo-Índia"], [/^Indian Defense/, "Defesa Índia"], [/^Grünfeld Defense/, "Defesa Grünfeld"],
  [/^Slav Defense/, "Defesa Eslava"], [/^Semi-Slav Defense/, "Defesa Semi-Eslava"], [/^Dutch Defense/, "Defesa Holandesa"],
  [/^Scandinavian Defense/, "Defesa Escandinava"], [/^Pirc Defense/, "Defesa Pirc"], [/^Modern Defense/, "Defesa Moderna"],
  [/^Alekhine Defense/, "Defesa Alekhine"], [/^Philidor Defense/, "Defesa Philidor"], [/^Petrov's Defense/, "Defesa Petrov"], [/^Russian Game/, "Defesa Russa (Petrov)"],
  [/^Two Knights Defense/, "Defesa dos Dois Cavalos"], [/^Four Knights Game/, "Partida dos Quatro Cavalos"], [/^Three Knights Opening/, "Abertura dos Três Cavalos"],
  [/^Vienna Game/, "Partida Vienense"], [/^Bishop's Opening/, "Abertura do Bispo"], [/^Center Game/, "Partida do Centro"], [/^Danish Gambit/, "Gambito Dinamarquês"],
  [/^English Opening/, "Abertura Inglesa"], [/^Réti Opening|^Reti Opening|^Zukertort Opening/, "Abertura Réti"], [/^Catalan Opening/, "Abertura Catalã"],
  [/^London System/, "Sistema Londres"], [/^Queen's Pawn Game/, "Partida do Peão da Dama"], [/^King's Pawn Game/, "Partida do Peão do Rei"],
  [/^Benoni Defense/, "Defesa Benoni"], [/^Benko Gambit/, "Gambito Benko"], [/^Budapest Defense/, "Defesa Budapeste"], [/^Evans Gambit/, "Gambito Evans"],
  [/^Englund Gambit/, "Gambito Englund"], [/^Ponziani Opening/, "Abertura Ponziani"], [/^Elephant Gambit/, "Gambito Elefante"], [/^Latvian Gambit/, "Gambito Letão"],
  [/^Polish Opening/, "Abertura Polonesa"], [/^Bird Opening/, "Abertura Bird"], [/^Nimzowitsch Defense/, "Defesa Nimzowitsch"], [/^Owen Defense/, "Defesa Owen"],
  [/^Old Indian Defense/, "Defesa Índia Antiga"], [/^Trompowsky Attack/, "Ataque Trompowsky"], [/^Torre Attack/, "Ataque Torre"], [/^Colle System/, "Sistema Colle"],
  [/^Van't Kruijs Opening/, "Abertura Van't Kruijs"], [/^Hungarian Opening/, "Abertura Húngara"], [/^Nimzo-Larsen Attack/, "Ataque Nimzo-Larsen"],
];

/** "C50 Italian Game: Giuoco Piano" → "Abertura Italiana: Giuoco Piano" (em pt). */
export function openingLabel(raw: string): string {
  const nm = raw.replace(/^[A-E]\d\d /, "");
  if (lang() !== "pt") return nm;
  for (const [re, pt] of FAMILY_PT) if (re.test(nm)) return nm.replace(re, pt);
  return nm;
}
