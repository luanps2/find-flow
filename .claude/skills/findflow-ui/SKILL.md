---
name: findflow-ui
description: Padrões de UI/UX do FindFlow e do LinkClip (design system aprovado na Fase 0, dezembro/2026). Use sempre que criar ou alterar qualquer tela, componente, estilo ou texto em painel/publico.
---

# FindFlow UI (design system v2 — aprovado em 2026-12-03)

Dois apps com a mesma base visual: **FindFlow** (desktop, força do PC: vitrine, painel, produção com IA) e
**LinkClip** (cola o link e gera vídeos com cenas reais; celular primeiro). Troca com 1 clique pelo seletor
"FindFlow | LinkClip" no topo da barra lateral (e no topo da tela no celular).

## Princípios
1. Uma ação principal por tela, com o botão laranja; o resto é secundário (contorno ou fantasma).
2. Mostrar o estado: cada produto diz em que etapa está, em linguagem humana ("Criando imagens 3/6", "Animando cenas 1/3", "Editando", "Pronto").
3. Zero arquivos para o usuário: tudo se faz na tela (abrir pasta pelo backend, copiar post, baixar).
4. Nada inventado: números, nomes, links e gráficos vêm dos dados reais. Sem dado → estado vazio com o motivo e a próxima ação.
5. Texto curto, português do Brasil, verbos de ação ("Gerar este", "Copiar link", "Marcar como postado"). Nada técnico na tela (nunca "SSE", "JSON", "worker", "ComfyUI workflow"); erros numa frase que diz o que fazer.
6. Todo produto mostra o **link de afiliado curto** (o SEU, gerado com generateShortLink) com "Copiar link" — vitrine, fila, vídeos, tabela e post.
7. Preço só na tela (vitrine), nunca no vídeo nem no post.

## Stack (sem build)
- HTML + CSS + JavaScript em módulos ES. Páginas em `painel/publico/*.html`; lógica em `painel/publico/app/*.js`.
- `app/comum.js` (api, avisar, copiar, formatação, anel de potencial, eventos em tempo real) e `app/moldura.js` (barra lateral, troca de app, tema, situação do PC). Toda página: `<body data-app="findflow|linkclip" data-pagina="…">` + `<main class="principal">` + `montarMoldura()`.
- Design system em `painel/publico/ds/`: `tokens.css` (única fonte de cor, tipo, espaço, raio, sombra), `base.css` (componentes), `telas.css` (layout de cada tela), `fontes/` (Space Grotesk e Inter, woff2 locais), `icones.js` (Lucide embutido: `<i data-i="nome">` ou `icone('nome')`). Nada de CDN.
- Ícones novos: gerar de novo o `ds/icones.js` a partir do pacote `lucide-static` (ISC) — só os usados.
- API da interface: `/api/app/…` (`painel/rotas-app.js`); o trabalho fica em `src/vitrine.js`, `src/fila-producao.js`, `src/videos.js`, `src/painel-dados.js`, `src/sistema.js`.
- Desktop: Electron (`electron/main.js`, `npm run app`) embrulha o mesmo servidor. Links externos abrem no navegador.

## Tokens (ds/tokens.css)
- Base escura `#121417` / clara `#F7F7F8`; superfícies `#1A1D21`/`#FFFFFF`, `#22262B`/`#F1F2F4`; bordas `#2C3036`/`#E3E4E7`.
- Texto `#ECEDEF`/`#17191C`; secundário `#A0A5AD`/`#5E636B`.
- Laranja da marca `#EE4D2D` (marcas, barras, anel); **botão primário `#D63E1D`** (branco sobre ele = 4,6:1); laranja para texto pequeno `#FF8466` (escuro) / `#C8381B` (claro). Usar com moderação.
- Estados: ok, alerta, erro (com versão "suave" para selos). Gráficos: `--serie-1…5` (paleta validada, ordem fixa).
- Tipo: **Space Grotesk** (títulos e números grandes, 600) + **Inter** (texto). Escala 12/13/14/16/18/20/24/32/44. Números com `tabular-nums`.
- Espaço em grade de 4 px (`--esp-1` … `--esp-16`). Raios: campo 10, card 14, destaque 16, pílula 999. Sombras sutis em 2 níveis.
- Tema: segue o sistema; o botão de tema grava a escolha (`localStorage` com try/catch). `?tema=claro|escuro` força (prints).
- Proibido: gradiente roxo/azul, vidro fosco, brilho, emoji decorativo, cards todos iguais sem hierarquia, CAIXA ALTA em rótulos (selos em letra normal: "Novo", "Loja oficial", "Poucas vendas").

## Telas
- **Início (vitrine)**: campo "Adicionar por link" + "Buscar novidades agora" (com progresso); destaque escuro nos dois temas (produto de maior potencial entre os lançamentos, anel da nota); chips de nicho com contagem; ordenar (potencial, mais novo, comissão, menos vendas) e faixa de preço; cards com foto, loja oficial, nome, vendas, preço, anel da nota, comissão (R$ e %), link + Copiar, "Gerar este", "Abrir no LinkClip", "Ver na Shopee", "Ignorar" (com Desfazer); caixa de seleção → barra fixa "Gerar selecionados (N)" (o conteúdo ganha espaço embaixo).
- **Painel**: 6 KPIs, linha (vídeos por dia, com dica ao passar o mouse), rosca (por nicho, até 4 + Outros), medidor do C: (alerta abaixo do mínimo), saúde (ComfyUI, GPU real, limite do Claude, fila, HD), ganhos (conversionReport; cliques não vêm da API), tabela com ações só em ícones.
- **Produzir**: fila em cartões; selo da posição; etapas (Roteiro → Imagens → Animação → Edição → Pronto); barra de progresso laranja; subir/descer/começo, cancelar, tentar de novo, tirar da lista.
- **LinkClip · Novo vídeo**: link (Colar/Limpar) → produto com o seu link e "Pronto para gerar" (quantos vídeos do
  vendedor, de avaliações, fotos); opções principais (conta da Shopee, qualidade, **Anti-ban** em controle segmentado
  com 3 escolhas: Foto no 1º quadro | Figurinha no canto | As duas, quantidade 1–6); cartão **Cenas do produto** (fora
  do avançado): linha "Fonte: …" + quantos trechos ficaram de fora e por quê, chips por origem com contagem (só os que
  existem), grade 9:16 com caixa, posição, alça de arrastar, rótulo (com reticências, nunca quebra) e duração; prévia
  tocando o trecho ao passar o mouse (só mouse); "Desmarcar todas"; só as marcadas entram no vídeo.
- **Meus vídeos**: filtros (não postados/postados/todos, origem, nicho, data); cards 9:16 com toque ao passar o mouse, player; Copiar post, Abrir pasta (só desktop), Baixar, Marcar como postado, Apagar (com confirmação).
- **Mineração**, **Configurações** (salva na hora; busca e produção à noite desligadas por padrão).

## LinkClip web (C:\LinkClip\apps\web — o produto vendido)
- Stack: Vite + TypeScript sem framework; telas em `src/telas/*.ts` (uma função `telaX(raiz, contexto)`; seções do
  Admin são módulos `montarX(section)`: `caixa.ts`, `vendas.ts`, `regras.ts`); estilos em `src/estilo.css` (mesmos
  tokens); ícones Lucide importados em `src/ui.ts` (`icone('nome')`), só os usados.
- Telas: Criar (colar links, fila "Gerar todos"), Vozes, Músicas, Créditos, Conta (Admin só para `ADMIN_EMAILS`),
  Planos, Termos, Privacidade; página de vendas estática em `public/vendas/` (script em `vendas.js`).
- Admin: Caixa de entrada (contato@linkclip.app; texto puro, nunca o HTML recebido), Vendas e clientes (só números do
  banco, valores brutos), Alertas, Músicas denunciadas, Gemini, Custo de IA, Regras de captura (recolhido).
- **CSP completa valendo** (`public/_headers`): nada de `<script>` embutido, `onclick=` ou `eval`; serviço externo
  novo precisa entrar na política. Conferir com `CSP_VALENDO=1 npm run e2e` (e `CSP_VALENDO=1 node
  apps/android/test/emulador.mjs` no app Android).
- Checklist do LinkClip: `npm test` (core + API), `npm run e2e` em `apps/web` (prints em `testes-reais/prints-3b`,
  390 px, sem rolagem lateral, sem erro de JavaScript) e, se mexer na captura, o teste do emulador.

## Componentes (ds/base.css)
Botão (primário, padrão, fantasma, perigo; pequeno/grande; desabilitado), botão-ícone (40×40, contorno), campo, select, controle segmentado, interruptor, caixa de seleção, chip, selo, cartão, barra de progresso, barra de seleção, toast (4 s, ação "Desfazer"/"Ver fila"), diálogo de confirmação (só antes de apagar ou ações demoradas), esqueleto, estado vazio, link de afiliado (código + copiar), anel de potencial.

## Movimento e acessibilidade
- Transições 150–250 ms ease-out; um único "spinner" quando algo roda; respeitar `prefers-reduced-motion`.
- Contraste AA; foco visível (anel laranja); tudo por teclado; `aria-label` + `title` em botões só com ícone; `aria-live` em progresso e avisos; alvos de toque ≥ 40 px.
- Responsivo: 1280–1920 ótimo; tablet; **celular 360–412 px sem rolagem lateral** (barra de baixo com 3–5 itens; LinkClip perfeito no celular). No celular, esconder o que não faz sentido (ex.: "Abrir pasta").

## Checklist de revisão (rodar ao fim de cada mudança de UI)
1. `npm run teste:app` (sobe um painel de teste com a fila pausada) e `npm run teste:unit`.
2. Prints das telas mexidas em 1440 e 390 px, tema claro e escuro; olhar e corrigir desalinhamento, texto cortado, contraste, espaço fora da grade, cor fora dos tokens.
3. Teclado e foco visível; nada técnico na tela; nenhum número inventado.
4. Só então dizer que a etapa está pronta, listando o que foi conferido.
