import { defineConfig } from "vite";

// base relativa: funciona no GitHub Pages (qualquer subpasta), Netlify, Vercel…
// O build vai para site/, que fica versionado para o GitHub Pages servir direto da branch.
export default defineConfig({
  base: "./",
  build: { outDir: "site", emptyOutDir: true },
});
