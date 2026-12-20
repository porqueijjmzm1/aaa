import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

// base relativa: funciona no GitHub Pages (qualquer subpasta), Netlify, Vercel…
// O build vai para site/, que fica versionado para o GitHub Pages servir direto da branch.
export default defineConfig({
  base: "./",
  build: { outDir: "site", emptyOutDir: true },
  worker: { format: "es" },
  resolve: {
    alias: {
      // módulo de fonemas do Piper (espeak-ng em WASM) que o pacote vits-web não exporta
      "piper-phonemize": fileURLToPath(new URL("./node_modules/@diffusionstudio/vits-web/dist/piper-DeOu3H9E.js", import.meta.url)),
    },
  },
});
