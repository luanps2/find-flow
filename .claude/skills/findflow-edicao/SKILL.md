---
name: findflow-edicao
description: Padrão de edição dos vídeos de venda do FindFlow (montagem automática com ffmpeg no Windows) — títulos, legendas, botão de compra, cortes, cor, som, exportação e revisão. Use ao alterar a montagem (src/edicao/, src/pipeline.js, scripts/edicao/) ou ao revisar vídeos montados.
---

# FindFlow — edição de vídeo de venda (adaptação do /edit para a montagem automática)

A montagem é **código** (Node + ffmpeg + Python/Pillow), sem perguntas e reproduzível: o mesmo roteiro e o mesmo
material geram o mesmo vídeo. Esta skill é a especificação. Postura do editor: retenção quadro a quadro; técnica
invisível e produto visível; venda honesta; qualidade técnica inegociável (a plataforma recomprime).

## 1. Ambiente (Windows)
- ffmpeg no PATH; Python do sistema com Pillow e numpy (gráficos e efeitos); `C:\FindFlow\ia-venv` com
  faster-whisper (tempos das palavras). A voz é o edge-tts (pt-BR: Francisca, Thalita, Antonio).
- Fontes em `assets/fonts/` (baixadas uma vez com `node scripts/baixar-fontes.js`, com as licenças OFL):
  Fredoka Bold → Baloo 2 ExtraBold → Nunito Black (títulos e legendas); Montserrat Black (botão de compra).
- Emoji colorido: `C:\Windows\Fonts\seguiemj.ttf` (Pillow `embedded_color=True`). O libass não desenha emoji
  colorido: **títulos com emoji são PNG gerados pelo Pillow** (`scripts/edicao/graficos.py`).
- Efeitos sonoros em `assets/sfx/` (gerados uma vez por `scripts/edicao/sfx.py`, kit 14.3: whoosh, pop, ding,
  riser, boom, caixa, click). Sem música comercial.

## 2. Linha do tempo
- Duração **exata** do roteiro (12 ou 15 s). A narração é gerada inteira de uma vez; os tempos de cada palavra
  (faster-whisper) definem o início de cada cena (a cena começa ~0,08 s antes da 1ª palavra dela).
- Fala mais longa que o vídeo: acelera com `atempo` até 1,15×; mais curta: a última cena (CTA) segura o final.
- Cada cena usa o clipe da cena cortado no tempo dela; clipe curto → desacelera até 1,3× (nunca congela quadro).
  Sem clipe: imagem da cena com Ken Burns; sem imagem: foto do produto.
- Nada parado por mais de 3 s sem mudança; plano parado > 1,5 s ganha push-in lento (3–6 %).

## 3. Cortes e motion (seções 6, 8, 9)
- **Só cortes secos.** Abertura (gancho→problema): **corte seco + whoosh**; antes do CTA: **corte seco + caixa
  registradora**. **Proibido `fade`/`dissolve`/`smoothleft`/`fadewhite`** (duas cenas na tela, "fantasma").
- Zoom punch no gancho (108–120 %, ease-out em ~0,6 s). No máximo 1 zoom animado a cada 2–3 s.

## 4. Cor (seção 10)
Look suave por nicho, igual em todas as cenas (nunca cor diferente por plano):
- beleza, casa, eletro branco: `eq=brightness=0.03:contrast=1.05`, 6500 K, `vibrance=0.1`;
- moda, decoração: 6100 K `mix=0.5`, `contrast=1.05`;
- tecnologia: `contrast=1.08`, `vibrance=0.15`, 6700 K;
- alimentos: 6000 K, `vibrance=0.2`;
- vídeo de IA (todos os clipes do LTX): leve, `contrast=1.03` + `cas=0.3`.

## 5. Títulos (seção 11.0 — "fofos e limpos" com emoji)
- Sem caixa, centralizados, CAIXA ALTA, Fredoka Bold; texto branco com contorno ameixa `#3A2A33` (~8,5 % do
  tamanho) e sombra suave (3/5 px, desfocada). **Linha-chave** (a última linha do título) na cor do nicho com
  contorno branco.
- **1 emoji colorido no início da 1ª linha**, sempre ligado ao produto (vem do roteiro, campo `emoji`).
- Tamanhos: gancho 84; demais 70; CTA 64. Até 3 linhas, ~16 caracteres por linha, entrelinha 1,18×.
- Posição: **nunca sobre um rosto.** A montagem detecta rostos (OpenCV YuNet) em 3 quadros de cada cena e escolhe a
  faixa livre: topo (y 260) → meio (y 950; com o botão na tela, meio-alto y 700) → topo reduzido (y 210, 80 %).
  A revisão automática acusa "título sobre o rosto".
- **Título, legenda e botão nunca se sobrepõem:** a faixa do título desvia da caixa da legenda (normal ou alta) e do
  botão; sem faixa livre, o título encolhe 20 %. A revisão acusa "título sobre a legenda ou o botão".
- **CTA termina aberto:** a última cena mostra o look/produto inteiro — com imagem, afasta de 108 % para 100 %;
  com clipe, o prompt proíbe push-in e o juiz reprova o final com zoom no pescoço, colo ou corpo.
- Animação: cada linha é um PNG; entra com **pop em cascata** (0,15 s entre linhas; escala 60 % → 108 % → 100 %
  em 0,28 s + fade 0,12 s); sai por corte seco na troca de cena.
- Cores do nicho: papelaria/infantil `#F06EA9`, beleza `#B57EDC`, moda `#FF6B9A`, casa `#2BB673`, organização
  `#3B82F6`, tech `#22C3EE`, fitness `#FF7A1A`, pet `#F59E0B`, alimentos `#F97316`.
- **Título ≠ legenda:** o título resume a ideia (para quem assiste no mudo); a legenda mostra a fala.

## 6. Legendas da fala (seção 12)
- 100 % da fala, 1–3 palavras, ≤ 16 caracteres, 1 linha, CAIXA ALTA, Fredoka; a palavra falada na cor do nicho
  (karaokê), o resto branco com contorno ameixa. Entra ~0,07 s antes da palavra, dura ≥ 0,35 s, sem buracos
  < 0,6 s. Nunca termina bloco em artigo/preposição.
- Posição: base em y ≈ 1290. Quando o botão de compra está na tela, a legenda sobe para y ≈ 1080.

## 7. Áreas seguras e botão de compra (13.2 / 13.3)
- Nada nos ~200 px do topo nem nos ~160 px da direita. **Card do produto da Shopee Vídeo: x 35–780, de y ≈ 1400
  para baixo — nada abaixo de y ≈ 1340.**
- Botão de compra (PNG): retângulo laranja `#F7592A` arredondado (raio 26) com sombra deslocada (6/8 px), corpo em
  x 50–645, y 1155–1323; 2 linhas em Montserrat Black alinhadas à esquerda: linha 1 branca, linha 2 amarela
  `#FFD61F` + ▼ branco. Texto: com desconto real na API (`priceDiscountRate > 0`) "COMPRE AQUI COM" /
  "DESCONTO EXCLUSIVO ▼"; sem desconto "COMPRE AQUI" / "AQUI EMBAIXO ▼". Nunca valor nem %.
- Aparece no meio (~1,5–2 s com pop, a partir da cena de benefício) e nos últimos 2–3 s (pop + pulso 100 ↔ 108 %
  a cada 0,8 s). Vídeo < 8 s: só no final.
- **Sem tag "publi" no vídeo** (decisão do usuário): o #publi fica no post, como última hashtag.
- **Anti-ban (LinkClip, opção `antiBan`)**: "foto_inicio" = a foto real do produto em tela cheia (corte 9:16) de 0 a
  0,5 s (opção `fotoInicio` da montagem); "figurinha" = a foto num cartão branco arredondado de 180 px no canto
  inferior esquerdo, caixa [40, 1150, 220, 1330] (`CAIXA_FIGURINHA`), o vídeo todo, logo acima do card da Shopee.
  Com a figurinha: a legenda fica na posição alta (y ≈ 1080) o vídeo todo e o botão de compra anda +200 px
  (x 250–845, `DESLOCA_BOTAO`); os títulos desviam da caixa. "as_duas" é o padrão.
- **Cenas reais (LinkClip)**: trechos com < 1 s, tela preta, escuros (YAVG < 42), tremidos (YDIF > 16, a 8 fps/96 px)
  ou desfocados (blurdetect > 14, a 360 px) nunca entram (`qualidadeDoTrecho`). Emoji do título e do post pelo que o
  produto é (`emojisDoProduto`), nunca um emoji de outro nicho.

## 8. Som (seção 14)
- Voz: `highpass=f=80,afftdn=nf=-25,equalizer=f=300:t=q:w=1:g=-2,equalizer=f=4000:t=q:w=1.2:g=2,deesser=i=0.4,
  acompressor=threshold=0.1:ratio=3:attack=8:release=120:makeup=2`.
- Efeitos com motivo visual, no máx. 1 a cada ~1,5 s, nunca sobre palavra importante: `whoosh` no gancho (pico no
  corte), `pop` na entrada dos títulos de benefício (tom variado ±6 %), `caixa` no CTA; volumes 0,5–0,8.
- Música só se o produto/config pedir (Sem música | Gerar trilha (ACE-Step no ComfyUI) | Minhas músicas), 10–12 dB
  abaixo da voz com ducking (`sidechaincompress`), fade-out 0,5–0,8 s.
- **Master −14 LUFS, ≤ −1 dBTP** em 2 passagens (`loudnorm` medido → linear) + `alimiter=limit=0.72`.

## 9. Exportação (seção 16)
1080x1920, 30 fps constantes, H.264 High 4.2, `-preset slow -crf 18 -maxrate 14M -bufsize 28M -g 60
-keyint_min 30 -sc_threshold 0 -bf 2`, bt709 (primaries, trc, colorspace e x264-params), yuv420p,
AAC 256k 48 kHz estéreo, `+faststart`, ≤ 70 MB. **`capa.jpg`**: o quadro mais chamativo do gancho + título do
gancho, sem botão.

## 10. Revisão automática (seção 18)
1. Técnica (local): ffprobe (H.264 High, 1080x1920, 30 fps, bt709, ≤ 70 MB), ebur128 (I ≈ −14, pico ≤ −1),
   duração do áudio = vídeo (±0,05 s), primeiro quadro não preto, nenhuma transição de dissolve.
2. **Folha de contato** por vídeo (4 fps, com a faixa do card marcada em vermelho) — revisada pelo Claude numa
   única chamada por produto: títulos legíveis e em português correto, emoji ligado ao produto, nada sobre o card,
   título que não cobre o produto, sem quadro preto ou fantasma, produto igual em todas as cenas.
3. Erro conhecido (texto, emoji, posição do título) → corrige e exporta de novo (uma vez).

## Regras (seção 19)
Tudo igual ao produto anunciado; nada de promessa exagerada, urgência falsa, preço ou cupom; sem redirecionar
para fora (link na bio, @, WhatsApp, site, QR); sem marca concorrente, menores ou música com direitos. Conteúdo de
IA: o usuário ativa o rótulo de IA da plataforma e marca o produto ao postar (lembrete no painel).
