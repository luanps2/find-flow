# FindFlow — Módulo "Link → Vídeo" (plano aprovado em 2026-12-01)

Branch de trabalho: criar `v2-link` a partir da `v2-1clique` (a `v2-1clique` só recebe junções com todos os testes
passando, como no `docs/plano-v2.md`). Implementar **fase por fase**, mostrando o plano de cada fase e esperando
aprovação (regra do `CLAUDE.md`), com **commit por fase** e README atualizado.

Seguir sempre: `CLAUDE.md`, `.claude/skills/findflow-edicao/SKILL.md` (toda montagem),
`.claude/skills/findflow-ui/SKILL.md` (toda tela) e as regras do `/edit` em `docs/referencias/editor-video-vendas.md`.

## 1. Objetivo

O usuário cola **um ou vários links da Shopee** e recebe, para cada um, um **vídeo vertical 9:16 de 10 a 15 s**
montado com **vídeos reais do produto** (anúncio, avaliações de compradores, YouTube ou upload), editado no padrão
`findflow-edicao`, com narração, legendas karaokê e o modo **Anti-ban**. Ele só baixa e posta.

Referência de produto: app VideoShop (cola link → personaliza → baixa). Este módulo faz o mesmo, mais: modo
**manual/automático**, busca de **depoimentos** e do **YouTube**, figurinha **Anti-ban** e **geração em massa**.

Dois destinos, com o **mesmo núcleo**:
1. **FindFlow local** (PC do Luan): novo modo "Por link" na esteira; pode usar o Claude local (`claude -p`) como reforço.
2. **Produto vendável** (futuro): sistema web (PWA) para PC e celular, **sem IA por API** — o cliente não precisa de
   chave nem conta; custo de servidor zero no início.

## 2. Decisões do usuário (2026-12-01)

| Tema | Decisão |
|---|---|
| Fontes de vídeo | Todas mantidas: vídeo do anúncio → avaliações → YouTube (Shorts primeiro; depois vídeos comuns, só trechos) → upload manual. Fotos oficiais sempre baixadas |
| Seleção | **Manual** (grade para ver e escolher os clipes, inclusive de depoimentos diferentes) ou **Automática** (o sistema escolhe) |
| Duração | **10 a 15 s** pela complexidade do produto (simples 10 · médio 12 · complexo 15), ou fixa nas configurações |
| Saída | **Sempre 9:16 vertical**; 720p (720x1280) ou 1080p (1080x1920); download ao final |
| Edição | Regras da `findflow-edicao` (adaptação do `/edit`); legendas no mesmo modelo |
| Narração | Automática, edge-tts (Francisca padrão; Thalita e Antonio já aprovadas na A1) |
| Anti-ban | Figurinha do produto real (fundo removível, PNG) no **canto inferior esquerdo, atrás do card de compra** |
| Lote | Vários links de uma vez |
| Interface (vendável) | Intuitiva e parecida com o fluxo do VideoShop, mas com identidade própria |
| IA no vendável | **Nenhuma IA por API**: só modelos open-source embutidos (recorte de fundo, similaridade de imagem) |
| Distribuição (vendável) | **PWA** (site instalável) — Windows, Mac, Android e iPhone, sem loja de apps |
| Custo (vendável) | Zero no início: interface em hospedagem grátis, servidor leve na Oracle Cloud Always Free, **renderização no aparelho do cliente** |
| Modularidade | Total: cada parte é um módulo independente, pensando na venda |

## 3. Fluxo do usuário

```
Colar link(s) ──► Buscar cenas ──► [Manual: escolher clipes] ──► Roteiro (editável) ──► Gerar ──► Baixar
                                    [Automático: o sistema escolhe]
```

1. **Colar o link** (`br.shp.ee`, `s.shopee`, link completo ou link de afiliado). Vários = lote (um por linha).
2. **Buscar cenas** (status ao vivo: "Buscando vídeo do anúncio…", "Buscando avaliações…", "Buscando no YouTube…").
3. **Escolher** (Manual): grade com miniaturas 9:16, duração, selo da origem (Anúncio · Avaliação · YouTube · Enviado),
   nota de qualidade e prévia ao tocar. A ordem da marcação = ordem no vídeo. **Automático:** pula esta etapa.
4. **Roteiro**: gerado sozinho, editável, com chave **Narração** e botão **"Gerar outro roteiro"**.
5. **Gerar** → progresso → prévia → **Baixar** (720p/1080p) + **Copiar legenda do post**.

## 4. O que já existe na `v2-1clique` e será reaproveitado

| Necessidade | Já existe | O que falta |
|---|---|---|
| Ler o produto pelo link | `src/shopee.js` (API, `buscarOfertas({ itemId })`, `gerarLinkCurto`); "Adicionar por link" previsto no passo 2.6 | resolver link curto → `itemId`; ler o **vídeo do vendedor** e as **avaliações com mídia** da página |
| Texto do botão de compra | `src/desconto.js`, `textoBotao()` | — |
| Narração + tempo das palavras | `src/voz.js` (`narrarEdge`, `temposDaFala` com faster-whisper) | no vendável: tempos pelo *word boundary* do edge-tts (sem faster-whisper) |
| Títulos, emoji, botão (PNG) | `scripts/edicao/graficos.py`, `src/edicao/graficos.js` | figurinha Anti-ban |
| Legendas karaokê | `src/edicao/legendas.js` (`gerarAssFala`) | — |
| Título fora do rosto | `scripts/edicao/rostos.py` (YuNet) | — |
| Look por nicho, efeitos, loudness, exportação | `src/edicao/montar.js`, `src/edicao/nichos.js`, `findflow-edicao` | montagem a partir de **filmagem real** (seção 7) e saída 720p |
| Revisão técnica | `src/revisao.js` (`checagemTecnica`) | checagens novas (seção 9); revisão pelo Claude só no FindFlow local |
| Post | `src/post.js` (`[emoji] Nome [emoji] #tags #publi` + link) | — |
| Painel | `painel/` + skill `findflow-ui` (tela única prevista na fase 5) | modo "Por link", grade de clipes, lote |

## 5. Arquitetura modular

Mesma stack do projeto: **Node 24, JavaScript ES modules, sem etapa de build**; Python (Pillow, OpenCV) onde já é usado.
Primeiro o código nasce em `src/link/` dentro do FindFlow (fases L0–L7); depois é extraído para pacotes
(`packages/`, npm workspaces) que o FindFlow e o produto vendável importam (fase L8).

| Módulo | Responsabilidade | Interface principal |
|---|---|---|
| `link/fonte-shopee` | link → `Produto` (dados, fotos, vídeo do vendedor) | `lerProduto(link)` |
| `link/fonte-avaliacoes` | vídeos/fotos das avaliações com mídia | `buscarAvaliacoes(produto)` |
| `link/fonte-youtube` | busca (Shorts → comuns) e download só dos trechos | `buscarYoutube(produto)`, `baixarTrecho(clipe)` |
| `link/fonte-upload` | arquivos enviados | `importarArquivos(lista)` |
| `link/analise` | cortes de cena, qualidade, relevância, deduplicação, escolha automática | `pontuar(clipes)`, `escolher(clipes, duracao)` |
| `link/roteiro` | roteiro por modelos (vendável) ou pelo Claude (só FindFlow) | `gerarRoteiro(produto, { provedor })` |
| `link/narracao` | provedores de voz plugáveis + tempos das palavras | `narrar(texto, voz)` |
| `link/antiban` | recorte de fundo + figurinha posicionada | `criarFigurinha(foto, opcoes)` |
| `link/montagem` | plano de edição (EDL) com as regras da `findflow-edicao` | `planejar(...)`, `montar(plano, render)` |
| `render-nativo` / `render-web` | executar o plano com FFmpeg nativo ou ffmpeg.wasm | `renderizar(plano)` |
| `link/lote` | vários links, status por item, retomada | `processarLote(links, opcoes)` |
| `licenca` (vendável) | contas e ativação | `ativar(chave)` |

Contratos (JSDoc): `Produto { itemId, nome, categoria, nicho, fotos[], videoVendedor?, desconto, link }` ·
`Clipe { id, origem, arquivo|url, inicio, fim, largura, altura, nota, miniatura, marcaDagua }` ·
`Roteiro { duracao, cenas[{ papel, titulo, emoji, narracao }], post }` · `PlanoEdicao` (formato do `edl.json` do `/edit`).

## 6. Módulos em detalhe

### 6.1 Fontes
- **Shopee:** resolve o redirecionamento do link curto → `shopid`/`itemid`; dados pela API (`src/shopee.js`).
  Vídeo do vendedor e avaliações com mídia: página do produto aberta por navegador automatizado (Playwright) com
  **perfil separado e sem login**, ritmo baixo e cache por `itemId`. **Captcha, login obrigatório ou bloqueio →
  parar na hora**, marcar o item como "envie os vídeos manualmente" e seguir o lote. Nunca burlar captcha
  (mesma regra do item 3 das decisões do `plano-v2.md`).
- **YouTube:** `yt-dlp` buscando pelo nome limpo do produto; Shorts primeiro (≤ 60 s, verticais), depois vídeos comuns
  (baixa só os trechos escolhidos, nunca o vídeo inteiro).
- **Upload:** arrastar e soltar (painel) ou galeria (celular). É também o plano B de qualquer fonte que falhar.

### 6.2 Análise e escolha automática (sem IA por API)
1. Cortes de cena (filtro `scene` do FFmpeg ou PySceneDetect) → candidatos de 0,8 a 3 s.
2. Qualidade: nitidez (variância do Laplaciano), exposição, tremor, movimento (nem parado nem caótico), resolução.
3. Descartes/penalidades: quadros pretos, borrados, escuros, com muito texto queimado e **marca d'água de terceiros**
   (não removemos nem escondemos — regra do `/edit`; no automático esses clipes não entram, no manual ganham aviso).
4. Relevância com o produto: similaridade dos quadros com as fotos oficiais por modelo open-source embutido
   (CLIP ViT-B/32 em ONNX, licença MIT, CPU, sem chave) — principalmente para o YouTube.
5. Deduplicação por hash perceptual.
6. Montagem automática na estrutura do vídeo de venda: gancho (mais movimento + relevância) → problema/uso →
   detalhe → benefício → prova → CTA (produto inteiro, "CTA termina aberto"). Vídeo do vendedor tem prioridade;
   no máximo ~4 s seguidos da mesma fonte.
7. No FindFlow local, opcional: o Claude confere a folha de contato dos clipes escolhidos (como o juiz atual).

### 6.3 Roteiro
- **Provedor "modelos"** (padrão; o único do vendável): banco de ganchos, benefícios, respostas de objeção e CTAs por
  nicho (`src/edicao/nichos.js`), sorteados com memória para não repetir; nome do produto limpo para a fala.
- **Provedor "claude"** (só FindFlow local): mesmo formato, seguindo a `findflow-storyboard` no que se aplica
  (títulos ≠ falas, sem 1ª pessoa, problema antes da solução, CTA para o carrinho).
- Sempre: nada de preço, "R$", "%", cupom, "link na descrição"/"link na bio"; tamanho da fala pela duração
  (~2,6 palavras/s, ajuste de até 1,2× como hoje).

### 6.4 Duração
Complexidade = atributos relevantes + variações (cores/tamanhos) + peso da categoria (tech/organização pesam mais) +
quantidade de clipes bons → **10 s** (simples), **12 s** (médio) ou **15 s** (complexo). Fixável nas configurações.

### 6.5 Narração
`src/voz.js` (edge-tts). Voz padrão Francisca; Thalita/Antonio pelo nicho, como já decidido na A1. Interface de
provedor plugável com reserva (só entra depois de teste de áudio aprovado pelo Luan — Qwen3-TTS e Kokoro foram
reprovados). Narração liga/desliga.

### 6.6 Anti-ban
- Foto oficial do produto → **recorte de fundo** opcional (rembg com `isnet-general-use` ou `u2net`, licenças
  permissivas; **não** usar modelos de uso não comercial) → contorno branco ~6 px + sombra suave (estilo figurinha).
  Recorte ruim → foto com cantos arredondados e borda branca.
- **Posição:** canto inferior esquerdo, **dentro da área do card da Shopee Vídeo** (x 35–780, y ≥ 1400) — padrão
  x 60–340, y 1440–1720 em 1080x1920 (×0,6667 em 720p). O card cobre a figurinha quando aparece; antes disso ela fica
  visível sem atrapalhar.
- É a **única exceção** à regra "nada abaixo de y ≈ 1340": a revisão deixa passar só ela.
- Nunca sobre produto, rosto, legenda, botão de compra (y 1155–1323) ou CTA. Do primeiro ao último quadro.
- Configurável: liga/desliga, recortar fundo ou não, tamanho P/M/G.

### 6.7 Lote
Vários links; status por item (buscando → aguardando escolha → montando → pronto | erro); Automático por padrão
(Manual abre a grade item a item); retomada; download individual ou ZIP + textos de post. No FindFlow local os
prontos vão para `_PARA_POSTAR` no J:, como hoje.

## 7. Montagem com filmagem real (diferenças em relação à montagem atual)

A montagem atual parte de 6 clipes do LTX (um por cena). No modo por link os clipes são **filmagem real**, então
a `findflow-edicao` vale inteira, com estes acréscimos (tudo do `/edit`):
- **Análise técnica de cada fonte:** HDR → SDR (seção 10.2 do `/edit`), VFR → `fps=30`, rotação.
- **Reenquadramento 9:16:** fonte vertical → `scale…increase,crop`; fonte horizontal → crop/pan seguindo o produto;
  fundo desfocado só em último caso.
- **Cortes:** na ação, descartando os quadros parados do início de cada trecho; planos de 0,4–2 s; **só cortes secos**
  (regra da `findflow-edicao`: nada de fade/dissolve/smoothleft); nunca quadro congelado nem foto parada como plano.
- **Look:** por nicho (seção 4 da skill), **não** o look de IA; igualar branco e exposição entre fontes diferentes.
- **Áudio original:** fala de avaliador/YouTube sai (a narração conduz); som real do produto pode ficar como foley baixo.
- **Zoom** limitado pela resolução da fonte (≈ largura útil ÷ 1080; acima disso `cas=0.3`).
- **Saída 720p:** mesmo plano em 720x1280 com todas as coordenadas ×0,6667.
- **Sem música comercial embutida**; opção "versão para som do app" (sem narração, cortada no ritmo).
- **1 vídeo final por produto** por padrão.

## 8. Produto vendável (PWA)

- **Interface:** tema escuro, uma cor de destaque, mobile-first; abas **Criar** e **Meus vídeos**; tela Criar com
  "Qual produto vamos transformar em vídeo?", campo de link com botão colar e dica de como copiar o link na Shopee,
  alternador 1 link / Lote, status ao vivo, **Configurações avançadas** recolhível (Manual/Automático, Anti-ban,
  recorte de fundo, 720p/1080p, duração, narração, fontes ativas, versão para som do app), grade de clipes, roteiro
  editável e botão **Gerar vídeo**. Reaproveita os tokens e componentes da `findflow-ui` (JS puro, sem build).
  Nome, logo e cores próprios — não copiar marca, logo nem textos do VideoShop.
- **Infra sem custo no início:** PWA no Cloudflare Pages/Vercel (grátis); API leve (fontes, downloads, narração,
  render reserva) num container na Oracle Cloud Always Free (conferir o limite atual de núcleos/RAM ao criar a conta);
  **renderização no aparelho** com ffmpeg.wasm (multithread com cabeçalhos COOP/COEP) e títulos/emoji desenhados com
  Canvas; contas e licenças no Supabase grátis. Arquivos temporários apagados após o download.
  Com muitos clientes, entra uma VPS paga coberta pelas vendas (o container só muda de máquina).
- **Venda:** login + chave de licença ativada por webhook da plataforma de pagamento; limite de aparelhos; painel de
  administração; Termos de Uso aceitos no primeiro acesso (o usuário é responsável pelo que publica).
- **Licenças a revisar antes de vender:** FFmpeg/ffmpeg.wasm (build LGPL ou cumprir a GPL se usar libx264), modelos de
  recorte (sem uso não comercial), CLIP (MIT), YuNet (Apache 2.0), yt-dlp (Unlicense), fontes (OFL).

## 9. Revisão automática de cada vídeo

Além da `checagemTecnica` atual: proporção 9:16, resolução escolhida, 30 fps, **duração 10–15 s**, −14 LUFS e
≤ −1 dBTP, nenhum quadro preto/congelado > 0,5 s, nenhum texto abaixo de y ≈ 1340, botão acima da máscara do card,
**figurinha dentro da área do card** e fora do produto/legenda, post sem preço com `#publi` por último.
No FindFlow local, a revisão pela folha de contato do Claude continua valendo.

## 10. Riscos

| Risco | Cuidado |
|---|---|
| Direitos de vídeos de terceiros (avaliações, YouTube) | Decisão do Luan: manter todas as fontes. Termos de Uso no vendável; trechos curtos misturados; vídeo do vendedor primeiro |
| Termos da Shopee/YouTube (coleta automatizada) | Ritmo baixo, cache, API oficial sempre que der, parar em captcha, upload como reserva |
| Bloqueio de IP do servidor (vendável) | Upload manual; no PC, o FindFlow local busca pela conexão de casa |
| edge-tts é serviço não oficial | Provedor de voz plugável com reserva testada |
| Render lento no celular | 720p padrão no celular, multithread, render no servidor como reserva |
| Conteúdo igual ao de outros afiliados | Mistura de fontes, cortes próprios, roteiro/títulos sorteados, figurinha |

## 11. Fases

- [x] **L0 — Base** (2026-12-02): branch `v2-link`; `src/link/` (`tipos.js` contratos + validação, `config.js`,
  `teste.js` Modo teste com clipes falsos do ffmpeg, `index.js`); padrões de `link_video` em `src/config.js` (sobrescrita
  no `config.json`, como no resto do projeto): automático, duração auto, 1080p, narração, roteiro "modelos", Anti-ban M,
  coleta 5–15 s e 60 páginas/dia. Pasta `<dia>/_link/NNN_produto/` ignorada pela esteira (teste). `testes/unit-link.js`
  (6 testes) + `npm run teste:unit`. Testes: unit 52/52, produção 21/21, painel 24/24.
- [x] **L1 — Shopee** (2026-12-02): `links.js` (lote, curto/completo/afiliado, redirecionamento até `/opaanlp/LOJA/ITEM`),
  `fonte-shopee.js` (API; **link de afiliado sempre gerado do link limpo**, nunca o colado; fora do programa → página +
  aviso "sem comissão"), `coleta.js` (Edge, perfil separado, sem login, 5–15 s, 60 páginas/dia, cache 7 dias, para em
  login/captcha), `baixar.js` (HLS pelo ffmpeg + ffprobe), `fonte-upload.js`, `item.js`, `adicionar.js`, `cli.js`.
  **Medido:** a Shopee exige login para abrir o produto ("Login Necessário", erro 90309999). **Decisão do usuário:
  sem login** → `fontes.anuncio: false` (padrão); vídeo do vendedor pelo upload manual. 5 links reais (completo,
  `-i.`, curto de afiliado, completo com rastreio de outro afiliado) resolvidos pela API, 1 foto cada; 5 páginas
  consumidas (2 sondagem + 3 teste). Testes: unit 62/62 (16 do link), produção 21/21, painel 24/24.
- [ ] **L1b — Extensão "Enviar ao FindFlow"** (decisão de 2026-12-02; antecipa o passo 2.8 do `plano-v2.md`, adaptado ao
  modo por link): extensão de navegador (Chrome/Edge, modo desenvolvedor, pasta `extensao/`) que põe o botão
  **"Enviar ao FindFlow"** na página de produto que o USUÁRIO abriu no navegador dele (logado). Ela só lê o que essa
  página já carregou (resposta da própria página com fotos e vídeo do vendedor; avaliações com mídia que o usuário
  abriu na tela) e manda para o painel local (`http://localhost:3333`, com token de pareamento), que baixa tudo para o
  item em `_link/` (vídeo do vendedor → clipe "anuncio"; vídeos das avaliações → clipes "avaliacao"; todas as fotos).
  **Nunca navega sozinha, nunca abre outras páginas, nunca faz requisições à Shopee por conta própria.** A coleta
  automática sem login (`coleta.js`) continua desligada.
- [ ] **L2 — Montagem com filmagem real** — **pré-requisito:** quando a Parte C (branch `v2-realismo`) for
  aprovada e entrar na `v2-1clique`, fazer merge da `v2-1clique` na `v2-link` ANTES de começar a L2 (traz imagem em
  tela cheia, leitura de rosto em imagem parada e cena longa sem congelar). Os prontos de `_link/` passam a entrar no
  mesmo `_PARA_POSTAR` (hoje o `gerarParaPostar` lista só os produtos da esteira). Escopo: seção 7 + `findflow-edicao`, com clipes escolhidos à mão; 1080p e 720p;
  revisão da seção 9. Pronto quando o vídeo do vendedor vira um vídeo de 10–15 s aprovado pelo Luan.
- [ ] **L3 — Roteiro, narração e legendas:** provedores "modelos" e "claude", duração pela complexidade, `src/voz.js`,
  karaokê.
- [ ] **L4 — Anti-ban:** recorte, figurinha e posição conferida com a máscara do card (captura para o Luan aprovar).
- [ ] **L5 — Avaliações e YouTube** — as avaliações com mídia ficam na página do produto, que exige login: com a
  decisão "sem login" da L1, os vídeos e fotos das avaliações chegam pela extensão da **L1b** (só as que o usuário
  carregou na página dele). A `fonte-avaliacoes` da L5 vira só o tratamento desses clipes (cortes, qualidade, marca
  d'água, deduplicação); a busca automática de avaliações sai do escopo. O YouTube continua como planejado: `fonte-avaliacoes`, `fonte-youtube` (Shorts → comuns, só trechos).
- [ ] **L6 — Análise e modo automático:** seção 6.2; comparação automático × escolha do Luan em 5 produtos.
- [ ] **L7 — Painel (skill `findflow-ui`):** na tela única, controle segmentado **Minerar | Por link**; campo de
  link(s) com colar e lote; grade de clipes (Manual); roteiro editável; prontos com Baixar/Copiar legenda;
  checklist de capturas da skill. Juntar na `v2-1clique` com todos os testes passando.
- [ ] **L8 — Pacotes:** extrair `src/link/` e as partes reaproveitadas para `packages/` (npm workspaces); o FindFlow
  passa a importar deles sem mudar o comportamento (testes iguais antes e depois).
- [ ] **L9 — PWA + servidor + render no navegador:** seção 8 (interface, `render-web`, render reserva no servidor).
  Pronto quando o mesmo link gera o mesmo vídeo no PC e no celular.
- [ ] **L10 — Deploy grátis e venda:** hospedagem, Supabase, licenças/webhook, Termos, revisão de licenças de software.

Ordem: L0–L7 já entregam o modo "Por link" no FindFlow do Luan (útil para o Top Achados desde já); L8–L10
transformam em produto.

## 12. Pendências para depois
- Nome, identidade visual, preço e modelo de venda do produto (pagamento único × assinatura) e plataforma de pagamento.
- Se entra, numa versão premium futura, um botão "Reescrever com IA" pago pelo Luan.
