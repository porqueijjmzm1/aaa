# Museum Tycoon: Art Empire

Jogo tycoon 3D de museu que roda no navegador, no computador e no celular. Você começa com uma galeria minúscula e €2.500, pinta quadros no ateliê, manda para críticos avaliarem, expõe, negocia com compradores e transforma o lugar num império mundial da arte.

Feito em JavaScript puro com [three.js](https://threejs.org) (incluído em `vendor/`). Não precisa instalar nada nem compilar.

## Como rodar

Os navegadores bloqueiam módulos JavaScript abertos direto do disco (`file://`), então sirva a pasta por HTTP:

```bash
cd museum-tycoon
python3 -m http.server 8080
# abra http://localhost:8080
```

Qualquer servidor estático funciona (`npx serve`, nginx, GitHub Pages…).

**Jogar pelo GitHub Pages:** em *Settings → Pages* do repositório, escolha a branch e a pasta raiz; o jogo fica em `https://<usuário>.github.io/<repo>/museum-tycoon/`.

**No celular:** abra a URL no Chrome ou Safari. Dá para "Adicionar à tela inicial" e jogar em tela cheia (tem manifesto de app).

## Como jogar

1. **Ateliê**: escolha estilo, tema, paleta, pincel, técnica, tamanho da tela, material e moldura. Combinações que combinam (dicas verdes) aumentam a qualidade. A prévia aparece ao vivo no cavalete 3D. Depois acerte as três pinceladas do minijogo.
2. **Crítico**: cinco críticos com gostos, vieses e influência diferentes dão nota de 1 a 10 com um parecer escrito. A nota multiplica o valor de mercado. O 10 é raríssimo.
3. **Exposição**: pendure os quadros nas paredes (ou em vitrines de vidro) e defina o preço pedido.
4. **Negociação**: visitantes interessados viram compradores. Aceite, faça contraproposta, peça mais, recuse a oferta ou recuse vender. Cada comprador tem orçamento, personalidade e paciência próprios, e alguns têm cronômetro.
5. **Crescimento**: construa salas (inclusive um segundo andar via átrio com escadaria), compre melhorias que mudam o visual do museu, contrate funcionários, mude de localização, venda e compre em leilões noturnos e hospede exposições e galas.

### Controles

| Ação | Computador | Celular |
|---|---|---|
| Mover a câmera | arrastar / WASD | arrastar com 1 dedo |
| Girar | botão direito ou Shift+arrastar / Q e E | girar com 2 dedos |
| Zoom | roda do mouse / R e F | pinça |
| Selecionar | clique | toque |
| Modo caminhada | botão 🚶 → WASD + arrastar para olhar | joystick + arrastar |
| Pausar e velocidade | Espaço, 1, 2, 3 | botões no topo |

Atalhos: `P` ateliê, `C` coleção, `B` construir, `Esc` fecha painéis.

## O que tem no jogo

- **Pinturas procedurais**: cada quadro é desenhado a partir de uma semente e das escolhas de criação. São 8 estilos (abstrato, realismo, impressionismo, expressionismo, surrealismo, clássico, moderno e experimental) × 9 temas × 12 paletas, com pincéis, técnicas (impasto, glacê, sfumato, pontilhismo, dripping, colagem…) e textura de tela. Só os parâmetros vão no save; a imagem é recriada ao carregar.
- **Atributos**: qualidade, originalidade, emoção, raridade (comum → lendária), custo de produção e demanda de mercado. Existem momentos raros de "inspiração" que geram obras-primas inesperadas.
- **Críticos**: cada um tem pesos e vieses próprios. Margot ama clássico e detesta experimental; Theo é o oposto; Lucia julga pela emoção; Sir Edmund pelo mercado; Yuki é duríssima.
- **Visitantes com IA**: 9 arquétipos (turista, estudante, colecionador, investidor, celebridade, bilionário…) com gostos, orçamento e paciência. Eles entram pela recepção, pagam ingresso, olham quadros, reagem, conversam, sentam, vão ao café e à loja e deixam avaliações. VIPs chegam com seguranças, e colecionadores famosos voltam e lembram de como foram tratados.
- **Economia dinâmica**: tendências por estilo e tema, notícias que movem o mercado, saturação quando você vende muito do mesmo estilo, confiança do mercado baseada no seu histórico de vendas, fama do artista, popularidade e "mística" das obras.
- **Eventos**: ofertas anônimas fora da curva, obras que viralizam, crítico elogiando em público, exposições itinerantes, visita privada de bilionário, tempestades, excursões escolares, vazamentos (sem climatização) e tentativas de roubo (com seguro e guardas).
- **Progressão**: 6 níveis de prestígio (até "World-Famous Art Empire"), 23 metas guiadas, 30 conquistas e 3 desafios diários.
- **Museu 3D**: ciclo dia/noite, sombras, reflexos (PBR), paredes em corte para ver o interior, câmera cinematográfica nos grandes momentos, modo caminhada em primeira pessoa e salas especiais (luxo, vitrines, VIP, café, loja, salão de eventos, átrio). Iluminação, paredes, pisos, fachada (até Grande Palácio com cúpula), segurança (câmeras, lasers), climatização, marketing (outdoor, holofotes) e localização mudam o visual.
- **Som procedural** (Web Audio): música generativa, ambiente com murmúrio do público e efeitos.
- **Save automático** a cada 30 s e ao sair, além de exportar e importar o save (JSON). Um save corrompido é guardado como backup e o jogo recomeça sem travar.
- **Qualidade gráfica** automática (baixa, média ou alta), que baixa sozinha se o FPS cair.

## Estrutura

```
index.html            página principal (import map do three.js)
css/style.css         interface (tema escuro, responsivo)
js/main.js            inicialização, loop e autosave
js/core/              RNG com semente, eventos, formatação
js/data/              estilos, críticos, salas, melhorias, pessoas, metas
js/systems/           lógica pura (sem DOM): layout, pintura, crítico,
                      economia, negociação, visitantes, leilão, eventos,
                      progressão, save, Game (orquestrador)
js/systems/paintgen.js  gerador procedural das pinturas (Canvas 2D)
js/world/             three.js: cena, céu, câmera, museu, NPCs, ateliê, texturas
js/audio/             áudio procedural
js/ui/                HUD, painéis, ateliê, crítico, negociação, leilão
tests/run.mjs         testes da lógica (Node)
tests/*.html          páginas de teste visual (galeria de pinturas, cena 3D)
```

## Testes

```bash
node tests/run.mjs
```

Cobre o layout do museu, a distribuição das notas dos críticos (o 10 sai em menos de 1,5% das obras de mestre), os vieses, o comportamento dos negociadores, os leilões, o save/load (incluindo save corrompido) e um robô que joga 45 dias seguidos para conferir que não há erros e que a economia não explode. Para simular mais dias: `SIM_DAYS=120 node tests/run.mjs`.

## Limitações

- O visual é 3D estilizado e otimizado para rodar em celular, não fotorrealista de nível console.
- A interface do jogo está em inglês.
- Os emojis dos balões dos visitantes dependem da fonte de emoji do aparelho.
- Ajustes de antialiasing e resolução de textura só valem por completo depois de recarregar a página.
