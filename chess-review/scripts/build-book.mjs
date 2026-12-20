// Gera src/book.json a partir do lichess-org/chess-openings (CC0): posições de teoria + nomes de abertura.
// Uso: node scripts/build-book.mjs <pasta com a.tsv..e.tsv>
import { readFileSync, writeFileSync } from "node:fs";
import { Chess } from "chess.js";
import { bookKey } from "../src/bookkey.mjs";

const dir = process.argv[2];
const pos = new Set();
const names = [];
const ends = {};
for (const f of ["a", "b", "c", "d", "e"]) {
  const rows = readFileSync(`${dir}/${f}.tsv`, "utf8").trim().split("\n").slice(1);
  for (const row of rows) {
    const [eco, name, pgn] = row.split("\t");
    const c = new Chess();
    const sans = pgn.replace(/\d+\.\s*/g, "").trim().split(/\s+/);
    try { for (const s of sans) { c.move(s); pos.add(bookKey(c.fen())); } } catch { continue; }
    const k = bookKey(c.fen());
    if (!(k in ends) || sans.length > 0) { names.push(`${eco} ${name}`); ends[k] = names.length - 1; }
  }
}
writeFileSync(new URL("../src/book.json", import.meta.url), JSON.stringify({ p: [...pos].join(","), n: names, e: ends }));
console.log("positions", pos.size, "names", names.length);
