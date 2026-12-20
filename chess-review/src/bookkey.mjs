// Chave compacta de uma posição (peças + vez), usada pelo livro de aberturas.
export function bookKey(fen) {
  const s = fen.split(" ").slice(0, 2).join(" ");
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
