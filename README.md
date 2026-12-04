# FindFlow — Esteira de vídeos de afiliado

Produz em massa vídeos verticais de produtos (1080x1920, 30fps) para **Shopee Vídeo / TikTok**:
narração com voz neural, legendas estilo TikTok, música, **2–3 versões por produto**
e uma pasta pronta para postar com todos os textos.

**Produção automática em 1 clique, tudo no seu PC:** minera os produtos na Shopee, escreve os roteiros
(Claude), gera o storyboard e anima as cenas na sua placa de vídeo (ComfyUI: Qwen Image 2.1 + LTX-2.3),
monta, guarda os vídeos no HD externo e separa para postar — com **modo noite** para os vídeos estarem
prontos de manhã. Não há APIs pagas nem custo por imagem/vídeo. Se o ComfyUI falhar, o vídeo sai com as
fotos do produto (zoom suave, "Ken Burns") — o lote nunca trava.

> **Situação atual:** tudo pode ser feito pelo **painel web** (`npm run painel` → http://localhost:3333)
> ou pelos comandos de terminal, que continuam funcionando.

---

## Como usar (interface nova — FindFlow 2, Fase 1)
1. Abra o app: `npm run app` (janela própria do Windows; o painel sobe junto). Também funciona no navegador:
   `npm run painel` → **http://localhost:3333**. Deixe o ComfyUI aberto para gerar os vídeos.
   Primeira vez: `npm install` (baixa o Electron; se a janela não abrir, rode `node node_modules/electron/install.js`) e
   `powershell -ExecutionPolicy Bypass -File scripts\criar-atalho.ps1` (atalho **FindFlow** na Área de Trabalho).
2. **Início**: a vitrine com os lançamentos de lojas oficiais da última busca (foto, loja, preço, comissão, vendas,
   nota de potencial e o **seu link de afiliado** com "Copiar link"). Clique em **Buscar novidades agora** para uma
   busca nova (até 30 min) ou cole um link em **Adicionar por link**.
3. Clique em **Gerar este** num produto, ou marque vários e clique em **Gerar selecionados (N)**.
4. **Produzir** mostra a fila (um por vez, na ordem): "Escrevendo o roteiro", "Criando imagens 3/6", "Animando
   cenas", "Editando", "Pronto". Dá para mudar a ordem, cancelar e tentar de novo.
5. **Meus vídeos**: Copiar post, Copiar link, Abrir pasta (abre o Explorer com o vídeo selecionado), Baixar e Marcar
   como postado. O **Painel** mostra vídeos por dia, por nicho, espaço no C:, a placa de vídeo e as vendas da Shopee.

> **LinkClip é um produto separado** (`C:\LinkClip`, repositório `luanps2/linkclip`). **O LinkClip não depende do FindFlow; o FindFlow consome `@linkclip/core`.**
> Aqui fica só a casca (`src/linkclip/`: tela + provedores pessoais: edge-tts, Claude deste PC, edição ffmpeg, Wan, pastas do FindFlow, sem licença nem créditos).
> Para trazer uma versão nova do core: `npm update @linkclip/core` e rodar `npm run teste:unit` e `npm run teste:app`.
> O pacote vem do GitHub Packages (`@luanps2/linkclip-core`, instalado com o apelido `@linkclip/core`); o token fica só no `%USERPROFILE%\.npmrc`:
> `//npm.pkg.github.com/:_authToken=SEU_TOKEN`. Sem ele, o `npm install` dá erro 401.

**LinkClip** (botão "LinkClip" no topo, ou "Abrir no LinkClip" num produto): cole o link (br.shp.ee ou o link longo),
escolha a qualidade (720p ou HD 1080p), o **anti-ban** e quantos vídeos (1 a 6) e clique **Gerar**.
- **De onde vêm as cenas** (nesta ordem): a) os **vídeos das avaliações** dos compradores + o **vídeo do vendedor**;
  b) sem vídeo nenhum: as fotos do produto **animadas com IA** (Wan, no seu PC, ~2 min por foto, até 4 fotos);
  c) último caso: as fotos com movimento suave. A tela mostra a **fonte** usada. Nada vem do YouTube.
- Com a **Shopee conectada** (botão "Conectar Shopee", login dentro do app de desktop), o app abre a página do produto
  (uma janela da Shopee aparece por alguns segundos, sem roubar o foco: não feche), desce até as avaliações, aplica o
  filtro **"Com Mídia"** e passa as páginas, com pausas, até ~30 vídeos. Se aparecer captcha, ele **para** e avisa na
  tela (fica com o que já tinha). Sem conectar, usa só a foto do anúncio e as cenas que você enviar.
- **Cenas do produto** (aparece depois de colar o link): todos os trechos com miniatura (passe o mouse para ver o
  trecho tocando) e a duração, filtros Vendedor / Avaliações / Fotos, marcar/desmarcar e arrastar para ordenar.
  **Só as marcadas entram no vídeo** (12 vêm marcadas: um trecho de cada vídeo, os melhores primeiro). Trechos com menos
  de 1 s, escuros, com tela preta, tremidos ou desfocados ficam de fora sozinhos (a tela diz quantos).
- **Anti-ban**: "Foto no 1º quadro" (a foto real do produto em tela cheia nos primeiros 0,5 s), "Figurinha no canto"
  (a foto numa figurinha arredondada no canto de baixo à esquerda, logo acima do botão de compra do Shopee Vídeo; com
  ela a legenda sobe e o botão "Compre aqui" anda para a direita) ou **"As duas"** (padrão).
- Em "Configurações avançadas": o roteiro (escrito pela IA, editável), voz, gancho visual, textos na tela, legendas,
  música e duração (12, 15 ou 20 s). Cada vídeo sai diferente; a partir de 2, um é "só música". O emoji do título e do
  post vem do que o produto é (☕ garrafa de café, 👟 tênis…). Os vídeos vão para **Meus vídeos** (LinkClip).

A busca de novidades **não roda sozinha**: para buscar (e produzir) toda noite, ligue em **Configurações**.
A tela antiga continua em Configurações → "Modo avançado".

## Sumário
1. [Instalação (uma vez só)](#1-instalação-uma-vez-só)
2. [Produção automática (1 clique)](#produção-automática-1-clique)
3. [Usando pelo painel (recomendado)](#usando-pelo-painel-recomendado)
4. [Fluxo do dia a dia pelo terminal (resumo)](#2-fluxo-do-dia-a-dia-resumo)
5. [Passo a passo do dia pelo terminal](#3-passo-a-passo-do-dia)
6. [Conferir e publicar](#4-conferir-e-publicar)
7. [Testar (Modo teste e exemplo)](#5-testar-modo-teste-e-exemplo)
8. [Personalizar (config.json)](#6-personalizar-configjson)
9. [Problemas comuns](#7-problemas-comuns)
10. [Regras importantes](#8-regras-importantes)
11. [Referência técnica](#9-referência-técnica)
12. [Roteiro de evolução](#roteiro-de-evolução)
13. [Histórico de mudanças](#histórico-de-mudanças)

---

## 1. Instalação (uma vez só)

Você precisa de: **Node.js**, **Python** com o pacote **edge-tts**, **ffmpeg** e, para as imagens e os
clipes, o **ComfyUI** portátil com os modelos Qwen Image 2.1 e LTX-2.3 (placa de vídeo NVIDIA).

**1.1 — Abra o terminal na pasta do projeto**
No VS Code: menu *Terminal → Novo Terminal*. Ou no Explorer, clique com o botão direito na pasta
do projeto (`C:\FindFlow\app`) → *Abrir no Terminal*.

**1.2 — Confira se está tudo instalado** (cole um por vez):
```powershell
node -v                      # deve mostrar v20 ou mais novo
python --version             # deve mostrar Python 3.x
ffmpeg -version              # deve mostrar "ffmpeg version ..."
python -m edge_tts --version # deve mostrar "edge-tts 7.x"
```

**1.3 — Se algum faltar:**
| Falta | Como instalar |
|---|---|
| Node.js | baixe a versão LTS em https://nodejs.org |
| Python | https://www.python.org (marque *"Add Python to PATH"* na instalação) |
| edge-tts | `python -m pip install edge-tts` |
| Gráficos e rostos (títulos com emoji, título fora do rosto) | `python -m pip install pillow numpy fonttools opencv-python-headless` |
| Tempos das palavras (faster-whisper) | ambiente `C:\FindFlow\ia-venv` com `faster-whisper` (sem ele, a legenda usa a divisão proporcional) |
| ffmpeg | `winget install Gyan.FFmpeg` e depois feche e abra o terminal |

**1.4 — Instale as dependências do painel** (uma vez, na pasta do projeto):
```powershell
npm install
```

A narração usa o serviço de voz da Microsoft: **precisa de internet**.

**1.5 — Baixou o projeto do git?** O repositório traz só o código. Não vêm junto (veja o `.gitignore`):
`node_modules/` (rode `npm install`), os produtos e vídeos, `entrada/produtos.txt`, `logs/`,
as **músicas** de `assets/musicas/` e as **fontes** de `assets/fontes/` — coloque as suas nessas pastas.
Para testar sem material real, use o [Modo teste](#5-testar-modo-teste-e-exemplo).

**1.6 — Chaves da Shopee (para a mineração)** — copie o modelo e preencha:
```powershell
copy .env.exemplo .env
notepad .env
```
| Chave | Onde conseguir | Para quê |
|---|---|---|
| `SHOPEE_APP_ID` e `SHOPEE_APP_SECRET` | portal de afiliados da Shopee → **Open API** | minerar produtos e gerar os links de afiliado |

O `.env` **nunca vai para o git**. Sem as chaves, a mineração fica de fora: cadastre os produtos à mão
(aba **Novos produtos**) ou use o **Modo teste**. A aba **Configurações** mostra se as chaves estão configuradas.

---

## Produção automática (1 clique)

```
 Minerar (Shopee) → fotos → roteiros + storyboard (Claude) → 6 imagens (seu PC: Qwen)
   → clipes das cenas (seu PC: LTX) → narração → montar → HD externo + _PARA_POSTAR → relatório
```

**Pelo painel:** aba **Hoje** → **▶ Produzir o dia**. Antes de começar aparece a estimativa de tempo
(*"~18 min no seu PC"*, pelos tempos medidos). Cada etapa mostra o andamento ao vivo; no fim, o relatório
traz produtos, imagens, clipes, vídeos, falhas e tempo (também em `relatorio.txt` do dia).
Marque **Modo teste** para conferir a esteira em ~1 minuto, sem usar a placa de vídeo.

**Pelo terminal:**
```powershell
node src/produzir.js                 # mostra a estimativa e pergunta antes
node src/produzir.js --estimar       # só a estimativa
node src/produzir.js --qtd 5         # quantos produtos minerar
node src/produzir.js --noite         # lote completo, sem perguntas (veja "Modo noite")
node src/produzir.js --teste         # Modo teste: produtos de exemplo, imagens/clipes de mentira
node src/produzir.js --auto          # sem perguntas (para o agendamento)
```

**Se cair no meio** (internet, PC desligou…): rode de novo / clique de novo. Cada etapa pula o que já
está pronto — imagens e clipes já gerados **não são feitos de novo**. Se o material de um produto mudou
depois do vídeo (ex.: o ComfyUI estava fechado e as imagens vieram depois), o vídeo é **remontado sozinho**.

### As etapas
| Etapa | O que faz |
|---|---|
| **Minerar** | **Só lojas oficiais.** Usa os finalistas da mineração da noite (`dados/finalistas.json`, até 20 h); sem eles, faz uma rodada curta (30 min) antes. Os finalistas vêm do catálogo completo das lojas e do feed da Shopee (produtos **NOVOS**), com filtros (vendas ≤ 10, comissão ≥ 12%, nota ≥ 4,5 ou sem nota, categorias) e a **pontuação oportunidade** (0–100). **Produto já divulgado nunca se repete.** Baixa a foto e cria os produtos do dia; o link de afiliado é curto e tem **um por versão** (subId). **Sem a chave da Shopee**, entram só os produtos que você cadastrar (ou os de exemplo, no Modo teste). |
| **Roteiros** | O Claude segue a skill **findflow-storyboard**: decide o **formato** de cada produto (pessoa usando, primeira pessoa/UGC ou só o produto) com o motivo, o público e o perfil da pessoa, escolhe a **folha de modelo** que combina, define **12 s** (produto simples) ou **15 s** (complexo), o **ambiente** (`ambiente_en`, o cômodo vazio) e o **estado do produto** em cada cena. 6 cenas (gancho, problema, detalhe, benefício, prova, CTA) e **2 versões** — o problema vem **sempre antes** da solução. Narração honesta (nada de "eu comprei"), CTA para o **carrinho** ("Toca no carrinho aqui embaixo"), título na tela diferente da fala, 1 emoji do produto por título, sem preço. Roteiro com erro: o Claude tenta mais uma vez; se continuar, o produto fica "precisa de roteiro". |
| **Imagens** | **Primeiro todas as imagens** (só o modelo de imagem na GPU), em **1024×1792**, 2 variações por cena. **A placa de ambiente sai primeiro** — o cômodo **vazio**, conferido pelo Claude — e vira referência de todas as cenas: mesmo cômodo e mesma luz, sem copiar pose nem enquadramento. Referências enviadas: foto real do produto (`image_1`), **folha da modelo** quando há pessoa (`image_2`), placa de ambiente (`image_3`). Prompts com realismo (foto de celular, casa real) e física (nada flutua, nada duplica, escala real). Depois o **Claude é o juiz** das variações (1 chamada por produto). Prancha `storyboard/prancha.jpg` com as 6 imagens numeradas e legendadas. |
| **Clipes** | **Depois**, todos os clipes (só o modelo de vídeo na GPU): `clipes/cenaN.mp4` (sem áudio), com o estado do produto e as restrições de física no prompt. **Juiz de vídeo:** o Claude olha 3 quadros (início, meio, fim) de cada clipe contra a foto real e a folha da modelo — clipe com defeito é **refeito com outro seed**; reprovado de novo, a cena usa a imagem com zoom suave. Com **"Gerar trilha"**, a música é gerada aqui também (ACE-Step), antes da voz. |
| **Montar / Postar** | Segue a skill **findflow-edicao**: voz da versão **numa passada só** (tempos das palavras pelo faster-whisper), duração **exata** de 12 ou 15 s, **títulos com emoji** (fonte arredondada, pop em cascata, linha-chave na cor do nicho), legenda karaokê de 1–3 palavras, **botão de compra** laranja (com "DESCONTO EXCLUSIVO" só se a Shopee mostrar desconto real), **cortes secos** com transição só entre blocos (nunca dissolve), efeitos (whoosh, pop, caixa), cor suave por nicho, master −14 LUFS, H.264 CRF 18. Gera **capa** (`capa_vN.jpg`) e **folha de contato** (`folha_vN.jpg`), que o **Claude revisa** (títulos, emoji, área do card) — erro conhecido é corrigido e exportado de novo. Vídeos no **HD externo** e `_PARA_POSTAR` (com a capa ao lado). O `post_vN.txt`: `🤖 Nome do anúncio 🧹 #hashtags #publi` + link. |

**Fallback único:** se o ComfyUI estiver fechado (e não abrir sozinho) ou um job falhar 2 vezes, a cena usa
a **foto do produto com Ken Burns** — o produto mostra o aviso e o lote **nunca trava**.

### Seu PC (ComfyUI)
- O ComfyUI portátil fica em `C:\IA\ComfyUI_windows_portable` (`comfy.pasta`). Com **"Abrir o ComfyUI sozinho"**
  ligado, a produção abre o `run_nvidia_gpu.bat` se ele estiver fechado e espera ficar pronto.
- Workflows em formato API na pasta `comfy/`: imagens `qwen_storyboard_api.json`; clipes `wan22_i2v_api.json`
  (**Wan 2.2 14B + Lightning, o padrão**) e `ltx_i2v_api.json` (LTX-2.3); fala com a boca sincronizada
  `ltx_ia2v_api.json` (LTX); quadro inicial→final `wan22_flf2v_api.json` / `ltx_flf2v_api.json`.
  **Qual nó recebe o quê** está em `comfy/mapa.json`. Template novo do ComfyUI → `node scripts/comfy/converter.mjs
  <template.json> comfy/<nome>_api.json` (converte o formato da interface, com subgrafos, para o formato API).
- **Modelo dos clipes** (Configurações → "Modelo dos clipes"): Wan 2.2 (padrão — no A/B foi o único que mexeu
  escovinha, bebida e tecido de forma coerente; ~95 s por clipe em 576×1024) ou LTX-2.3 (704×1216). Todos os clipes
  recebem o mesmo acabamento (leve nitidez + grão fino), para o clipe da fala não destoar.
  **Não apague os arquivos do LTX:** a fala com a boca sincronizada roda nele.
- Qualidade: imagens 1024×1792 (padrão) ou 768×1344 (rápida); clipes Wan 576×1024 / LTX 704×1216 (padrão) ou
  480×832 / 512×896 (rápida), 2–3 s cada. **Cenas animadas:** todas ou só o gancho. Imagens e fotos entram sempre em
  **tela cheia** (cortadas em 9:16), nunca "em quadro" com fundo desfocado.
- **O Claude confere as imagens e os clipes:** nas imagens, refaz a cena quando a pessoa não é a da folha, a roupa foge
  do figurino, o espelho é impossível, as mãos ficam "pairando" (POV) ou o produto sai errado. Nos clipes, dá nota de
  realismo (1 a 10) olhando 8 quadros e um mapa de movimento; abaixo de 7 refaz — e, se o defeito já estava na imagem,
  refaz a imagem e o clipe. Reprovado 3 vezes: **com pessoa, a cena sai do vídeo** (a fala vai para a cena vizinha,
  no máximo 2 por vídeo); sem pessoa, entra a foto real limpa do anúncio em tela cheia (ou a imagem).
- **Placa de ambiente** (o cômodo vazio que mantém a mesma sala em todas as cenas): feita só pelo texto do ambiente,
  sem a foto do produto (antes o Qwen punha o produto no cômodo "vazio").
- **Pessoa falando na câmera:** nos vídeos com pessoa (15 s), o gancho e a prova saem do peito para cima e a modelo
  fala 3–4 s da narração, com a boca sincronizada com a voz (LTX IA2V, 576×1024). Em corpo inteiro (rosto menor que
  14% da altura) fica o clipe normal. A roupa completa da modelo vem do campo `figurino_en` do roteiro.
- **Animar até um quadro final** (aba Material, em cada cena): você escreve o que muda no fim ("o robô andou até a
  janela"); o Qwen faz o quadro final e o Wan anima de um ao outro. Use só quando o cenário fica igual.
- Música gerada (opção "Gerar trilha"): workflow `comfy/ace_musica_api.json` com o **ACE-Step 1.5** (licença MIT,
  modelo `ace_step_1.5_turbo_aio.safetensors` em `models/checkpoints`); ~10 s por trilha.

### Premium (Google Flow) — opcional
Desligado por padrão (`premium.ativo`). Ligado, a produção escreve para os 1–2 melhores produtos do dia um prompt
pronto para o **Google Flow** (Veo 3.1 Lite, 8 s). Na aba **Material**, no card **Premium (Flow)**:
1. **Copiar prompt** e colar no Flow, anexando a foto do produto (imagem 1) e a folha da modelo (imagem 2) — os links
   estão no card;
2. baixar o vídeo que o Flow gerar e **soltar no card**;
3. o FindFlow edita no padrão dos outros vídeos (títulos, legendas, botão de compra, som) e coloca o
   `final_premium.mp4` em **Prontos para postar**. Sem ligar o modo, o botão "Gerar prompt do Flow" não aparece.

### Voz, música e folhas de modelo
- **Voz da narração: edge-tts (Microsoft, pt-BR).** Com pessoa no vídeo, a voz é a da **folha de modelo**
  (`voz_edge` no `modelos.json`: Francisca, Thalita ou Antonio) e é a mesma nas versões; sem pessoa, **Francisca**
  (Configurações → Vozes e música). A narração de cada versão é gerada **inteira de uma vez** (soa mais natural) e os
  tempos de cada palavra vêm do **faster-whisper** (legenda karaokê e cortes no ponto certo), no `C:\FindFlow\ia-venv`.
  A voz usada fica no roteiro (`voz_usada`) e no card.
  - *Testado e reprovado (2026-11-29):* Qwen3-TTS 1.7B (VoiceDesign, CustomVoice, clonagem) e Kokoro — soam como
    português de Portugal; saíram da esteira. *Futuro opcional:* clonagem com o Qwen3-TTS Base a partir de uma gravação
    de voz brasileira do próprio usuário (com consentimento) — o modelo Base ficou em `C:\FindFlow\ia-modelos`.
- **Música de fundo** (padrão: **sem música**, só voz e efeitos): "Gerar trilha" (no estilo do nicho, na duração exata)
  ou **"Minhas músicas"** (Configurações → Minhas músicas: envie mp3/wav com nome e estilo; cada versão sorteia uma do
  estilo do produto). Dá para mudar **por produto** na aba Material. A música sempre abaixa sob a voz.
- **Folhas de modelo** (`C:\FindFlow\modelos`): uma imagem por modelo (rosto, corpo, mãos) + `modelos.json` com o perfil
  (idade, estilo, nichos, voz). Para acrescentar uma, coloque o PNG na pasta e um item com o mesmo nome no `modelos.json`.
  O painel de texto da folha é cortado antes de ir para a IA (nenhum texto vaza para a imagem).
- Ao postar: **ative o rótulo de conteúdo gerado por IA e marque o produto** (o lembrete está em cada card da aba Postar).
- **Opções de imagem por cena** (1–3, padrão 2): o Claude escolhe a melhor sozinho; você pode trocar clicando na miniatura (aba Material).
- O FindFlow apaga da pasta `output` do ComfyUI tudo o que já baixou, e avisa se o **C:** tiver menos de 30 GB livres.
- No topo do painel: **"PC pronto · X GB livres"** (memória de vídeo) e o espaço livre do C: e do HD externo.
  Em Configurações → **Desempenho do PC**: tempo médio de cada imagem, clipe e montagem, e quantos produtos cabem numa noite.

### Agenda noturna (mineração + produção, sem disputar a GPU)
Configurações → **Agenda noturna** → ligue **Rodar sozinho toda noite**, ajuste os horários e clique **Salvar**
(o painel registra a tarefa no Agendador do Windows). Padrão:

| Janela | Padrão | O que roda |
|---|---|---|
| **Mineração** | 1h–4h | feed DELTA da Shopee (NOVOS · feed) + releitura das lojas oficiais em rodízio (NOVOS · releitura) → filtros → pontuação → finalistas |
| **Produção** | 4h–8h | roteiros (Claude) → imagens → clipes (ComfyUI) → montagem, com quantos produtos **cabem na janela** (pelos tempos medidos) |

- As duas rodam **em sequência**: a produção só começa depois que a mineração termina (a GPU fica livre).
- Durante as tarefas o PC **não suspende nem hiberna** (o FindFlow segura o PC acordado e solta no fim).
- **Relatório da noite:** `relatorio_noite.txt` na pasta do dia (o que rodou, horários, NOVOS do feed e da
  releitura, finalistas, vídeos, falhas) e as últimas noites em Configurações → Agenda noturna.
- Ao terminar, **hiberna** (em 60 s) ou **desliga** o PC (em 2 min; cancele com `shutdown /a`), se escolhido em
  Configurações → **Modo noite**. Padrão: deixar ligado.
- O PC precisa estar **ligado ou em suspensão** (a tarefa acorda o PC; em Opções de energia, deixe
  "Permitir temporizadores de ativação" ligado) e **com você logado** (tela bloqueada serve).
- Testar agora, sem esperar a noite: `node src/noite.js --agora` (ou `--agora --teste`, sem API e sem GPU).
- Pelo PowerShell (sem o painel): `powershell -ExecutionPolicy Bypass -File scriptsagendar.ps1 -Noite -Hora 01:00`.
  Remover: `scriptsdesagendar.ps1`.

### Onde ficam os arquivos (SSD e HD externo)
| O quê | Onde | Config |
|---|---|---|
| Lote em andamento (fotos, storyboard, clipes, renders) | **SSD** `C:\FindFlow\trabalho\<dia>\` | `armazenamento.trabalho` |
| Vídeos prontos, posts, roteiro, prancha + `_PARA_POSTAR` | **HD externo** `J:\FindFlow\videos\<dia>\` | `armazenamento.final` |
| Dias com mais de 7 dias | `J:\FindFlow\arquivo\<dia>\` | `armazenamento.arquivo`, `arquivar_apos_dias` |

- Ao terminar cada produto, os vídeos são **copiados e conferidos** (tamanho + duração) e **só então** apagados do SSD,
  junto com os clipes, imagens e renders. Ficam no SSD: roteiro, posts e a prancha.
- **HD desconectado:** os vídeos ficam no SSD, o painel avisa ("HD externo desconectado") e eles são movidos
  sozinhos quando o HD voltar (o painel confere a cada minuto). Nunca se perde um vídeo.
- Os dias antigos são arquivados no HD ao iniciar uma produção (`arquivar_automatico`).

### Revisar antes dos clipes (opcional)
Com **Pausar para revisar o storyboard** ligado (Configurações), a produção para depois das imagens.
Veja as pranchas na aba **Material**, clique **Refazer** numa imagem ruim (gera só ela) e depois
**▶ Continuar** na aba Hoje. Não vale para a produção agendada.

### Agendar só a produção (sem mineração)
```powershell
powershell -ExecutionPolicy Bypass -File scriptsagendar.ps1 -Hora 03:00
```
Roda `node src/produzir.js --auto` todo dia nesse horário (sem a janela de mineração). Prefira a **Agenda
noturna** acima. Testar agora: `Start-ScheduledTask -TaskName "FindFlow - Produzir o dia"`. Log em `logs<dia>.log`.

---

## Usando pelo painel (recomendado)

**Abrir:** na pasta do projeto, rode
```powershell
npm run painel
```
e abra **http://localhost:3333** no navegador. Deixe essa janela do terminal aberta enquanto usa
(Ctrl+C fecha o painel). O painel só aceita acesso deste computador.

No topo: o **dia de trabalho** (padrão: hoje — mude para ver/editar outro dia) e os indicadores
do **PC (ComfyUI)**, do **espaço em disco**, da **montagem** e do **Claude**.

### O dia a dia pelas abas
| # | Aba | O que fazer |
|---|---|---|
| 0 | **Hoje → Produzir o dia** | Faz tudo sozinho (veja [Produção automática](#produção-automática-1-clique)). As abas abaixo servem para fazer cada etapa à mão ou revisar. |
| ★ | **Minerar** | Busque na Shopee (ou nos exemplos do Modo teste): a tabela mostra pontos, vendas, nota e comissão. Os melhores já vêm marcados; ajuste e clique **Criar produtos** (baixa a foto e gera os links). |
| 1 | **Novos produtos** | Preencha nome, preço (só registro), link e observações — ou cole várias linhas `nome \| preço \| link \| observações`. Clique **Criar produtos**. |
| 2 | **Roteiros** | Clique **Gerar roteiros do dia**: o Claude escreve o roteiro (storyboard + 2 versões) de cada produto sem roteiro; o andamento aparece no log. Depois, clique num produto para **ver e editar** cada versão (cenas, voz, emojis e hashtags do post) e os prompts e as legendas das 6 imagens, e **Salvar** — preço é bloqueado e a duração estimada aparece. |
| 3 | **Material** | **Fotos do produto:** arraste para a área do card (ou clique para escolher); passe o mouse numa miniatura e clique ✕ para remover. **Storyboard:** as 6 imagens geradas, a prancha, as opções de cada cena e **Refazer** (gera de novo só aquela imagem). |
| 4 | **Montagem** | Clique **Montar vídeos do dia**. Cada versão tem sua barra de progresso e o log mostra tudo ao vivo. Versões prontas são puladas. **Refazer** gera de novo um vídeo específico. Só roda uma montagem por vez (nem pelo painel, nem pelo terminal ao mesmo tempo). |
| 5 | **Postar** | Os vídeos prontos, na ordem. Assista à prévia, **Copiar legenda** (emoji + nome + emoji + hashtags + #publi), **Copiar link**, **Baixar vídeo** e, depois de publicar, **Marcar como postado**. |
| 6 | **Hoje** | Botão **Produzir o dia**, estimativa de tempo, etapas ao vivo, relatório e o resumo do dia: produtos, vídeos prontos, pendentes, com erro e postados, e o que falta em cada produto. |
| 7 | **Histórico** | Vídeos feitos e postados por dia. Clique num dia para abri-lo. |
| 8 | **Configurações** | Quantidade de produtos, palavras-chave, faixa de preço, filtros, versões, Modo teste, qualidade das imagens e dos clipes, pastas, modo noite, vozes e música — sem abrir arquivos. Mostra se as chaves da Shopee estão configuradas. |

> **Sobre "Gerar roteiros do dia":** o painel executa o Claude Code (a extensão do VS Code já traz o
> programa — o painel o encontra sozinho). Ele usa **a sua conta do Claude**. Por segurança, o Claude
> só pode ler o projeto, escrever na pasta de trabalho e rodar `node src/validar.js`.
> Se aparecer "Claude não encontrado", defina o caminho do `claude.exe` em `config.json → claude.caminho`.

---

## 2. Fluxo do dia a dia (resumo)

```
 1. entrada/produtos.txt        você lista os produtos do dia (ou deixe a mineração escolher)
 2. node src/novo.js            cria as pastas dos produtos
 3. fotos do produto            copie para fotos\ (ou arraste na aba Material)
 4. "gerar roteiros do dia"     você pede ao Claude: storyboard + 2–3 versões
 5. node src/produzir.js        imagens e clipes no ComfyUI + montagem (pula o que já existe)
 6. _PARA_POSTAR/               vídeos numerados + postar.txt com todos os textos
```

---

## 3. Passo a passo do dia

### Passo 1 — Liste os produtos em `entrada/produtos.txt`
Uma linha por produto, separando os campos com `|`:
```
nome | preço | link_afiliado | observações (opcional)
```
Exemplo (há um modelo pronto em `entrada/produtos.exemplo.txt`):
```
Mini Liquidificador Portátil USB | R$ 59,90 | https://s.shopee.com.br/XXXX | 6 lâminas, recarrega no USB, +10 mil vendidos, nota 4.8
Organizador de Gaveta Kit 6 | R$ 24,90 | https://s.shopee.com.br/YYYY | encaixa em qualquer gaveta
```
- Linhas vazias e linhas começando com `#` são ignoradas.
- **Observações** ajudam muito o roteiro: diferenciais, nº de vendas, nota, para quem é.
- O preço fica só registrado — **ele não aparece no vídeo** (veja [Regras](#8-regras-importantes)).

### Passo 2 — Crie as pastas
```powershell
node src/novo.js
```
Cria `C:\FindFlow\trabalho\<hoje>\003_mini-liquidificador-portatil-usb\` (numeração continua a do dia) com
`produto.json`, a pasta `fotos\` e o status **aguardando material**.
- Produto repetido no mesmo dia (mesmo link ou nome) não é criado de novo.
- O `produtos.txt` é renomeado para `produtos_<dia>_processado.txt`, para não rodar duas vezes.
- Outro dia: `node src/novo.js --dia 2026-11-26`.

### Passo 3 — Coloque as fotos do produto
Copie as fotos do anúncio para `fotos\` de cada produto (ou arraste na aba **Material**).
A **primeira foto** é a referência das imagens geradas: use uma foto nítida do produto inteiro.
Uma segunda foto com o logo/detalhe em close ajuda o produto a sair fiel.

### Passo 4 — Peça ao Claude: **"gerar roteiros do dia"**
No Claude Code (nesta pasta), escreva **gerar roteiros do dia**. Para cada produto sem roteiro ele cria o
`roteiro.json` com o **storyboard** (6 imagens) e **2 ou 3 versões** (ganchos, ordem das cenas e vozes
diferentes), 12–15 s cada. As regras que ele segue estão no `CLAUDE.md`. Para conferir os roteiros:
```powershell
node src/validar.js --dia 2026-11-25
```

### Passo 5 — Gere as imagens, os clipes e os vídeos
```powershell
node src/produzir.js --dia 2026-11-25 --qtd 5     # 5 = quantos produtos você criou
```
Os produtos que já têm roteiro pulam essa etapa; a produção faz as imagens, os clipes e a montagem.
Use `--qtd` com o número de produtos do dia (ou desligue "Minerar produtos automaticamente" em
Configurações): senão a mineração completa o dia até a quantidade configurada. Para montar **sem** gerar imagens (só com as fotos, Ken Burns):
```powershell
node src/montar.js --dia 2026-11-25
```
- Monta **2 produtos ao mesmo tempo** (ajuste em `config.json → workers` ou `--workers 3`).
- Cada produto gera `final_v1.mp4`, `final_v2.mp4`… e `post_v1.txt`, `post_v2.txt`….
- **Retomada automática:** se cair no meio (luz, Ctrl+C), rode o mesmo comando: o que já tem
  `final_vN.mp4` é pulado. Para refazer tudo: `--refazer`.
- Produtos sem roteiro ou sem imagens aparecem como **aguardando** (não são falhas).
- Um produto só: `node src/montar.js "C:\FindFlow\trabalho\2026-11-25\003_mini-liquidificador-portatil-usb"`.

No fim da montagem aparece o resumo:
```
==================== RESUMO ====================
Produtos: 5  (ok: 4 | aguardando: 1 | com falha: 0)
Vídeos gerados agora: 2   já prontos (pulados): 6   falhas: 0
  ✔ 003_mini-liquidificador-portatil-usb — v1 já pronto, v2 já pronto, v3 13.13s
  ...
Aguardando (não são falhas):
  … 005_luminaria-led-de-mesa-dobravel — sem imagens (fotos/ ou storyboard/)
Para postar: 8 vídeo(s) em ...\2026-11-25\_PARA_POSTAR
Tempo total: 26s
================================================
```

---

## 4. Conferir e publicar

Tudo pronto fica em **`J:\FindFlow\videos\<dia>\_PARA_POSTAR\`** (ou na pasta de trabalho, se o HD estiver desconectado):
```
01_mini-liquidificador-portatil-usb_v1.mp4
02_mini-liquidificador-portatil-usb_v2.mp4
03_organizador-de-gaveta-kit-6_v1.mp4
...
postar.txt     ← legenda + hashtags + link de cada vídeo, na mesma ordem
```
Poste o vídeo `01_…` com o texto do bloco `01_…` do `postar.txt`, e assim por diante.
A pasta é refeita a cada montagem (não guarde arquivos seus dentro dela).

Em cada pasta de produto também ficam `final_vN.mp4`, `post_vN.txt` e o `status.json`.
Na pasta do dia, `resumo.json`. Histórico detalhado em `logs\AAAA-MM-DD.log`.

---

## 5. Testar (Modo teste e exemplo)

**Modo teste** — a esteira inteira em ~1 minuto, sem a placa de vídeo e sem chaves:
```powershell
node src/produzir.js --teste --dia 2030-01-01 --qtd 2
```
(ou marque **Modo teste** na aba Hoje). Usa produtos de exemplo, roteiro pronto (sem o Claude) e imagens/clipes
de mentira desenhados na hora. **Não grava no histórico da mineração.** Use um dia de teste (2030-…) e apague
a pasta do dia no fim.

**Só a montagem** — dois produtos de exemplo com fotos de teste e roteiro (cenas com Ken Burns):
```powershell
node src/exemplo/criar-exemplo.js --dia 2030-01-01
node src/montar.js --dia 2030-01-01
```
O **002** tem acentos e espaços no nome (testa os caminhos no Windows). Se `assets\musicas` estiver vazia,
cria uma música de teste.

**Testes automáticos no navegador** (com o painel aberto em outra janela):
```powershell
npm run teste:producao -- --dia 2030-01-02            # Modo teste: configurações, minerar, produzir, material, postar
npm run teste:painel -- --dia 2030-01-03 --sem-claude # novos produtos, editor, fotos, montagem, postar, histórico
```
Sem `--sem-claude`, o teste do painel usa o Claude de verdade para escrever o roteiro.

---

## 6. Personalizar (`config.json`)

| Quero… | Altere |
|---|---|
| Montar mais/menos vídeos ao mesmo tempo | `workers` (padrão `2`; cada worker usa bastante CPU) |
| Vozes usadas nas versões (quando o roteiro não diz) | `vozes_variacao` |
| Voz padrão (roteiro de 1 versão) | `voz_padrao` |
| Modo **Por link** (em construção): modo, duração, resolução, narração, roteiro, fontes, Anti-ban, coleta | `link_video` — `modo` (`automatico`/`manual`), `duracao` (`auto` = 10/12/15 s pela complexidade, ou fixa), `resolucao` (`1080p`/`720p`), `roteiro` (`modelos`/`claude`), `antiban.tamanho` (P/M/G), `coleta.ritmo_seg` e `coleta.max_paginas_dia` (padrão 5–15 s e 60 páginas) |
| Fala mais rápida/lenta | `velocidade_fala` (ex.: `"+15%"`, `"-5%"`) |
| Texto do topo maior/menor | `texto_tela.tamanho` |
| Legenda mais alta/baixa na tela | `legenda.margem_inferior` (maior = mais alto) |
| Cor da palavra destacada | `legenda.cor_destaque` (ex.: `"#00E5FF"`) |
| Mais/menos palavras por vez na legenda | `legenda.palavras_por_bloco`, `legenda.max_caracteres_bloco` |
| Caixa atrás da legenda | `legenda.caixa` (`true`/`false`), `legenda.opacidade_caixa` (`0.5` = 50%) |
| Área livre embaixo (interface do app) | `zona_segura_inferior_pct` (padrão `15`) |
| Música mais alta/baixa | `musica.volume` (ex.: `0.10` a `0.25`) |
| Desligar a música | `musica.ativa: false` |
| Zoom nas fotos (Ken Burns) | `ken_burns.zoom_maximo` (ex.: `1.10` a `1.25`) |
| Gancho sem clipe (zoom e texto) | `gancho_sem_clipe.zoom_final`, `duracao_zoom_seg`, `escala_texto`, `cor_texto` |
| Tipo de transição | `transicao.tipo`: `"xfade"`, `"zoom_punch"` ou `"nenhuma"` |
| Duração/estilo da transição | `transicao.duracao_seg` (`0.2`), `transicao.efeito_xfade` (`"fade"`, `"slideleft"`…) |
| Qualidade/tamanho do vídeo | `video.crf` (menor = melhor), `video.maxrate` / `video.bufsize` |
| Apagar arquivos temporários | `manter_trabalho: false` |
| Produtos por dia / palavras-chave | `mineracao.quantidade`, `mineracao.palavras_chave`, `mineracao.categorias` |
| Filtros da mineração | `mineracao.nota_minima`, `vendas_minimas`, `comissao_minima_pct`, `faixa_preco` (`min`, `max`, `bonus`, `filtrar_fora`), `max_por_categoria`, `dias_sem_repetir` |
| Busca por lojas (v2) | `mineracao.lojas`: `atualizar_dias` (7), `paginas_lista` (6), `intervalo_ms` (1500). Loja oficial (`shopType [1]`) é **obrigatória** (regra fixa) |
| Catálogo e NOVOS (v2) | `mineracao.catalogo`: `por_rodada` (120 lojas, rodízio; medido: ~88 s por loja), `minutos` (180 por rodada), `max_paginas` (400), `novo_exige_id_maior` (true), `novo_max_dias` (14), `horas_validade` (20 h: a produção usa os finalistas da noite), `minutos_sem_noite` (30) |
| Feeds da Shopee (v2) | `mineracao.feeds`: `ativo` (true), `nomes` (vazio = todos), `minutos` (40 por rodada), `max_consultas` (300 candidatos completados pela API). Dão nome às categorias e são fonte extra de NOVOS |
| Agenda noturna (v2) | `agenda`: `ativa` (false), `mineracao` (01:00–04:00), `producao` (04:00–08:00) — pelo painel em Configurações → Agenda noturna |
| Filtros de oportunidade (v2) | `mineracao.oportunidade`: `vendas_maximas` (10; 0 permitido), `comissao_minima_total_pct` (12), `nota_minima` (4,5; sem nota passa), `topo_pct` (10), `categorias_preferidas` / `categorias_bloqueadas` (ids `productCatIds`) |
| Pontuação oportunidade (v2) | `mineracao.pontuacao_oportunidade`: `pesos` (comissão R$ 30 · extra do vendedor 20 · NOVO 15 · topo da loja 5 · vendas 10 · potencial 20), `comissao_rs_cheia` (30), `extra_pct_cheio` (30), `faixa_preco` (30–200, fora ×0,85), `categoria_preferida` (×1,1), `nota_loja` (< 4,5 ×0,9), `potencial` (`ativo`, `quantidade` 50), `max_por_loja` (2 finalistas por loja) |
| Pesos da pontuação | `mineracao.pontuacao` (`peso_comissao`, `peso_vendas`, `peso_nota`, `vendas_escala`: `"log"` ou `"linear"`) |
| Não minerar (só os produtos que eu cadastrar) | `produzir.minerar: false` |
| Versões por produto | `produzir.versoes` (1 a 3) |
| ComfyUI: pasta, abrir sozinho, tempos-limite | `comfy.pasta`, `comfy.auto_iniciar`, `comfy.timeouts_seg` |
| Qualidade das imagens / opções por cena | `comfy.imagem.qualidade` (`padrao`/`alta`), `comfy.imagem.variacoes_por_cena` (1–3) |
| Clipes: qualidade, duração, quais cenas | `comfy.video.qualidade` (`padrao`/`rapida`), `comfy.video.duracao_seg`, `comfy.video.cenas_animadas` (`todas`/`gancho`) |
| Modo teste (produtos de exemplo, sem GPU) | `modo_teste: true` |

**Músicas:** arquivos `.mp3`/`.m4a` em `assets\musicas\`. Cada versão usa uma música diferente
(quando há músicas suficientes). Apague o `musica-teste.m4a` quando colocar as suas.
Use apenas músicas com licença para uso comercial.

**Fontes:** nome de uma fonte instalada no Windows (ex.: `"Arial"`, `"Impact"`), ou coloque o `.ttf`/`.otf`
em `assets\fontes\` e escreva o nome da família em `"fonte"`.

---

## 7. Problemas comuns

| Mensagem | Solução |
|---|---|
| LinkClip: "0 vídeos de avaliações" | conecte a Shopee (botão "Conectar Shopee") e busque de novo; o produto precisa ter avaliações com vídeo (filtro "Com Mídia" na página). O que a página trouxe fica em `pagina.json` na pasta do item (e `pagina.png` se algo deu errado) |
| LinkClip: "A Shopee pediu uma verificação (captcha)" | clique em "Conectar Shopee", resolva a verificação na janela e busque o link de novo. O app nunca tenta passar do captcha sozinho |
| LinkClip: uma janela da Shopee abre sozinha | é o app lendo a página do produto (ela só carrega com a janela visível); fecha sozinha em ~30 s |
| LinkClip: "Animando as fotos com IA" demora | sem vídeo do produto, o PC anima até 4 fotos no ComfyUI (~2 min cada). Com o ComfyUI fechado, o vídeo sai com as fotos com movimento suave |
| App: a janela do FindFlow não abre | rode `node node_modules/electron/install.js` (baixa o Electron) e depois `npm run app` |
| Início: "gerando o seu link…" no card | o link de afiliado é gerado aos poucos (um por produto); em 1–2 min aparece. Sem a chave da Shopee no `.env`, não é gerado |
| Produzir: "Esperando a outra produção terminar" | a produção da noite (ou outra janela) está rodando; a fila continua quando ela acabar (clique em Tentar de novo se parar) |
| Produzir: "O vídeo não saiu. Confira se o ComfyUI está aberto…" | abra o ComfyUI (`run_nvidia_gpu.bat`) e clique em **Tentar de novo** |
| Meus vídeos: "No HD externo" sem miniatura | o vídeo foi para o HD externo (J:) e ele está desconectado; conecte o HD |
| Painel: "Ganhos na Shopee" sem cliques | a API de afiliados não informa cliques; vendas e comissão vêm do relatório de conversões |
| `Programa "ffmpeg" não encontrado no PATH` | instale o ffmpeg (passo 1.3) e reabra o terminal |
| `link_video.<campo> inválido … usando …` | valor fora do permitido no `config.json` (ex.: `duracao: 20`): o modo Por link usa o padrão e avisa; corrija o valor |
| Por link: "vídeo do vendedor: baixe pelo app da Shopee e envie no item" | normal: a Shopee exige login para abrir o produto e o FindFlow não faz login; salve o vídeo do anúncio pelo app e coloque em `<dia>/_link/NNN_produto/videos/` (o painel terá o botão na fase L7) |
| Painel: "Este produto não tem vídeo do vendedor…" | envie o vídeo pela extensão na página do produto (ou escolha "Com IA"); sem vídeo, o modo vendedor monta com as fotos |
| Extensão: "Código do FindFlow errado" | copie de novo o código na engrenagem → Extensão do navegador e cole nas opções da extensão |
| Extensão: "Não consegui falar com o FindFlow" | abra o painel (`npm run painel`) neste computador e clique de novo |
| Painel: "O vídeo com IA não saiu…" | abra o ComfyUI (`run_nvidia_gpu.bat`) e clique em Produzir vídeos de novo |
| Por link: "não consegui achar o produto no link curto" | abra o link no navegador, copie o link completo do produto e cole de novo |
| Por link: "produto sem comissão de afiliado" | a API de afiliados não devolve o item (fora do programa): o vídeo pode ser feito, mas sem comissão |
| `edge-tts falhou` / `Falha na narração` | verifique a internet; teste `python -m edge_tts --version` |
| `Não consegui substituir final_v1.mp4: ele está aberto…` | feche o vídeo no player e rode de novo |
| `Não consegui limpar _PARA_POSTAR/...` | feche os vídeos da pasta `_PARA_POSTAR` e rode de novo |
| `Roteiro inválido: ... contém valor` | tire o preço do `texto_tela`, da `narracao`, da `legenda_cena` e do `post` |
| `post: emoji genérico` | troque por 2 emojis ligados ao produto (robô aspirador → 🤖 🧹) na aba Roteiros |
| `roteiro sem "storyboard" (o formato antigo…)` | roteiros antigos (cenas `clipe`/`foto`/`modelo`) não são mais aceitos: apague o `roteiro.json` e peça "gerar roteiros do dia" |
| Produto em **aguardando — sem roteiro.json** | peça "gerar roteiros do dia" |
| Produto em **aguardando — sem imagens** | coloque ao menos uma foto em `fotos\` (ou pela aba Material) |
| `roteiro.json inválido` | erro de digitação no JSON — rode `node src/validar.js` para ver onde |
| `final_vN.mp4 reprovado na verificação` | o vídeo saiu com defeito e não foi salvo; rode de novo |
| Cena com **pés surgindo no sofá** / móvel mudando no clipe | a imagem da cena tinha um móvel "flutuando": clique em **Refazer** na cena (o juiz de imagens agora reprova móvel sem apoio) |
| A pessoa **não mexe a boca** | a cena estava em corpo inteiro (rosto pequeno): a fala só sincroniza em plano médio — peça o roteiro com gancho/prova em plano médio |
| **Premium:** "prompt do Flow fora do padrão" | o Claude escreveu preço, emoji genérico ou urgência duas vezes: clique em "Gerar de novo" |
| **Premium:** "o vídeo foi salvo, mas a edição falhou" | confira se o arquivo é o mp4 do Flow (com som) e solte de novo |
| Computador muito lento durante a montagem | diminua `workers` para `1` |
| Painel: `A porta 3333 já está em uso` | o painel já está aberto em outra janela; feche-a (ou mude `painel.porta`) |
| Painel: página não abre | confira se o `npm run painel` está rodando; rode `npm install` se for a primeira vez |
| Painel: `Claude não encontrado` | defina `claude.caminho` no `config.json` com o caminho do `claude.exe` |
| Painel: `Já existe uma montagem em andamento` | espere terminar (pode ter sido iniciada pelo terminal) |
| Painel: arquivo arrastado recusado | aceitos: fotos `jpg`, `png`, `webp` |
| `Faltam as chaves da Shopee (SHOPEE_APP_ID e SHOPEE_APP_SECRET)…` | preencha o `.env` (passo 1.6), cadastre os produtos à mão ou use o Modo teste |
| `Shopee: ...` (erro de assinatura/autorização) | confira o App ID e o Secret no `.env` (sem aspas, sem espaços) |
| `Shopee: ... Cannot query field "xxx"` | a Shopee mudou o nome de um campo: ajuste `CAMPOS_OFERTA` em `src/shopee.js` |
| Produto `sem foto do produto em fotos/` | a foto real é obrigatória como referência: envie pela aba Material |
| `Já existe uma produção em andamento` | espere terminar (pode ser a tarefa agendada) |
| Topo do painel: **"PC: ComfyUI fechado"** | abra o ComfyUI (`run_nvidia_gpu.bat`) ou ligue "Abrir o ComfyUI sozinho"; sem ele, o vídeo sai com as fotos |
| `ComfyUI recusou o workflow (...)` | o workflow ou um modelo mudou: exporte de novo em formato API e confira `comfy/mapa.json` |
| `tempo esgotado (… s) — job interrompido` | a GPU travou ou está ocupada; aumente `comfy.timeouts_seg` ou reinicie o ComfyUI |
| `Pouco espaço no C:` | libere espaço (o ComfyUI e o trabalho ficam no SSD); confira se "Mover os vídeos prontos para o HD" está ligado |
| Topo do painel: **"HD externo desconectado"** | conecte o HD: os vídeos que ficaram no SSD vão sozinhos em até 1 minuto |
| Produto com **"ComfyUI indisponível: usando as fotos"** | rode a produção de novo com o ComfyUI aberto: as imagens são geradas e o vídeo é remontado |
| Tarefa agendada não rodou | o PC estava desligado ou sem usuário logado; veja o Agendador de Tarefas → *Histórico* |
| `redireciona para fora ("link na descrição")` | o CTA agora é o carrinho: "Toca no carrinho aqui embaixo" / "PEGA O SEU NO CARRINHO" |
| `depoimento em 1ª pessoa` | troque "eu comprei/testei" por uma frase para o espectador ("Olha o que ele faz") |
| `o título repete a fala` | o título resume a ideia com outras palavras; a fala vai na legenda |
| `"duracao_seg" deve ser 12 ou 15` / `N palavras na narração` | 12 s ≈ 26–32 palavras; 15 s ≈ 34–40 palavras (a voz acelera até 1,2×) |
| `a fala não coube em 15 s mesmo acelerada` | encurte a narração (a voz acelera até 1,2×) |
| `Voz local falhou … usando o edge-tts` | confira se `C:\FindFlow\ia-venv` existe; o vídeo sai com a voz da Microsoft |
| `Tempos da fala (faster-whisper) … divisão proporcional` | a legenda fica um pouco menos sincronizada; confira o `ia-venv` |
| Clipe "reprovado 2× — usa a imagem" no Material | o juiz achou defeito duas vezes; use "Refazer" na cena ou deixe com a imagem |
| `Minhas músicas: a biblioteca está vazia` | envie músicas em Configurações → Minhas músicas, ou troque para "Sem música" |

---

## 8. Regras importantes

### O preço NUNCA aparece no vídeo
Preços e descontos variam de anúncio para anúncio. Por isso o preço **não aparece** no texto da tela,
na legenda, na narração, no post, nem nos prompts das imagens. O CTA chama para o **carrinho** ("Toca no carrinho
aqui embaixo"), nunca para fora (nada de "link na descrição", "link na bio", @ ou WhatsApp). O botão de compra só diz
"DESCONTO EXCLUSIVO" quando a Shopee mostra desconto real no produto — sem valor e sem %.
- A esteira **bloqueia** roteiros com valores (R$, "49,90", "reais", "30% off"…) e indica a cena.
  Ajuste em `config.json → bloqueio_valores`.
- Limitação: número por extenso sem a palavra "reais" ("quarenta e nove e noventa") não é detectado.

### O vídeo sempre sai (fallback)
Cada cena usa, nesta ordem: o **clipe** da cena (`clipes/cenaN.mp4`) → a **imagem** do storyboard
(`storyboard/cenaN.png`, com Ken Burns) → as **fotos do produto** (Ken Burns). Na abertura, se não houver
clipe, a imagem entra com **zoom rápido** e **texto do topo maior e amarelo**.
Só não sai vídeo se o produto não tiver **nenhuma** imagem (fica "aguardando").

### Área livre na parte de baixo
Os 15% inferiores da tela ficam cobertos pelos botões da Shopee/TikTok. A legenda fica sempre acima.

---

## 9. Referência técnica

### `roteiro.json` — formato storyboard (o único aceito)
```json
{
  "produto_en": "black robot vacuum cleaner with self-emptying base",
  "texto_logo": "idali Life",
  "storyboard": [
    { "cena": 1, "papel": "gancho", "prompt_imagem": "(EN) the scene", "prompt_movimento": "(EN) one simple motion",
      "legenda_cena": "Robô aspirador idali Life saindo da base" },
    "… 6 itens: gancho, problema, detalhe, beneficio, prova, cta"
  ],
  "versoes": [
    { "id": "v1", "voz": "pt-BR-FranciscaNeural",
      "cenas": [ { "imagem": 1, "texto_tela": "Até 4 palavras", "narracao": "Gancho." }, "… 6 cenas" ],
      "post": { "emojis": ["🤖", "🧹"], "hashtags": ["#roboaspirador", "#limpeza", "#casa"] } }
  ]
}
```
- As **6 imagens são do produto** e valem para todas as versões; cada cena aponta para uma com `"imagem": N`.
- A validação exige 6 imagens com `prompt_imagem`, `"imagem"` em toda cena, confere o preço também nos
  prompts e na `legenda_cena`, avisa se faltar papel/`legenda_cena` ou se a última cena não chamar para o carrinho,
  e confere o `post` (2 emojis do produto — nada de 🔥 ✨ genéricos —, 3 a 6 hashtags; o `#publi` entra sozinho). O formato antigo (cenas `tipo: clipe/foto/modelo`) é recusado.
- **Etapa R (obrigatórios):** `formato` (pessoa | ugc_pov | produto), `duracao_seg` (12 | 15), `perfil_en` quando há
  pessoa; recomendados: `formato_motivo`, `publico`, `perfil_pt`, `folha`, `complexidade`, `nicho`, `cena_mestre`,
  `objecao`, `estado_produto` em cada imagem e `emoji` em cada cena. Erros: 1ª pessoa, link para fora, título igual à
  fala, problema depois da solução, fundo de estúdio fora do formato "produto", palavras demais para a duração.
  Formato completo na skill `.claude/skills/findflow-storyboard/SKILL.md`.
- A esteira grava `voz_usada` em cada versão. A música por produto fica no `produto.json` (`"musica": { "modo" }`).
- Vozes pt-BR: `pt-BR-FranciscaNeural`, `pt-BR-AntonioNeural`, `pt-BR-ThalitaMultilingualNeural`.

### Saídas e status
- `final_vN.mp4`: H.264 (`-crf 20 -preset veryfast -maxrate 6M -bufsize 12M`) + AAC 192k, -14 LUFS.
  Antes de salvar, a esteira **verifica** resolução, codecs e continuidade do áudio.
- `status.json`: `etapa` (`aguardando material`, `pendente`, `narração`, `render`, `concluído`, `erro`),
  `inicio`, `fim`, `duracao_video`, `erro`, `material` {fotos, clipes, storyboard}, `tem_roteiro`,
  `versoes` {v1: {etapa, duracao, erro}}.
- `resumo.json` (dia): `total`, `concluidos`, `com_erro`, `aguardando_material`, `pendentes`, `total_videos`, `produtos`.

### Comandos
| Comando | Função |
|---|---|
| `npm run painel` | painel web em http://localhost:3333 |
| `npm run teste:painel [-- --dia D] [--sem-claude]` | teste automático do painel num navegador (Edge) — com o painel aberto |
| `npm run teste:producao [-- --dia D]` | teste automático da produção (Modo teste) no navegador — com o painel aberto |
| `node src/produzir.js [--noite] [--auto] [--teste] [--estimar] [--dia D] [--qtd N] [--sim] [--continuar]` | produção automática do dia (`--noite` = abre o ComfyUI + hibernar/desligar se configurado) |
| `node src/minerar.js [--listar] [--teste] [--dia D] [--quantidade N]` | só a mineração (`--listar` mostra a pontuação sem criar) |
| `node src/calibracao.js [--quantidade 20] [--lojas 60] [--minutos 180] [--sem-claude] [--reler] [--atualizar-lojas]` | rodada real (catálogo completo em rodízio → NOVOS → filtros → pontuação) e os 20 melhores → `docs/calibracao-fase2.md` |
| `node src/noite.js [--agora] [--teste]` | agenda noturna: mineração (feed + releitura) e depois a produção, com o PC acordado; relatório em `relatorio_noite.txt` |
| `node --test testes/unit-mineracao.js` | testes unitários da mineração v2 (catálogo, NOVOS, rodízio, filtros, pontuação) — sem API |
| `node --test testes/unit-video.js` | testes unitários do storyboard premium, do juiz e do post — sem GPU |
| `npm run teste:unit` | todos os testes unitários (`testes/unit-*.js`) |
| `npm run teste:link` | testes do modo Por link (contratos, config, Modo teste, pasta `_link`, links, fonte Shopee, upload) |
| `node src/link/cli.js [--dia D] [--teste] [--arquivo links.txt] <link> …` | modo Por link: lê o produto de cada link (curto, completo ou de afiliado) e cria `<dia>/_link/NNN_produto/` com `produto.json` e a foto; gera o SEU link de afiliado |
| `scripts\agendar.ps1 -Hora HH:MM [-Noite] [-Teste]` / `scripts\desagendar.ps1` | agenda / remove a produção diária no Windows |
| `node src/novo.js [--dia D] [--arquivo X]` | produtos.txt → pastas dos produtos |
| `node src/validar.js [--dia D \| <pasta>]` | confere roteiros (formato, preço, duração estimada) |
| `node src/montar.js --dia D [--workers N] [--refazer]` | monta todos os vídeos do dia |
| `node src/montar.js <pasta> [--refazer]` | monta um produto |
| `node src/exemplo/criar-exemplo.js [--dia D]` | cria 2 produtos de exemplo (fotos + roteiro de teste) |

### Módulos (`src/`)
| arquivo | função |
|---|---|
| `produzir.js` | orquestrador "Produzir o dia": etapas, retomada, estimativa de tempo, Modo teste, relatório, modo noite |
| `provedores/comfy/cliente.js` | ComfyUI: estado (`/system_stats`), abrir o `.bat`, envio de imagens, execução com progresso (WebSocket + histórico), download, limpeza, fila única da GPU |
| `provedores/comfy/workflows.js` | monta os workflows a partir de `comfy/mapa.json` |
| `storyboard.js` | 6 imagens por produto no ComfyUI (Qwen) com foto de referência, variações, prancha, refazer imagem |
| `clipes.js` | clipes das cenas no ComfyUI (LTX), sem áudio; falha → Ken Burns |
| `armazenamento.js` | SSD → HD externo: entrega conferida, limpeza, pendentes (HD desconectado), arquivar dias antigos |
| `disco.js`, `tempos.js` | espaço livre dos discos; tempos de cada job (`dados/tempos.json`) e estimativas |
| `calibracao.js` | calibração da mineração: rodada real + ranking (`tabelaCalibracao`) |
| `lojas.js` | lojas oficiais (`shopOfferV2`, `shopType [1]` fixo, cache semanal em `dados/lojas_oficiais.json`) |
| `catalogo.js` | catálogo completo por loja (`dados/catalogo/<shopId>.json`): base, NOVOS com data ("NOVO há X dias"), rodízio com limite de lojas/minutos |
| `juiz.js` | juiz das variações: o Claude compara as opções de cada cena com a foto real e escolhe (`storyboard/juiz.json`) |
| `post.js` | post em 2 linhas (emojis do produto, nome do anúncio limpo, hashtags, #publi, link) e a validação |
| `feeds.js` | feeds oficiais (`listItemFeeds`/`getItemFeedData`): nomes das categorias (`dados/categorias.json`) e NOVOS do DELTA (só lojas da lista, itemId acima da base) |
| `noite.js` | agenda noturna: janelas, PC acordado (`SetThreadExecutionState`), mineração → produção, relatório da noite |
| `agenda.js` | registra/remove a tarefa no Agendador do Windows e lê o estado (painel) |
| `pontuacao.js` | pontuação "oportunidade" 0–100, motivo do card e nota de potencial de vídeo (Claude, 1 chamada) |
| `oportunidades.js` | posição do itemId no catálogo inteiro da loja, filtros (loja oficial, vendas, comissão, nota, categoria, título quebrado, histórico, ignorados) e a rodada completa (`coletarOportunidades`) |
| `minerar.js` | mineração: busca, pontuação, equilíbrio, histórico de 14 dias, foto e links (`buscarCandidatos`, `criarProdutosMinerados`) |
| `shopee.js` | cliente da Shopee Affiliate API (assinatura SHA256, `productOfferV2`, `generateShortLink`) + produtos do Modo teste |
| `configuracoes.js` | campos editáveis pela aba Configurações (validação + gravação no `config.json`) |
| `env.js` | lê as chaves do `.env` (nunca expõe os valores) |
| `imagens.js` | ffmpeg: foto de referência reduzida, prancha, imagens/clipes do Modo teste |
| `roteiro_teste.js` | roteiro storyboard do Modo teste (sem o Claude) |
| `trava.js`, `dados.js` | trava entre processos (montagem/produção) e arquivos em `dados/` |
| `montar.js` | CLI da montagem e resumo |
| `montagem.js` | montagem de vários produtos (fila paralela) + trava única (painel e terminal) |
| `pipeline.js` | um produto: versões, retomada, fallback (clipe → imagem → foto), etapas, progresso |
| `material.js` | listar/salvar/remover fotos (upload do painel) e listar clipes |
| `claude.js` | encontra e executa o Claude Code (`claude -p`) com permissões mínimas |
| `novo.js` | criação de produtos (`criarProdutos`, `lerListaProdutos`) |
| `roteiro.js` / `validar.js` | leitura das versões, validação e estimativa de duração |
| `postagem.js` | `_PARA_POSTAR/` + `postar.txt` |
| `fila.js` | execução paralela com N workers |
| `tts.js` | narração via `python -m edge_tts` |
| `cenas.js` | cenas (clipe tela cheia / Ken Burns / gancho / zoom punch) |
| `legendas.js` | `.ass`: texto do topo, legenda karaokê com caixa |
| `render.js` | mixagem (ducking + loudness), xfade, render final e verificação |
| `validacao.js` | trava de preços/valores |
| `status.js`, `log.js`, `post.js`, `config.js`, `exec.js` | apoio |

### Painel (`painel/`)
| arquivo | função |
|---|---|
| `servidor.js` | Express em `127.0.0.1:3333`, segurança (Host/Origin/cabeçalho `X-Painel`), SSE |
| `api.js` | rotas `/api/*` — só chamam as funções de `src/` |
| `eventos.js` | Server-Sent Events (log, progresso, Claude, mudanças) |
| `publico/` | página única em HTML/CSS/JS puro (sem build); uma aba por arquivo em `publico/abas/` |

O "postado" fica em `status.json → postados { v1: data }`; `_PARA_POSTAR/indice.json` liga cada vídeo
ao produto/versão. As travas são `logs/.montagem.lock` e `logs/.producao.lock` (liberadas sozinhas se o processo morrer).

Arquivos da produção: `<pasta de trabalho>/<dia>/producao.json` (etapas, para a retomada e o painel),
`<pasta de trabalho>/<dia>/relatorio.txt`, `<produto>/storyboard/` (imagens, `prancha.jpg`, `seeds.json`,
`_ref/` = fotos de referência reduzidas), `<produto>/clipes/` (clipes das cenas), `dados/tempos.json`
(tempos medidos) e `dados/minerados.json` (produtos já usados, para não repetir — o Modo teste não grava aqui).
`produto.json` de um produto minerado guarda também `item_id`, `vendas`, `nota`, `comissao_rs`, `links_versao`
e, no Modo teste, `teste: true`.

### Observações
- O edge-tts 7.x gera o SRT por frase; o tempo de cada palavra é estimado pelo tamanho das palavras.
- A mixagem de áudio é feita num comando separado do vídeo (juntos, o ffmpeg perdia trechos de áudio).
- Com `xfade`, cada cena (menos a última) é renderizada com a duração da transição a mais no fim,
  para a narração e as legendas não se deslocarem.
- Velocidade medida da fala: ~3,3 palavras/s a +8% (usada pelo `validar.js` para estimar a duração).
- Shopee: a documentação oficial só abre logado no portal de afiliados; a assinatura e os campos seguem a
  versão conhecida da API. Se a Shopee mudar um campo, o erro aparece no log (ajuste em `src/shopee.js`).

---

## Roteiro de evolução

A v2 ("1 clique, tudo local") está em andamento na branch `v2-1clique`; o plano e as decisões estão em
`docs/plano-v2.md`.

| Etapa | Situação |
|---|---|
| Montagem dos vídeos | ✅ pronto |
| Preparação: `novo.js`, roteiros via Claude | ✅ pronto |
| Produção em massa: paralelo, retomada, versões, fallback, `_PARA_POSTAR` | ✅ pronto |
| **Painel web** — novos produtos, roteiros (Claude + editor), material, montagem ao vivo, postar, histórico | ✅ pronto |
| **Produção automática em 1 clique** — mineração Shopee, storyboard, clipes, configurações, agendamento | ✅ pronto |
| **Provedor local (ComfyUI)** — imagens Qwen 2.1, clipes LTX-2.3, fallback, modo noite, SSD → HD externo | ✅ pronto |
| v2 · Fase 1 — remoções (Gemini, Flow, custos, selo, formato antigo) e Modo teste | ✅ pronto |
| v2 · Fase 2 — mineração de oportunidades (pouca concorrência, feeds, verificador opcional) | ⏳ próximo |
| v2 · Fases 3–6 — storyboard premium, vídeo premium + post.txt, tela única, entrega | ⏳ depois |
| **Link → Vídeo** — cola o link da Shopee, busca vídeos reais (anúncio, avaliações, YouTube), modo manual/automático, narração, Anti-ban, lote; depois produto web vendável (`docs/PLANO_LINK_VIDEO.md`, branch `v2-link`) | 🔨 em construção (L0 e L1 prontas) |
| Postagem automática na Shopee Vídeo / TikTok | 💡 ideia |
| Relatório de vendas por versão (subIds) no painel | 💡 ideia |

Este README é atualizado a cada etapa nova.

---

## Histórico de mudanças

### 2026-12-04 — ShoVideo virou LinkClip (produto separado); o FindFlow consome `@linkclip/core`
- O código do ShoVideo saiu daqui, com o histórico, para `C:\LinkClip` (`luanps2/linkclip`). O núcleo é o pacote
  `@linkclip/core`, publicado no GitHub Packages como `@luanps2/linkclip-core` e instalado com o apelido.
- `src/linkclip/` é a casca: `provedores.js` (edge-tts + faster-whisper, Claude local, `montarEditado`, Wan no ComfyUI,
  pastas/índice `shovideo.json` mantidos para os projetos antigos, link curto da minha conta, Conectar Shopee) e
  `index.js` (o que as rotas usam). Rotas em `painel/rotas-linkclip.js`; tela `/linkclip.html`.
- Nome "LinkClip" em toda a interface; vídeos baixados como `linkclip_<produto>_NN.mp4`.
- Testes: `testes/unit-linkclip.js` (dependência sem cópia de código, provedores) + o LinkClip no `npm run teste:app`;
  os testes do núcleo ficam no LinkClip (`npm test` lá).

### 2026-12-03 — ShoVideo: vídeos com as cenas reais das avaliações (correção da Fase 2)
- **Diagnóstico** (link do iPhone 17 Pro): a Shopee estava conectada, mas vieram 0 vídeos do vendedor, 0 de avaliações e
  1 foto, por 3 motivos: (1) a página nova manda fotos e vídeo em `data.product_images` (líamos `item.images`);
  (2) a janela escondida não monta a página, então as avaliações nunca carregavam; (3) a duração dos vídeos das
  avaliações vem em milissegundos e o download seria recusado como "incompleto".
- **Captura** (`electron/shopee.js`): janela visível sem foco, rola até as avaliações, filtro "Com Mídia", próximas
  páginas com pausas até ~30 vídeos; captcha visível → para e avisa (o aviso antigo disparava à toa com os scripts
  antifraude da página). Downloads em paralelo (4), conferidos no ffprobe; HLS pelo ffmpeg.
- **Qualidade dos trechos** (`qualidadeDoTrecho`, núcleo TS): curto (< 1 s), tela preta, escuro (brilho < 42), tremido
  (diferença entre quadros > 16) e desfocado (blurdetect > 14) ficam de fora; os outros ganham nota.
- **Prioridade das fontes** (`cenasPadrao`, `fonteDasCenas`): avaliações + vendedor → fotos animadas com IA (Wan,
  `animarFotos`) → fotos com movimento. A tela mostra a fonte.
- **Tela**: cartão "Cenas do produto" fora do avançado, filtros por origem, prévia tocando ao passar o mouse, contagem dos
  descartados, "Desmarcar todas"; **Anti-ban** com 3 escolhas (`antiBan`: foto_inicio, figurinha, as_duas).
- **Edição** (`montarEditado`): `fotoInicio` (foto em tela cheia 0–0,5 s) e `figurinha` (canto inferior esquerdo,
  [40, 1150, 220, 1330]; legenda na posição alta e botão +200 px). O adesivo antigo do canto de cima saiu.
- **Correções**: "Accessories" sozinho não é mais moda (garrafa térmica saía com 👗); emoji pelo nome do produto
  (`emojisDoProduto`).
- Teste real: Garrafa Térmica Cabo Madeira 1L (SELLNEEDS, loja oficial): 25 vídeos de avaliações em 4 páginas + o vídeo
  do vendedor em 44 s, 154 trechos (22 descartados), 2 vídeos em 64 s.

### 2026-12-03 — FindFlow 2, Fase 2: ShoVideo no desktop
- **ShoVideo** (`/shovideo.html`): link → produto (API de afiliados + o seu link curto) → materiais → 1 a 6 vídeos com
  as cenas reais do produto e a edição da esteira. Núcleo em TypeScript compartilhado com o Android
  (`shovideo/nucleo/`: materiais, roteiro por modelos, regras da casa, variações, post), rodando direto no Node 24 e no
  Electron (sem compilar).
- **Conectar Shopee** (só no app de desktop, `electron/shopee.js`): login numa janela da Shopee com sessão guardada
  (`persist:shopee`); para cada link, UMA visita à página do produto, ouvindo só o que a página carrega (dados do produto,
  avaliações) — nunca varre outras páginas; pedido de login ou verificação → para e avisa. Substitui a extensão.
- **Cenas**: vídeos do vendedor e das avaliações divididos nos cortes (ffmpeg), com miniatura e duração; fotos do anúncio
  e das avaliações; "Minhas cenas" (enviar da galeria); marcar/desmarcar e arrastar para ordenar. Aviso discreto na 1ª vez
  sobre as cenas de compradores.
- **Roteiro** escrito pelo Claude (até 1500 caracteres, editável, "Reescrever com IA"), com as regras da casa; sem o
  Claude, modelos prontos. Textos na tela com a palavra-chave em CAIXA ALTA (sem fundo ou com fundo).
- **Variações**: ordem das cenas, abertura, roteiro e voz diferentes; a partir de 2 vídeos, um "só música".
- **Edição** (`src/edicao/montar.js`, opções novas): adesivo anti-punição, textos com fundo, palavra-chave colorida,
  legendas liga/desliga, volume da música e abaixamento sob a voz, vídeo só com música; 720p ou 1080p.
- **Meus vídeos (ShoVideo)** (`/sv-videos.html`): Salvar na galeria, Compartilhar, Abrir, Apagar, Copiar link e
  Copiar post; nome do arquivo `shovideo_<produto>_NN.mp4`.
- Testes: `testes/unit-shovideo.js` e o ShoVideo no `npm run teste:app`.

### 2026-12-03 — FindFlow 2, Fase 1: interface nova + app de desktop
- **Interface nova** (design system aprovado na Fase 0: Space Grotesk + Inter, laranja Shopee, temas claro e escuro
  lembrados): **Início** (vitrine de lançamentos de lojas oficiais, destaque, nichos, filtros, seleção), **Painel**
  (KPIs, vídeos por dia, por nicho, espaço no C:, saúde, ganhos), **Produzir** (fila), **Meus vídeos**, **Mineração**
  e **Configurações**. Tudo com dados reais; nenhum número de exemplo.
- **Link de afiliado em todo produto**: cada card da vitrine ganha o seu link curto (generateShortLink, guardado em
  `dados/links_vitrine.json`) com "Copiar link"; também na fila, em Meus vídeos e na tabela do Painel.
- **Abrir pasta corrigido**: o Explorer abre com o vídeo selecionado (`explorer /select,"…"` com barras do Windows;
  com "/" ele abria "Documentos"). Testado no Windows.
- **Gerar um ou vários**: "Gerar este", "Gerar selecionados (N)" e a fila (`dados/fila_producao.json`) com
  cancelar, mudar a ordem e tentar de novo; cada produto passa pela esteira com IA sozinho (`produzirDia` com `somente`).
- **App de desktop (Electron)**: `npm run app` abre o FindFlow numa janela própria com o servidor dentro.
- **Busca de novidades sob demanda**: botão "Buscar novidades agora" com progresso; a busca noturna fica desligada
  por padrão (a tarefa do Agendador foi removida; ligue em Configurações se quiser).
- **Painel real**: placa de vídeo lida pelo `nvidia-smi` (nome e memória), disco C:, limite do Claude (guardado em
  `dados/claude_limite.json`), vendas e comissão pelo relatório de conversões da Shopee Afiliados.
- Testes: `testes/unit-app.js` e `npm run teste:app` (painel de teste na porta 3399, fila pausada, dados copiados).

### 2026-12-03 — Versão 1.0 (tudo numa branch: v2-1clique)
- **Junção:** Parte C (realismo, Wan 2.2, fala na câmera, juízes, modo noite) + módulo Link → Vídeo + correção da
  nota de potencial, numa branch só (`v2-1clique`).
- **Tela principal nova** (`painel/publico/index.html`): cole links ou use a mineração; cada produto com
  **Vídeo do vendedor** ou **Com IA**; **▶ Produzir vídeos** com o progresso em cada produto; pronto com miniatura,
  **Abrir pasta** e **Copiar post**; engrenagem com voz, produzir à noite, modo premium e o código da extensão.
  A tela antiga continua em "Modo avançado" (`avancado.html`).
- **Modo vídeo do vendedor:** extensão **Enviar ao FindFlow** (pasta `extensao/`; passiva: só lê a página que você
  abriu, nunca navega nem pede nada à Shopee) + montagem com a mesma edição da esteira (narração edge-tts, karaokê,
  títulos com emoji, botão de compra, post), 12 s em 1080x1920. Vídeos de avaliação entram só como referência.
  Sem vídeo do vendedor: monta com as fotos (movimento suave).
- **Modo noite (opção a):** 1 imagem por cena, só gancho/benefício/prova animados, juiz de vídeo em 2 rodadas, fala
  no gancho e na prova — ~22 min por produto (10–11 em 4 h). Limite de uso do Claude no meio da noite: espera a volta
  se couber na janela e registra no relatório.
- **Gancho que fala:** com rosto pequeno, a imagem do gancho é refeita até 2x com close forte; senão fica sem fala.

### 2026-12-02 — Nota de potencial × limite de uso do Claude
- Na noite de 01/12 o limite de 5 h do Claude estourou às 03:38: as 40 chamadas da nota de potencial falharam em
  65 s e o ranking saiu vazio. Agora o limite ("hit your … limit · resets 4am") é reconhecido: os pedidos **param**
  na hora; se a volta (+2 min) cabe na janela da mineração, a nota **espera e continua**; se não cabe, o ranking sai
  **provisório** (não vazio) com o aviso "Limite de uso do Claude atingido às HH:MM (volta às HH:MM)" no relatório da
  noite — refaça depois com `node src/calibracao.js --dos-dados`. Resposta inválida continua com a regra antiga.
### 2026-12-02 — Link → Vídeo, fase L1 (Shopee)
- Link (curto, completo ou de afiliado; vários de uma vez) → produto em `<dia>/_link/NNN_produto/`: dados pela API de
  afiliados (nome, categoria → nicho, foto, desconto só para o texto do botão). **O link do vídeo é sempre o SEU**:
  gerado do link limpo do produto, nunca o colado (que pode ser de outro afiliado).
- A Shopee **exige login** para abrir a página do produto (medido: tela "Login Necessário"). Decisão: seguir **sem login**
  — a busca na página fica desligada (`link_video.fontes.anuncio: false`) e o vídeo do vendedor entra pelo upload
  (`src/link/fonte-upload.js`). A coleta (`src/link/coleta.js`: Edge com perfil separado, ritmo, limite diário, cache,
  para no login/captcha) fica pronta, desligada. Vídeo em HLS (.m3u8) é baixado pelo ffmpeg e conferido no ffprobe.
- Novo comando `node src/link/cli.js`; dependência nova `playwright-core` (usa o Edge instalado, não baixa navegador).

### 2026-12-02 — Link → Vídeo, fase L0 (base)
- Branch `v2-link`. Novo módulo `src/link/`: contratos (`Produto`, `Clipe`, `Roteiro`, `PlanoEdicao`, `ItemLote`)
  com criação e validação, configuração `link_video` (padrões em `src/config.js`; valor inválido volta ao padrão com
  aviso), duração pela complexidade (10/12/15 s), saída 1080p/720p e o Modo teste do módulo (produto de exemplo e
  clipes falsos gerados pelo ffmpeg, sem rede nem GPU).
- Trabalho do modo em `<dia>/_link/NNN_produto/`: a esteira, o painel, a montagem do dia e o arquivamento ignoram
  pastas que começam com "_" (coberto em teste). Ainda não há tela nem vídeo; isso vem nas fases L1–L7.
- Novos comandos: `npm run teste:unit` e `npm run teste:link`.

### 2026-12-01 — Plano do módulo Link → Vídeo
- Novo `docs/PLANO_LINK_VIDEO.md` (fases L0–L10): link da Shopee → vídeo de 10–15 s com filmagem real,
  reaproveitando a montagem da v2; modo Anti-ban; lote; produto web vendável sem IA por API. Nenhum código alterado.
### 2026-11-30 — Parte C (em andamento): realismo dos clipes
- **Nota de realismo** (juiz de vídeo): cada clipe recebe de 1 a 10 (mínimo 7, `comfy.video.juiz.nota_minima`); abaixo
  disso é refeito com outro seed até 2 vezes e, se continuar ruim, a cena usa uma **foto real limpa do anúncio** com zoom
  suave (`comfy.video.juiz.reprovado: "foto"`). Clipe "congelado" é medido no PC (freezedetect) e avisado ao juiz.
- **Fotos reais no vídeo**: o roteiro lista `fotos_limpas` (sem preço, %, selo ou texto) e pode pôr `"foto_real": N` em
  até 2 cenas de detalhe/benefício/prova por versão.
- **Prompt dos clipes** com câmera na mão, movimento contínuo, um só sujeito se mexendo e negativos de realismo.
- **A/B de modelos de vídeo**: `node scripts/comfy/ab.mjs <imagem> <pasta> <prompt.txt> a,b,c,d` (LTX atual, LTX qualidade,
  Wan 2.2 + Lightning, LTX first/last frame) → mp4 de cada, `lado_a_lado.mp4`, `folha_contato.jpg` e `ab.json` com os tempos.
- Templates do ComfyUI viram workflow da esteira com `node scripts/comfy/converter.mjs <template.json> <saida.json>`.
- **Decisão do A/B (usuário):** Wan 2.2 + Lightning é o padrão dos clipes (pessoa e produto); LTX fica para a fala com
  a boca sincronizada; LTX com mais passos descartado; quadro inicial→final só como opção manual. Upscale de vídeo
  (Real-ESRGAN) testado e **não adotado**: deixa a pele lisa ("plástico"); fica a ampliação da montagem.
- **Juiz de vídeo** olha 8 quadros + mapa de movimento e cobra partes pequenas se mexendo (escova, rodas, líquido,
  tecido), móveis sem mudar de forma e espelho com reflexo certo. Negativo com "móveis mudando de forma, pés aparecendo";
  o juiz de imagens reprova móvel flutuando (causa dos pés surgindo no sofá do robô).
- **Fala na câmera (C2)**, **Animar até um quadro final (C1)** e **Premium (Flow) (C7)** — ver "Seu PC (ComfyUI)" e
  "Premium (Google Flow)". O ID-LoRA foi avaliado e descartado (gera a própria fala; perderíamos a voz e as legendas).
- **Correções do teste da C8 (2026-12-01):** juízes refazem a IMAGEM quando o defeito está nela; com pessoa a cena
  reprovada sai do vídeo (nunca a foto do anúncio, que traz outra modelo); placa de ambiente sem a foto do produto;
  `figurino_en`; mãos no POV só com contato; `produto_parado` (a câmera se move, o produto fica); fala de 3–4 s;
  imagem sempre em tela cheia; Wan em 576×1024 e o mesmo acabamento em todos os clipes. `rostos.py` lê imagem parada
  direto (o OpenCV tratava `cena1.png` como sequência e media o rosto errado).

### 2026-11-30 — Ajustes antes da Parte C
- Nota de potencial em **lotes de 10**, resposta validada objeto por objeto e 1 nova tentativa; produto sem nota fica
  FORA do ranking. Bloqueio também pela **categoria** (Health › Food Supplement e subcategorias, vitaminas).
- Edição: título, legenda e botão **nunca se sobrepõem** (a revisão mede); o **CTA termina aberto**, com o look ou o
  produto inteiro (sem zoom no corpo); **espelho** com reflexo impossível é refeito e, na 2ª vez, a cena troca para um
  enquadramento sem espelho.

### 2026-11-30 — Parte B (mineração) e agenda só de mineração
- Ranking: só entra produto NOVO ou no top 20% mais recentes da loja; potencial ≥ 6/10; bloqueios no título
  (personagens/marcas licenciadas, produtos infantis, promessas de saúde/estética — listas em `mineracao.bloqueios`);
  categoria sem o "0"; páginas com "System Error" lidas de novo no fim da rodada; rodízio de modelos entre os produtos.
- A leitura da mineração fica guardada em `dados/leitura.json`: `node src/calibracao.js --dos-dados` refaz o ranking sem a API.
- Agenda noturna pode rodar **só a mineração** (`agenda.producao_ativa: false`) e, no fim, gravar o ranking em
  `docs/calibracao-fase2.md` (`agenda.calibracao_apos_mineracao: true`). O relatório da noite registra os dois.
- Edição: **só cortes secos** — whoosh na abertura e caixa registradora no corte para o CTA (sai o fadewhite).

### 2026-11-30 — Fase 5, Parte A: decisões fechadas
- **Voz só edge-tts**: Francisca (sem pessoa), e a voz da folha de modelo quando há pessoa (`voz_edge`: Francisca,
  Thalita ou Antonio). Qwen3-TTS e Kokoro saem da esteira (soavam como português de Portugal).
- **Placa de ambiente**: antes das cenas, o Qwen gera o cômodo **vazio** (`storyboard/ambiente.png`, campo
  `ambiente_en` do roteiro); o Claude confere se ficou vazio (refaz 1 vez) e ela vira a referência de todas as cenas,
  no lugar da cena-mestre (que fazia as cenas saírem quase iguais). Link "placa de ambiente" na aba Material.
- **Título fora do rosto**: a montagem detecta rostos (OpenCV YuNet) em cada cena e escolhe a faixa livre do título
  (topo, meio, meio-alto quando o botão está na tela, topo reduzido); a revisão acusa "título sobre o rosto".
- **Abertura com corte seco + whoosh** (o `fadewhite` continua só antes do CTA).

### 2026-11-29 — Etapa R: realismo e edição profissional
- Skills do projeto: **findflow-storyboard** (adaptação do /story) e **findflow-edicao** (adaptação do /edit).
- Roteiro decide o **formato** por produto (pessoa, primeira pessoa ou só produto) com motivo, público e perfil; usa a
  **folha de modelo** que combina; **12 ou 15 s exatos**; cena-mestre; estado do produto; narração sem 1ª pessoa;
  CTA para o carrinho; título ≠ fala; emoji do produto no título; problema antes da solução nas 2 versões.
- Imagens 1024×1792 com a cena-mestre como referência do ambiente e a folha da modelo; **juiz de vídeo** (3 quadros
  por clipe, até 2 rodadas, depois a imagem).
- Edição nova: títulos PNG com emoji, legendas Fredoka, botão de compra (desconto real da API), cortes secos e
  transição só entre blocos, efeitos, cor por nicho, −14 LUFS, CRF 18, **capa** e **folha de contato** revisada pelo
  Claude com correção automática.
- Voz numa passada + faster-whisper (edge-tts; Qwen3-TTS e Kokoro testados e reprovados em 2026-11-30).
- Música: sem música (padrão), gerar trilha (ACE-Step) ou Minhas músicas (biblioteca no painel), também por produto.
- Aba Postar: capa no player e lembrete "Ative o rótulo de conteúdo gerado por IA e marque o produto ao postar".

### 2026-11-29 — v2, Fases 3 e 4: storyboard premium, juiz e post novo
- Storyboard com **papéis fixos** (gancho, problema, detalhe, benefício, prova, CTA) e `legenda_cena` em português
  (contexto do clipe e legenda na prancha; nunca desenhada na imagem). Prancha com as 6 imagens numeradas e legendas.
- **2 variações por cena** e o **Claude como juiz** (1 chamada por produto, critério escrito, escolha e motivo na aba
  Material). Roteiro com erro: o Claude tenta mais uma vez; senão o produto fica "precisa de roteiro" e o lote segue.
- Vídeo: abertura com texto forte e **zoom punch**, transição de 0,1 s, **2 versões** por produto, CTA "link na descrição".
- **Post em 2 linhas**: `[emoji] Nome do anúncio [emoji] #hashtags #publi` + link; validação automática.
  Sai o `legenda_post`. Editor de roteiro com emojis, hashtags e legenda de cada cena.

### 2026-11-29 — v2, Fase 2 (passo 2.6): feed da Shopee e agenda noturna
- **Feed DELTA** como fonte extra de NOVOS: só itens NEW de lojas oficiais da lista e com itemId acima da base
  da loja (completados pela API). O card mostra a origem: "NOVO · feed" ou "NOVO · releitura".
- **Categorias com nome** (do feed) em Configurações → Mineração: preferidas (ganham pontos) e bloqueadas (nunca entram).
- **Agenda noturna** (`node src/noite.js`): mineração 1h–4h e depois produção 4h–8h, em sequência, com o PC
  acordado; horários e liga/desliga no painel (registra a tarefa no Windows); relatório `relatorio_noite.txt`.
- A produção agora usa os **finalistas das lojas oficiais** (a busca por palavra-chave ficou só no Modo teste).
- O histórico de divulgados não expira mais (antes guardava 90 dias). Produto novo não leva "0 vendidos" nas
  observações do roteiro; leva "loja oficial" e "lançamento da loja".
- Configurações → Mineração com os filtros novos (vendas máximas, comissão mínima, preço preferido, lojas por noite…).

### 2026-11-28 — v2, Fase 2 (passo 4): catálogo completo e produtos NOVOS
- Cada loja oficial é lida **inteira** (todas as páginas) e os itemIds ficam em `dados/catalogo/<shopId>.json`.
  A 1ª leitura é a base (pode levar várias noites: a loja interrompida continua de onde parou); nas seguintes,
  todo itemId que não estava na base e é maior que o maior da base vira **NOVO** (com a data: "NOVO há X dias").
- Rodízio: 120 lojas por rodada (medido: ~18 páginas e ~88 s por loja), as lidas há mais tempo primeiro, até 180 min (`mineracao.catalogo`).
- Loja oficial obrigatória (regra fixa). Vendas até 10, comissão total ≥ 12%. O filtro de título agora só recusa
  título quebrado (a mesma palavra repetida / vazio): SEO repetido e nome curto de marca passam.
  Categorias preferidas/bloqueadas no config. Produtos ignorados no painel (`dados/ignorados.json`) não voltam.
- Pontuação "oportunidade" 0–100 (`src/pontuacao.js`) com motivo no card e nota de potencial de vídeo dada pelo
  Claude aos 50 melhores. `node src/calibracao.js` mostra os 20 melhores. Testes: `node --test testes/unit-mineracao.js`.

### 2026-11-28 — v2, Fase 2 (passo 2): busca por lojas oficiais
- A calibração agora parte das **lojas oficiais** (`shopOfferV2`, `shopType: [1]`, `sortType: 2` = maior comissão —
  confirmado por introspecção e teste, já que a API não traz descrições), guardadas em `dados/lojas_oficiais.json` e
  refeitas 1x por semana. Para cada uma das 40 lojas de maior comissão: produtos por `shopId`, primeiro com
  `isAMSOffer: true` (comissão extra do vendedor), até 4 páginas, 1,5 s entre chamadas, pulando "System Error".
- **Lançamento** = itemId no top 10% mais recentes **da própria loja** e ≤ 30 vendas.
- Filtros configuráveis: loja oficial, vendas ≤ 30, comissão total ≥ 10%, nota ≥ 4,5 ou sem nota, título curto/repetitivo,
  histórico. Novos módulos `src/lojas.js` e `src/oportunidades.js`. A pontuação ainda não foi construída.

### 2026-11-28 — v2, Fase 2 (passo 1): calibração da mineração
- Novo `node src/calibracao.js`: 20 produtos reais da Shopee espalhados por itemId, com vendas, nota, tipo de loja
  (oficial / indicada / comum), comissão e comissão extra do vendedor → `docs/calibracao-fase2.md`, para conferir na
  Shopee se o itemId indica anúncio novo. A pontuação "oportunidade" só é construída depois dessa conferência.
- A API às vezes responde `System Error (10000)`: a calibração espera 1,5 s entre chamadas e pula a página que falhar.

### 2026-11-28 — v2, Fase 1: só o seu PC (remoções e Modo teste)
- **Removido:** Google Flow (modo `flow_manual`, organizador de Downloads `src/organizar.js`, prompts para copiar
  `src/prompts.js` e `prompts.md`, upload de imagem da modelo e de clipe), Gemini (`src/gemini.js`, Nano Banana,
  Omni Flash, lote/Batch API, `GEMINI_API_KEY`), tudo de custo em dinheiro (`src/custos.js`, `dados/custos.json`,
  US$, gasto do dia, limite diário, diálogo de gasto, custo do Claude no log), selo de preço (`selo_preco`),
  escolha de provedores (`provedores.imagem`/`provedores.video`), formato antigo de roteiro (cenas
  `clipe`/`foto`/`modelo`, campos `tipo`/`arquivo`/`inicio`, `cena_faltando`) e a pasta `modelo/`.
- **Fallback único:** ComfyUI falhou → fotos do produto com Ken Burns.
- **"Simulado" virou Modo teste** (`modo_teste`, `--teste`, caixa "Modo teste"): produtos de exemplo, roteiro
  pronto, imagens/clipes de mentira sem GPU (~1 min para 2 produtos) e **sem mexer no histórico** da mineração.
- `src/video_ia.js` → `src/clipes.js`; `src/roteiro_simulado.js` → `src/roteiro_teste.js`.
- Estimativa em **minutos** (imagens, clipes e montagem pelos tempos medidos) no lugar do custo.
- Sem as chaves da Shopee a busca avisa com clareza (não cai mais em dados falsos sozinha).
- `criar-exemplo.js` agora cria exemplos no formato storyboard.
- Testes: `teste:producao` 21/21 e `teste:painel --sem-claude` 24/24 (o modo sem Claude grava o roteiro de teste).

### 2026-11-28 — Provedor local (ComfyUI): imagens e vídeo no seu PC
- **ComfyUI** (`src/provedores/comfy/`): estado com GPU/memória, abre o `run_nvidia_gpu.bat` sozinho (opcional),
  envio de imagens, execução com progresso, até 2 tentativas, cancelamento, fila única da GPU, limpeza da pasta output.
  `comfy/mapa.json` diz qual nó recebe cada valor (IDs conferidos nos seus workflows).
- **Storyboard local:** Qwen Image 2.1 com a foto do produto em `image_1` (e um close em `image_2`), prompts em inglês,
  768×1344 ou 1024×1792, seed registrada, 1–3 opções por cena (escolha no painel), prancha em `storyboard/prancha.jpg`.
- **Vídeo local:** LTX-2.3 a partir da imagem da cena, todas as cenas ou só o gancho, clipes de 2–3 s sem áudio em `clipes/cenaN.mp4`.
- **Ordem:** todas as imagens antes de todos os clipes (sem trocar de modelo na GPU a cada produto).
- **Queda automática** para fotos / Ken Burns; vídeo **remontado sozinho** quando chega material novo.
- **Provedores** em `config.json → provedores` (`local`/`gemini`/`fotos` e `local`/`flow_manual`/`api`/`kenburns`).
- **Roteiro:** vídeos de **12–15 s**, `prompt_movimento`, `produto_en` e `texto_logo`; a narração corta o silêncio
  final de cada fala (ritmo mais ágil); estimativa de duração recalibrada (3,3 palavras/s).
- **Modo noite** (`--noite`), tempos médios no painel, hibernar/desligar ao terminar (desligado por padrão).
- **Armazenamento:** trabalho no SSD (`C:\FindFlow\trabalho`), vídeos prontos no HD externo (`J:\FindFlow\videos`),
  conferência antes de apagar, pendentes quando o HD está desconectado, arquivo de dias antigos.
- Sem a chave da Shopee, a produção real usa os produtos cadastrados (não cria produtos falsos).
- Skill de design `.claude/skills/findflow-ui/SKILL.md` (regras para qualquer mudança no painel).
- Correções: cenas com clipe depois da 1ª saíam vazias (campo `inicio` com dois sentidos); o `config` padrão podia
  ser alterado por engano dentro do processo; a prancha falhava com caminho relativo.

### 2026-11-26 — Produção automática em 1 clique
- Novo nome: **findflow** (`package.json`) / **FindFlow** (painel, README).
- **Mineração** (`src/minerar.js`, `src/shopee.js`, aba **Minerar**): Shopee Affiliate API com assinatura SHA256,
  pontuação configurável, equilíbrio de categorias, sem repetir 14 dias, foto baixada, link curto por versão (subIds),
  modo simulado sem credenciais.
- **Storyboard** (`src/storyboard.js`): `roteiro.json` com 6 imagens por produto (`prompt_imagem`) compartilhadas
  pelas versões; imagens 9:16 pelo Nano Banana com a foto real como referência; prancha `storyboard.jpg`;
  lote barato (Batch API); nada é pago duas vezes; **Refazer** uma imagem pela aba Material.
  `CLAUDE.md` e `validar.js` atualizados (o formato antigo continua aceito); editor de roteiros com o storyboard.
- **Vídeo** (`src/video_ia.js`): modos `economico`, `equilibrado`, `completo`, `flow_manual`; clipes pelo
  **Gemini Omni Flash** (o Veo 3.1 saiu da API do Gemini); falha da API → Ken Burns.
- **Custo** (`src/custos.js`): estimativa antes de rodar, custo por produto/dia em `dados/custos.json`,
  limite diário (o restante sai com as fotos reais).
- **Orquestrador** (`src/produzir.js`, botão **Produzir o dia** na aba Hoje): etapas ao vivo, retomada, relatório,
  pausa opcional para revisar o storyboard. Aba **Configurações** (edita o `config.json` sem abrir arquivos).
- **Agendamento:** `node src/produzir.js --auto` + `scripts/agendar.ps1` / `desagendar.ps1`.
- Chaves só no `.env` (modelo: `.env.exemplo`); `dados/` fora do git.
- Correções: o Claude não espera mais 3 s pela entrada; o log do Claude só fica vermelho em linhas de erro;
  os testes com `--dia` agora recarregam a página de verdade.
- Testes: `npm run teste:producao` (19 verificações no navegador, simulado) e `npm run teste:painel` (26).

### 2026-11-25 — Preparação para o git
- `.gitignore`: fora do repositório ficam `node_modules/`, `saida/` (vídeos e produtos), listas de produtos
  (`entrada/`, exceto o exemplo), `logs/`, músicas/fontes, capturas de teste e arquivos temporários.
- `.gitattributes`: quebras de linha padronizadas (LF).

### 2026-11-25 — Painel web
- `npm run painel` → http://localhost:3333 (só acesso local), tema escuro, responsivo.
- Abas: Hoje, Novos produtos, Roteiros (Claude ao vivo + editor), Material (prompts + arrastar e soltar),
  Montagem (progresso por versão, log ao vivo, refazer), Postar (prévia, copiar, baixar, marcar postado), Histórico.
- Refatoração sem mudar os comandos: `montagem.js` (fila + trava única), `material.js`, `prompts.js`,
  `claude.js`, progresso no `pipeline.js`, vigia do organizador reutilizável, `status.json → postados`.
- Teste automático do painel num navegador real: `npm run teste:painel`.

### 2026-11-25 — Preparação dos produtos e produção em massa
- `novo.js`: cria os produtos do dia a partir de `entrada/produtos.txt` (sem duplicar).
- `organizar.js`: vigia a pasta Downloads e distribui fotos/modelo/clipes pelo número do produto.
- `CLAUDE.md`: instrução "gerar roteiros do dia" (2–3 versões, 15–25 s, sem preço) + `prompts.md`
  com os prompts da imagem da modelo e do clipe do Flow. `validar.js` confere os roteiros.
- Montagem em paralelo (`workers`), retomada automática e `--refazer`.
- **Versões**: `final_v1.mp4`, `final_v2.mp4`… com vozes e músicas diferentes; `post_vN.txt`.
- **Modo sem clipe**: gancho com imagem da modelo/melhor foto, zoom rápido e texto forte.
- `_PARA_POSTAR/` com vídeos numerados e `postar.txt` único.
- **Preço removido do vídeo** em definitivo (selo desligado); CTA "link na descrição".
- Legenda limita também o nº de caracteres por bloco (evita quebra de linha).
- Clipe de teste 16:9 (testsrc, 6 s) no exemplo — confirmado em tela cheia no 9:16.

### 2026-11-25 — Ajustes visuais e de exportação
- Clipe em tela cheia; legenda com caixa 50% fora dos 15% inferiores; `-maxrate 6M -bufsize 12M`;
  transições `xfade`/`zoom_punch`; selo de preço (depois desligado).

### 2026-11-25 — Módulo de montagem
- Narração edge-tts, Ken Burns, fundo desfocado, texto no topo, legenda karaokê, música com ducking,
  export H.264/AAC, `status.json`, `resumo.json`, log diário.
- Correção do áudio com falhas (mixagem separada) + verificação automática; loudness -14 LUFS.
- Trava de preços/valores no roteiro e no post.
