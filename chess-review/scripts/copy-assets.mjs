// Copia os arquivos estáticos (motor Stockfish e peças do tabuleiro) para public/
import { cpSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pub = join(root, "public");

const sf = join(root, "node_modules/stockfish/bin");
mkdirSync(join(pub, "stockfish"), { recursive: true });
for (const f of ["stockfish-18-lite-single.js", "stockfish-18-lite-single.wasm"]) {
  cpSync(join(sf, f), join(pub, "stockfish", f));
}
// Stockfish é GPLv3: a licença acompanha o binário
cpSync(join(root, "node_modules/stockfish/Copying.txt"), join(pub, "stockfish", "COPYING.txt"));

const cm = join(root, "node_modules/cm-chessboard/assets");
if (!existsSync(cm)) throw new Error("cm-chessboard não instalado");
cpSync(cm, join(pub, "cm-chessboard"), {
  recursive: true,
  filter: (src) => !/\.(scss|map)$/.test(src),
});
console.log("assets copiados para public/");
