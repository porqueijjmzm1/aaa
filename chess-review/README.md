# ♞ Revisão Infinita

Site de **revisão infinita das suas partidas do Chess.com**: você digita seu usuário, o site baixa suas partidas
pela API pública do Chess.com, o **Stockfish 18 analisa tudo no seu navegador** e cada erro seu vira um puzzle.
Os puzzles voltam com **repetição espaçada** — errou, volta em 10 minutos; acertou, volta em 1, 3, 7… dias — e,
quando não há nada para revisar, entra o **modo infinito** com os seus erros mais difíceis.

## O que tem

- **Sincronização pelo nome de usuário** (nada de colar PGN). Busca automática de partidas novas ao abrir o site.
- **Análise local com Stockfish 18** (WebAssembly, roda num Web Worker; nada vai para servidor nenhum).
- **Detecção de erros** por queda de % de vitória: capivaradas (≥30%), erros (≥20%), imprecisões (≥10%, opcional),
  mates perdidos e vitórias perdidas.
- **Puzzles de mate em vários lances**, com o adversário respondendo.
- **Lances alternativos**: se o seu lance é quase tão bom quanto o melhor, o Stockfish confere e aceita.
- **Treinador que fala** (text-to-speech do navegador, voz pt-BR): explica garfos, ganho de material, mates,
  qual foi o seu lance na partida e por que ele era ruim. Lances são falados por extenso ("cavalo toma é 5, xeque").
- **Sons das peças** (lance, captura, roque, xeque, promoção, acerto, erro) sintetizados com Web Audio.
- **Português e inglês** (botão PT/EN no topo).
- Dicas em 3 níveis, solução, "ver continuação", lista de erros com filtros, lista de partidas, estatísticas e
  sequência de acertos. Atalhos: `→`/`Enter` próximo, `h` dica.
- Tudo salvo no `localStorage` do navegador.

## Rodar

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # gera site/ (estático)
npm run preview   # serve o build
```

## Publicar

O build fica em `site/` (versionado). Opções:

- **GitHub Pages**: *Settings → Pages* → branch e pasta raiz; o site fica em
  `https://<usuário>.github.io/<repo>/chess-review/site/`.
- **Netlify / Vercel / Cloudflare Pages**: diretório `chess-review`, comando `npm run build`, saída `site`.

## Estrutura

| Arquivo | Função |
|---|---|
| `src/chesscom.ts` | Cliente da API pública do Chess.com |
| `src/engine.ts` | Wrapper UCI do Stockfish no Web Worker |
| `src/analyzer.ts` | Analisa a partida e gera puzzles dos erros |
| `src/srs.ts` | Repetição espaçada e fila infinita |
| `src/trainer.ts` | Tela de treino |
| `src/coach.ts` | Comentários do treinador + text-to-speech |
| `src/sound.ts` | Sons sintetizados |
| `src/board.ts` | Tabuleiro (cm-chessboard + chess.js) |
| `src/i18n.ts` | Traduções PT/EN |

Projeto independente, sem vínculo com o Chess.com. Stockfish é GPLv3; cm-chessboard e chess.js são licenças livres
(MIT / BSD).
