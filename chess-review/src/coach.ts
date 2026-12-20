// O treinador: gera os comentários (texto + fala) e cuida do text-to-speech.
import { explainMove, explainShort, openingLabel } from "./explain";
import { Chess, type Square } from "chess.js";
import { lang } from "./i18n";
import { settings, type Puzzle, type MoveClass, type ReviewMove, type GameRecord, type GameReview } from "./storage";
import { formatScore, winPct, negate } from "./engine";
import { sanOf } from "./analyzer";
import { speakText, stopVoice } from "./voice";

// ---------- notação ----------
const FIG: Record<string, string> = { K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘" };
export function figurine(san: string) {
  return san.replace(/^[KQRBN]/, (c) => FIG[c]).replace(/=([QRBN])/, (_, c) => "=" + FIG[c]);
}

const PIECE_PT: Record<string, string> = { K: "rei", Q: "dama", R: "torre", B: "bispo", N: "cavalo", P: "peão" };
const PIECE_EN: Record<string, string> = { K: "king", Q: "queen", R: "rook", B: "bishop", N: "knight", P: "pawn" };
const FILE_PT: Record<string, string> = { a: "á", b: "bê", c: "cê", d: "dê", e: "é", f: "éfe", g: "gê", h: "agá" };

function spokenSquare(sq: string) {
  if (lang() === "pt") return `${FILE_PT[sq[0]] ?? sq[0]} ${sq.slice(1)}`;
  return `${sq[0].toUpperCase()} ${sq.slice(1)}`;
}

/** "Cxe5+" → "cavalo toma é 5, xeque" */
export function sanToSpeech(san: string): string {
  const pt = lang() === "pt";
  const names = pt ? PIECE_PT : PIECE_EN;
  const suffix = san.includes("#") ? (pt ? ", xeque-mate" : ", checkmate") : san.includes("+") ? (pt ? ", xeque" : ", check") : "";
  const s = san.replace(/[+#!?]/g, "");
  if (s === "O-O") return (pt ? "roque pequeno" : "castles short") + suffix;
  if (s === "O-O-O") return (pt ? "roque grande" : "castles long") + suffix;
  const m = s.match(/^([KQRBN])?([a-h])?([1-8])?(x)?([a-h][1-8])(=([QRBN]))?$/);
  if (!m) return san;
  const [, piece, dFile, dRank, capture, dest, , promo] = m;
  const parts: string[] = [];
  if (piece) parts.push(names[piece]);
  else if (!capture) parts.push(names.P);
  if (dFile) parts.push(pt ? FILE_PT[dFile] : dFile.toUpperCase());
  if (dRank) parts.push(dRank);
  if (capture) parts.push(pt ? "toma" : "takes");
  parts.push(spokenSquare(dest));
  if (promo) parts.push(pt ? `promove a ${names[promo]}` : `promotes to ${names[promo]}`);
  return parts.join(" ") + suffix;
}

// ---------- mensagens ----------
/** Mensagem com lances marcados como [[SAN]]. */
export type Msg = string;

export function msgToHtml(msg: Msg): string {
  const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return esc(msg).replace(/\[\[(.+?)\]\]/g, (_, san) => `<b class="san">${figurine(san)}</b>`);
}
export function msgToSpeech(msg: Msg): string {
  return msg.replace(/\[\[(.+?)\]\]/g, (_, san) => sanToSpeech(san)).replace(/\([^)]*\)/g, "");
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}
const L = <T>(pt: T, en: T): T => (lang() === "pt" ? pt : en);

function pieceName(type: string, article: "def" | "indef" | "none" = "none") {
  const up = type.toUpperCase();
  if (lang() === "en") {
    const n = PIECE_EN[up];
    return article === "def" ? `the ${n}` : article === "indef" ? `a ${n}` : n;
  }
  const n = PIECE_PT[up];
  const fem = up === "Q" || up === "R";
  if (article === "def") return `${fem ? "a" : "o"} ${n}`;
  if (article === "indef") return `${fem ? "uma" : "um"} ${n}`;
  return n;
}

function materialDesc(gain: number, biggest: string | null): string {
  if (biggest === "q" && gain >= 7) return pieceName("q", "def");
  if (gain >= 5 && biggest === "r") return L("uma torre", "a rook");
  if (gain >= 4) return L(`material (+${gain})`, `material (+${gain})`);
  if (gain >= 3) return L("uma peça", "a piece");
  if (gain === 2) return L("dois peões", "two pawns");
  return L("um peão", "a pawn");
}

interface LineFacts {
  mateIn?: number;
  gain: number; // material líquido ganho por quem começa a linha
  biggest: string | null; // maior peça capturada pelo lado que começa
  check: boolean;
  fork: string[]; // tipos de peças atacadas pelo garfo
  promotion: boolean;
  firstSan: string;
}

const V: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Estuda uma linha (UCI) a partir de uma posição: material, mate, garfo… */
export function lineFacts(fen: string, line: string[], mateIn?: number): LineFacts {
  const c = new Chess(fen);
  const me = c.turn();
  let gain = 0;
  let biggest: string | null = null;
  const facts: LineFacts = { gain: 0, biggest: null, check: false, fork: [], promotion: false, firstSan: "", mateIn };
  const plies = Math.min(line.length, 6);
  let settled = 0; // material após a última resposta do adversário (evita contar trocas pela metade)
  let anyOdd = false;
  for (let i = 0; i < plies; i++) {
    let mv;
    try {
      mv = c.move({ from: line[i].slice(0, 2), to: line[i].slice(2, 4), promotion: line[i][4] });
    } catch {
      break;
    }
    if (i === 0) {
      facts.firstSan = mv.san;
      facts.check = mv.san.includes("+") || mv.san.includes("#");
      facts.promotion = !!mv.promotion;
      facts.fork = forkTargets(c, mv.to as Square, me);
    }
    const val = (mv.captured ? V[mv.captured] : 0) + (mv.promotion ? V[mv.promotion] - 1 : 0);
    if (mv.color === me) {
      gain += val;
      if (mv.captured && (!biggest || V[mv.captured] > V[biggest])) biggest = mv.captured;
    } else gain -= val;
    if (i % 2 === 1) {
      settled = gain;
      anyOdd = true;
    }
  }
  facts.gain = anyOdd ? settled : gain;
  facts.biggest = biggest;
  // só é garfo de verdade se a linha do motor realmente ganha material (ou dá mate)
  if (Math.max(facts.gain, gain) < 2 && !mateIn) facts.fork = [];
  return facts;
}

/** Peças valiosas atacadas pela peça que acabou de se mover (garfo). */
function forkTargets(c: Chess, sq: Square, me: "w" | "b"): string[] {
  const piece = c.get(sq);
  if (!piece) return [];
  const opp = me === "w" ? "b" : "w";
  // gera os lances da peça como se fosse a vez dela de novo
  const parts = c.fen().split(" ");
  parts[1] = me;
  parts[3] = "-";
  let probe: Chess;
  try {
    probe = new Chess(parts.join(" "), { skipValidation: true });
  } catch {
    return [];
  }
  // a peça que garfa não pode simplesmente ser capturada de graça
  if (c.isAttacked(sq, opp) && !c.isAttacked(sq, me)) return [];
  const targets: string[] = [];
  for (const m of probe.moves({ square: sq, verbose: true })) {
    if (!m.captured || m.captured === "p") continue; // peões não contam como alvo de garfo
    const tv = V[m.captured];
    const defended = c.isAttacked(m.to as Square, opp);
    if (m.captured === "k" || tv > V[piece.type] || !defended) targets.push(m.captured);
  }
  // o rei em xeque não aparece como captura; conta pelo xeque
  if (c.inCheck()) targets.push("k");
  return targets.length >= 2 ? targets : [];
}

function explainBest(p: Puzzle): string {
  const mate = p.isMate ? Math.ceil(p.solution.length / 2) : undefined;
  const f = lineFacts(p.fen, p.line, mate);
  if (f.mateIn) return f.mateIn === 1 ? L("É xeque-mate!", "It's checkmate!") : L(`Leva ao xeque-mate em ${f.mateIn}.`, `It leads to mate in ${f.mateIn}.`);
  if (f.fork.length >= 2) {
    const names = [...new Set(f.fork)].map((x) => pieceName(x, "def"));
    return L(`É um garfo: ataca ${names.join(" e ")} ao mesmo tempo.`, `It's a fork, hitting ${names.join(" and ")} at once.`);
  }
  if (f.promotion) return L("O peão promove e decide a partida.", "The pawn promotes and decides the game.");
  if (f.gain >= 1) return L(`Você ganha ${materialDesc(f.gain, f.biggest)}.`, `You win ${materialDesc(f.gain, f.biggest)}.`);
  if (f.check) return L("O xeque força a resposta do adversário e mantém a iniciativa.", "The check forces your opponent's hand and keeps the initiative.");
  const userWin = winPct(p.color === "w" ? p.before : negate(p.before));
  const sc = formatScore(p.color === "w" ? p.before : negate(p.before));
  if (userWin >= 60) return L(`Mantém a vantagem (${sc}).`, `It keeps the edge (${sc}).`);
  if (userWin >= 40) return L(`Mantém o equilíbrio (${sc}).`, `It keeps the balance (${sc}).`);
  return L(`É a defesa mais resistente (${sc}).`, `It's the toughest defense (${sc}).`);
}

function explainPlayed(p: Puzzle): string {
  if (!p.refutation.length) return "";
  const after = new Chess(p.fen);
  try {
    after.move({ from: p.played.slice(0, 2), to: p.played.slice(2, 4), promotion: p.played[4] });
  } catch {
    return "";
  }
  const fenAfter = after.fen();
  const refSan = sanOf(fenAfter, p.refutation[0]);
  const oppMate = p.after.mate !== undefined && (p.color === "w" ? p.after.mate < 0 : p.after.mate > 0) ? Math.abs(p.after.mate) : undefined;
  const f = lineFacts(fenAfter, p.refutation, oppMate);
  if (f.mateIn === 1) return L(` Isso permitia o xeque-mate [[${refSan}]].`, ` That allowed mate with [[${refSan}]].`);
  if (f.mateIn) return L(` Isso permitia [[${refSan}]], com mate em ${f.mateIn}.`, ` That allowed [[${refSan}]], with mate in ${f.mateIn}.`);
  if (f.gain >= 1) return L(` O adversário podia responder [[${refSan}]] e ganhar ${materialDesc(f.gain, f.biggest)}.`, ` Your opponent could answer [[${refSan}]] and win ${materialDesc(f.gain, f.biggest)}.`);
  const b = formatScore(p.color === "w" ? p.before : negate(p.before));
  const a = formatScore(p.color === "w" ? p.after : negate(p.after));
  if (p.missedWin) return L(` Com isso a vitória escapou (${b} → ${a}).`, ` That let the win slip away (${b} → ${a}).`);
  return L(` A avaliação caiu de ${b} para ${a} (do seu ponto de vista).`, ` The evaluation dropped from ${b} to ${a} (from your side).`);
}

export const coach = {
  intro(p: Puzzle, opponentLabel: string): Msg {
    const color = p.color === "w" ? L("brancas", "White") : L("pretas", "Black");
    const open = pick(L(["Vamos lá!", "Bora!", "Próximo desafio.", "Atenção a esta."], ["Let's go!", "Here we go.", "Next one.", "Look closely."]));
    const ctx = L(`Lance ${p.moveNumber} contra ${opponentLabel}.`, `Move ${p.moveNumber} against ${opponentLabel}.`);
    let what: string;
    if (p.isMate) {
      const n = Math.ceil(p.solution.length / 2);
      what = n === 1 ? L("Tem um xeque-mate em um lance aqui!", "There's mate in one here!") : L(`Existe um xeque-mate em ${n}. Encontre!`, `There's a mate in ${n}. Find it!`);
    } else if (p.missedWin) what = L("Aqui você deixou a vitória escapar.", "Here you let the win slip away.");
    else if (p.severity === "blunder") what = pick(L(["Aqui aconteceu uma capivarada.", "Nesta posição você cometeu um erro grave."], ["This is where a blunder happened.", "You made a serious mistake here."]));
    else if (p.severity === "mistake") what = L("Nesta posição você errou.", "You went wrong in this position.");
    else what = L("Aqui havia um lance mais preciso.", "There was a more precise move here.");
    return `${open} ${ctx} ${what} ${L(`Jogam as ${color}.`, `${color} to play.`)}`;
  },

  wrong(attemptSan: string, refutationSan: string | null, isGameMove: boolean, facts: LineFacts | null): Msg {
    const head = isGameMove
      ? L(`[[${attemptSan}]] foi o lance da partida — e não funcionou.`, `[[${attemptSan}]] was the game move — it didn't work.`)
      : pick(L([`[[${attemptSan}]] não é o melhor.`, `Hmm, [[${attemptSan}]] não resolve.`], [`[[${attemptSan}]] isn't best.`, `Hmm, [[${attemptSan}]] doesn't cut it.`]));
    let why = "";
    if (refutationSan && facts) {
      if (facts.mateIn === 1) why = L(` A resposta é [[${refutationSan}]], xeque-mate.`, ` The answer is [[${refutationSan}]], checkmate.`);
      else if (facts.mateIn) why = L(` Depois vem [[${refutationSan}]] e mate em ${facts.mateIn}.`, ` Then [[${refutationSan}]] and mate in ${facts.mateIn}.`);
      else if (facts.gain >= 1) why = L(` A resposta [[${refutationSan}]] ganha ${materialDesc(facts.gain, facts.biggest)}.`, ` The reply [[${refutationSan}]] wins ${materialDesc(facts.gain, facts.biggest)}.`);
      else why = L(` O adversário responde [[${refutationSan}]].`, ` Your opponent answers [[${refutationSan}]].`);
    }
    return head + why + " " + pick(L(["Tente de novo.", "Mais uma tentativa."], ["Try again.", "Give it another go."]));
  },

  hint(p: Puzzle, level: number): Msg {
    const c = new Chess(p.fen);
    const best = p.solution[0];
    const piece = c.get(best.slice(0, 2) as Square);
    const san = p.bestSan;
    if (level === 1) {
      const facts = lineFacts(p.fen, p.line);
      if (san.includes("#")) return L("Procure um xeque-mate.", "Look for checkmate.");
      if (facts.fork.length >= 2) return L("Procure um garfo.", "Look for a fork.");
      if (san.includes("+")) return L("Procure um xeque forte.", "Look for a strong check.");
      if (san.includes("x")) return L("Existe uma captura muito boa.", "There's a strong capture.");
      return L(`Pense num lance de ${pieceName(piece?.type ?? "p")}.`, `Think about a ${pieceName(piece?.type ?? "p")} move.`);
    }
    if (level === 2) return L(`Mova ${pieceName(piece?.type ?? "p", "def")} que está em ${best.slice(0, 2)}.`, `Move the ${pieceName(piece?.type ?? "p")} on ${best.slice(0, 2)}.`);
    return L(`A solução é [[${san}]].`, `The solution is [[${san}]].`);
  },

  correct(p: Puzzle, usedHelp: boolean, altSan?: string): Msg {
    const head = altSan
      ? L(`[[${altSan}]] também funciona!`, `[[${altSan}]] works too!`)
      : usedHelp
        ? L("Isso, agora sim.", "That's it.")
        : pick(L(["Excelente!", "Muito bem!", "Perfeito!", "Isso aí!"], ["Excellent!", "Well done!", "Perfect!", "Nailed it!"]));
    const best = p.isMate ? "" : altSan ? L(` Mas o mais forte era [[${p.bestSan}]].`, ` But the strongest was [[${p.bestSan}]].`) : ` [[${p.bestSan}]].`;
    return `${head}${best} ${explainBest(p)}${L(" Na partida você jogou ", " In the game you played ")}[[${p.playedSan}]].${explainPlayed(p)}`;
  },

  mateStep(): Msg {
    return pick(L(["Continue!", "Boa, siga o ataque.", "Isso, e agora?"], ["Keep going!", "Good, continue the attack.", "Yes — and now?"]));
  },

  revealed(p: Puzzle): Msg {
    return L(`A solução era [[${p.bestSan}]]. `, `The solution was [[${p.bestSan}]]. `) + explainBest(p) + explainPlayed(p) + L(" Ele vai voltar em breve.", " It'll come back soon.");
  },
};

// ---------- revisão de partida ----------
export const CLASS_INFO: Record<MoveClass, { pt: string; en: string; sym: string }> = {
  brilliant: { pt: "Brilhante", en: "Brilliant", sym: "!!" },
  great: { pt: "Ótimo", en: "Great", sym: "!" },
  best: { pt: "Melhor", en: "Best", sym: "★" },
  excellent: { pt: "Excelente", en: "Excellent", sym: "✓" },
  good: { pt: "Bom", en: "Good", sym: "✓" },
  book: { pt: "Teoria", en: "Book", sym: "≡" },
  forced: { pt: "Forçado", en: "Forced", sym: "→" },
  inaccuracy: { pt: "Imprecisão", en: "Inaccuracy", sym: "?!" },
  mistake: { pt: "Erro", en: "Mistake", sym: "?" },
  miss: { pt: "Vitória perdida", en: "Miss", sym: "✗" },
  blunder: { pt: "Capivarada", en: "Blunder", sym: "??" },
};
export const CLASS_ORDER: MoveClass[] = ["brilliant", "great", "best", "excellent", "good", "book", "forced", "inaccuracy", "mistake", "miss", "blunder"];
export const isBad = (c: MoveClass) => c === "inaccuracy" || c === "mistake" || c === "miss" || c === "blunder";
export const className = (c: MoveClass) => (lang() === "pt" ? CLASS_INFO[c].pt : CLASS_INFO[c].en);

function moverScore(m: ReviewMove, color: "w" | "b") {
  return color === "w" ? m.e : negate(m.e);
}

export const reviewCoach = {
  intro(g: GameRecord, r: GameReview): Msg {
    const me = g.userColor;
    const mine = r.moves.filter((_, i) => (i % 2 === 0 ? "w" : "b") === me);
    const n = (c: MoveClass) => mine.filter((m) => m.c === c).length;
    const acc = r.acc[me];
    const res = g.result === "win" ? L("vitória", "win") : g.result === "loss" ? L("derrota", "loss") : L("empate", "draw");
    const parts: string[] = [];
    if (n("brilliant")) parts.push(L(`${n("brilliant")} ${n("brilliant") > 1 ? "lances brilhantes" : "lance brilhante"}`, `${n("brilliant")} brilliant`));
    if (n("blunder")) parts.push(L(`${n("blunder")} ${n("blunder") > 1 ? "capivaradas" : "capivarada"}`, `${n("blunder")} blunder${n("blunder") > 1 ? "s" : ""}`));
    if (n("mistake")) parts.push(L(`${n("mistake")} ${n("mistake") > 1 ? "erros" : "erro"}`, `${n("mistake")} mistake${n("mistake") > 1 ? "s" : ""}`));
    if (n("miss")) parts.push(L(`${n("miss")} ${n("miss") > 1 ? "vitórias perdidas" : "vitória perdida"}`, `${n("miss")} missed win${n("miss") > 1 ? "s" : ""}`));
    if (n("inaccuracy")) parts.push(L(`${n("inaccuracy")} ${n("inaccuracy") > 1 ? "imprecisões" : "imprecisão"}`, `${n("inaccuracy")} inaccurac${n("inaccuracy") > 1 ? "ies" : "y"}`));
    const list = parts.length ? parts.join(", ") : L("nenhum erro sério", "no serious mistakes");
    const verdict = acc >= 90 ? L("Partida excelente!", "Excellent game!") : acc >= 75 ? L("Boa partida.", "Good game.") : acc >= 60 ? L("Deu para aprender bastante aqui.", "Lots to learn here.") : L("Partida difícil, vamos ver onde melhorar.", "A tough one, let's see where to improve.");
    return L(
      `Revisão da partida contra ${g.opponent}: ${res}. Sua precisão foi de ${acc.toFixed(1).replace(".0", "").replace(".", ",")} por cento, com ${list}. ${verdict} Use as setas para avançar.`,
      `Game review against ${g.opponent}: ${res}. Your accuracy was ${acc.toFixed(1).replace(".0", "")} percent, with ${list}. ${verdict} Use the arrows to step through.`,
    );
  },

  move(m: ReviewMove, fenBefore: string, ply: number, isUser: boolean, opponent: string, ctx: { prev?: ReviewMove; opening?: string } = {}): Msg {
    const color = ply % 2 === 0 ? "w" : "b";
    const who = isUser ? "" : L(`${opponent}: `, `${opponent}: `);
    const san = `[[${m.s}]]`;
    const prev = ctx.prev ? { to: ctx.prev.u.slice(2, 4), captured: ctx.prev.s.includes("x") } : undefined;
    const ex = explainMove(fenBefore, m.u, { ply, prev, warn: isBad(m.c) });
    const exs = ex ? ` ${ex}` : "";
    const sc = moverScore(m, color);
    const mateNow = sc.mate !== undefined && sc.mate > 0;
    const mateTxt = mateNow ? L(` Agora há mate em ${sc.mate}.`, ` Now there's mate in ${sc.mate}.`) : "";
    if (m.s.includes("#")) return who + L(`${san}, xeque-mate!`, `${san}, checkmate!`);
    switch (m.c) {
      case "brilliant":
        return who + L(`Brilhante! ${san} sacrifica ${pieceName(m.sac ?? "n", "def")} e o adversário não pode aproveitar.`, `Brilliant! ${san} sacrifices ${pieceName(m.sac ?? "n", "def")} and it can't be exploited.`) + mateTxt;
      case "great":
        return who + L(`Ótimo lance! ${san}:${exs} Era o único lance que segurava a posição.`, `Great move! ${san}:${exs} It was the only move that held.`) + mateTxt;
      case "best":
        return who + `${san}:${exs} ` + pick(L(["O melhor lance.", "Exatamente o lance do motor.", "Melhor lance!"], ["The best move.", "Exactly the engine's move.", "Best move!"])) + mateTxt;
      case "excellent":
        return who + `${san}:${exs} ` + pick(L(["Excelente.", "Muito bom lance."], ["Excellent.", "A very good move."])) + mateTxt;
      case "good":
        return who + `${san}:${exs} ` + L(`Bom, mas [[${m.bs}]] era um pouco melhor.`, `Good, but [[${m.bs}]] was slightly better.`);
      case "book":
        return who + `${san}:${exs} ` + (ctx.opening ? L(`Isso é a ${openingLabel(ctx.opening)}.`, `This is the ${openingLabel(ctx.opening)}.`) : L("Lance de teoria.", "A book move."));
      case "forced":
        return who + `${san}:${exs} ` + L("Era o único lance possível.", "It was the only legal move.");
    }
    // imprecisão, erro, vitória perdida, capivarada
    const label = { inaccuracy: L("uma imprecisão", "an inaccuracy"), mistake: L("um erro", "a mistake"), miss: L("uma vitória perdida", "a missed win"), blunder: L("uma capivarada", "a blunder") }[m.c as "inaccuracy"];
    let head = (isUser ? L(`${san} é ${label}.`, `${san} is ${label}.`) : L(`${opponent} errou: ${san} é ${label}.`, `${opponent} slipped: ${san} is ${label}.`)) + exs;
    if (m.bs && m.bl?.length) {
      const prevMate = undefined;
      const bf = lineFacts(fenBefore, m.bl, prevMate);
      let why = "";
      if (bf.fork.length >= 2) why = L(", com um garfo", ", with a fork");
      else if (bf.gain >= 1) why = L(`, ganhando ${materialDesc(bf.gain, bf.biggest)}`, `, winning ${materialDesc(bf.gain, bf.biggest)}`);
      else if (bf.check) why = L(", com xeque", ", with check");
      else if (m.b) {
        const sh = explainShort(fenBefore, m.b, ply);
        if (sh) why = `: ${sh.charAt(0).toLowerCase()}${sh.slice(1)}`;
      }
      head += L(` O melhor era [[${m.bs}]]${why}.`, ` Best was [[${m.bs}]]${why}.`);
    }
    if (m.r?.length) {
      const after = new Chess(fenBefore);
      try {
        after.move({ from: m.u.slice(0, 2), to: m.u.slice(2, 4), promotion: m.u[4] });
        const fenAfter = after.fen();
        const refSan = sanOf(fenAfter, m.r[0]);
        const oppSc = negate(sc);
        const f = lineFacts(fenAfter, m.r, oppSc.mate !== undefined && oppSc.mate > 0 ? oppSc.mate : undefined);
        if (f.mateIn) head += L(` Agora [[${refSan}]] leva a mate em ${f.mateIn}.`, ` Now [[${refSan}]] leads to mate in ${f.mateIn}.`);
        else if (f.gain >= 1) head += L(` A resposta [[${refSan}]] ganha ${materialDesc(f.gain, f.biggest)}.`, ` The reply [[${refSan}]] wins ${materialDesc(f.gain, f.biggest)}.`);
        else if (m.c === "miss") head += L(" A vantagem decisiva escapou.", " The decisive advantage slipped away.");
      } catch {
        /* ignora */
      }
    }
    return head;
  },
};

// ---------- text-to-speech ----------
export function voices(): SpeechSynthesisVoice[] {
  if (!("speechSynthesis" in window)) return [];
  return speechSynthesis.getVoices();
}

/** Fala a mensagem do treinador (voz neural ou do sistema). `onEnd` é chamado ao terminar. */
export function speak(msg: Msg, force = false, onEnd?: () => void) {
  if (!settings().voice && !force) {
    onEnd?.();
    return;
  }
  void speakText(msgToSpeech(msg)).then(() => onEnd?.());
}

export function stopSpeaking() {
  stopVoice();
}
