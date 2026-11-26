# Top Achados — Esteira de vídeos de afiliado

Produz em massa vídeos verticais de produtos (1080x1920, 30fps) para **Shopee Vídeo / TikTok**:
narração com voz neural, zoom nas fotos, legendas estilo TikTok, música, **2–3 versões por produto**
e uma pasta pronta para postar com todos os textos.

> **Situação atual:** tudo pode ser feito pelo **painel web** (`npm run painel` → http://localhost:3333)
> ou pelos comandos de terminal, que continuam funcionando.

---

## Sumário
1. [Instalação (uma vez só)](#1-instalação-uma-vez-só)
2. [Usando pelo painel (recomendado)](#usando-pelo-painel-recomendado)
3. [Fluxo do dia a dia pelo terminal (resumo)](#2-fluxo-do-dia-a-dia-resumo)
4. [Passo a passo do dia pelo terminal](#3-passo-a-passo-do-dia)
4. [Conferir e publicar](#4-conferir-e-publicar)
5. [Testar com o exemplo](#5-testar-com-o-exemplo)
6. [Personalizar (config.json)](#6-personalizar-configjson)
7. [Problemas comuns](#7-problemas-comuns)
8. [Regras importantes](#8-regras-importantes)
9. [Referência técnica](#9-referência-técnica)
10. [Roteiro de evolução](#roteiro-de-evolução)
11. [Histórico de mudanças](#histórico-de-mudanças)

---

## 1. Instalação (uma vez só)

Você precisa de: **Node.js**, **Python** com o pacote **edge-tts**, e **ffmpeg**.

**1.1 — Abra o terminal na pasta do projeto**
No VS Code: menu *Terminal → Novo Terminal*. Ou no Explorer, clique com o botão direito na pasta
`top-achados-esteira` → *Abrir no Terminal*.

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
| ffmpeg | `winget install Gyan.FFmpeg` e depois feche e abra o terminal |

**1.4 — Instale as dependências do painel** (uma vez, na pasta do projeto):
```powershell
npm install
```

A narração usa o serviço de voz da Microsoft: **precisa de internet**.

**1.5 — Baixou o projeto do git?** O repositório traz só o código. Não vêm junto (veja o `.gitignore`):
`node_modules/` (rode `npm install`), `saida/` (produtos e vídeos), `entrada/produtos.txt`, `logs/`,
as **músicas** de `assets/musicas/` e as **fontes** de `assets/fontes/` — coloque as suas nessas pastas.
Para testar sem material real: `node src/exemplo/criar-exemplo.js` (gera também uma música de teste).

---

## Usando pelo painel (recomendado)

**Abrir:** na pasta do projeto, rode
```powershell
npm run painel
```
e abra **http://localhost:3333** no navegador. Deixe essa janela do terminal aberta enquanto usa
(Ctrl+C fecha o painel). O painel só aceita acesso deste computador.

No topo: o **dia de trabalho** (padrão: hoje — mude para ver/editar outro dia) e os indicadores
de **montagem**, **organizador** e **Claude**.

### O dia a dia pelas abas
| # | Aba | O que fazer |
|---|---|---|
| 1 | **Novos produtos** | Preencha nome, preço (só registro), link e observações — ou cole várias linhas `nome \| preço \| link \| observações`. Clique **Criar produtos**. |
| 2 | **Roteiros** | Clique **Gerar roteiros do dia**: o Claude escreve o roteiro (2–3 versões) e o `prompts.md` de cada produto sem roteiro; o andamento aparece no log. Depois, clique num produto para **ver e editar** cada versão (cenas, voz, legenda, hashtags) e **Salvar** — preço é bloqueado e a duração estimada aparece. |
| 3 | **Material** | Em cada produto: **Copiar prompt da modelo** → cole no ChatGPT/Gemini com a foto do produto; **Copiar prompt do clipe** → cole no Google Flow. **Arraste** as fotos, a imagem da modelo e o clipe para as áreas do card (ou clique nelas para escolher). Passe o mouse numa miniatura e clique ✕ para remover. Prefere baixar e deixar organizar sozinho? Clique **Ligar** no *Organizador de Downloads* e salve os arquivos como `003_xxx.jpg`. |
| 4 | **Montagem** | Clique **Montar vídeos do dia**. Cada versão tem sua barra de progresso e o log mostra tudo ao vivo. Versões prontas são puladas. **Refazer** gera de novo um vídeo específico. Só roda uma montagem por vez (nem pelo painel, nem pelo terminal ao mesmo tempo). |
| 5 | **Postar** | Os vídeos prontos, na ordem. Assista à prévia, **Copiar legenda** (texto + hashtags), **Copiar link**, **Baixar vídeo** e, depois de publicar, **Marcar como postado**. |
| 6 | **Hoje** | Resumo do dia: produtos, vídeos prontos, pendentes, com erro e postados, e o que falta em cada produto. |
| 7 | **Histórico** | Vídeos feitos e postados por dia. Clique num dia para abri-lo. |

> **Sobre "Gerar roteiros do dia":** o painel executa o Claude Code (a extensão do VS Code já traz o
> programa — o painel o encontra sozinho). Ele usa **a sua conta do Claude**. Por segurança, o Claude
> só pode ler o projeto, escrever dentro de `saida/` e rodar `node src/validar.js`.
> Se aparecer "Claude não encontrado", defina o caminho do `claude.exe` em `config.json → claude.caminho`.

---

## 2. Fluxo do dia a dia (resumo)

```
 1. entrada/produtos.txt        você lista os produtos do dia
 2. node src/novo.js            cria as pastas dos produtos
 3. "gerar roteiros do dia"     você pede ao Claude: roteiros (2–3 versões) + prompts de imagem/clipe
 4. gerar imagens e clipes      ChatGPT/Gemini (modelo) e Google Flow (clipe), salvando com o nº do produto
 5. node src/organizar.js       move os downloads para as pastas certas (deixe rodando)
 6. node src/montar.js --dia    monta todos os vídeos (em paralelo)
 7. _PARA_POSTAR/               vídeos numerados + postar.txt com todos os textos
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
Cria `saida\<hoje>\003_mini-liquidificador-portatil-usb\` (numeração continua a do dia) com
`produto.json`, as pastas `fotos\`, `clipes\`, `modelo\` e o status **aguardando material**.
- Produto repetido no mesmo dia (mesmo link ou nome) não é criado de novo.
- O `produtos.txt` é renomeado para `produtos_<dia>_processado.txt`, para não rodar duas vezes.
- Outro dia: `node src/novo.js --dia 2026-11-26`.

### Passo 3 — Peça ao Claude: **"gerar roteiros do dia"**
No Claude Code (nesta pasta), escreva **gerar roteiros do dia**. Para cada produto sem roteiro ele cria:
- `roteiro.json` com **2 ou 3 versões** (ganchos, ordem das cenas e vozes diferentes), 15–25 s cada;
- `prompts.md` com o prompt da **imagem da modelo** (ChatGPT/Gemini) e do **clipe de 6 s** (Google Flow).

As regras que ele segue estão no `CLAUDE.md`. Para conferir os roteiros a qualquer momento:
```powershell
node src/validar.js --dia 2026-11-25
```

### Passo 4 — Gere as imagens e os clipes
Abra o `prompts.md` de cada produto e use os prompts com a **foto do produto como referência**.
**Salve os arquivos começando com o número do produto:**

| Arquivo | Vai para |
|---|---|
| `003_foto1.jpg`, `003_frente.png`… | `fotos\` |
| `003_modelo.jpg` (tem "modelo" no nome) | `modelo\` |
| `003_clipe.mp4` (qualquer vídeo) | `clipes\` |

Fotos do anúncio também entram assim (ex.: `003_foto-shopee.webp`).
**Sem clipe ou sem modelo tudo bem**: o vídeo sai do mesmo jeito (veja [modo sem clipe](#modo-sem-clipe)).

### Passo 5 — Deixe o organizador rodando
```powershell
node src/organizar.js
```
Ele vigia a pasta **Downloads** e, quando aparece um arquivo `NNN_...`, move para a pasta certa do
produto do dia e atualiza o status (fica **pendente** quando já tem foto e roteiro). Espera o download
terminar antes de mover. **Ctrl+C** para parar.
- Só organizar o que já está lá e sair: `node src/organizar.js --uma-vez`
- Outra pasta: `--pasta "D:\MeusArquivos"` · outro dia: `--dia 2026-11-26`

Também dá para copiar os arquivos direto para `fotos\`, `clipes\` e `modelo\`, sem o organizador.

### Passo 6 — Monte os vídeos
```powershell
node src/montar.js --dia 2026-11-25
```
- Monta **2 produtos ao mesmo tempo** (ajuste em `config.json → workers` ou `--workers 3`).
- Cada produto gera `final_v1.mp4`, `final_v2.mp4`… e `post_v1.txt`, `post_v2.txt`….
- **Retomada automática:** se cair no meio (luz, Ctrl+C), rode o mesmo comando: o que já tem
  `final_vN.mp4` é pulado. Para refazer tudo: `--refazer`.
- Produtos sem roteiro ou sem imagens aparecem como **aguardando** (não são falhas).
- Um produto só: `node src/montar.js "saida\2026-11-25\003_mini-liquidificador-portatil-usb"`.

No fim aparece o resumo:
```
==================== RESUMO ====================
Produtos: 5  (ok: 4 | aguardando: 1 | com falha: 0)
Vídeos gerados agora: 2   já prontos (pulados): 6   falhas: 0
  ✔ 003_mini-liquidificador-portatil-usb — v1 já pronto, v2 já pronto, v3 19.13s
  ...
Aguardando (não são falhas):
  … 005_luminaria-led-de-mesa-dobravel — sem imagens (fotos/ ou modelo/)
Para postar: 8 vídeo(s) em ...\saida\2026-11-25\_PARA_POSTAR
Tempo total: 26s
================================================
```

---

## 4. Conferir e publicar

Tudo pronto fica em **`saida\<dia>\_PARA_POSTAR\`**:
```
01_mini-liquidificador-portatil-usb_v1.mp4
02_mini-liquidificador-portatil-usb_v2.mp4
03_organizador-de-gaveta-kit-6_v1.mp4
...
postar.txt     ← legenda + hashtags + link de cada vídeo, na mesma ordem
```
Poste o vídeo `01_…` com o texto do bloco `01_…` do `postar.txt`, e assim por diante.
A pasta é refeita a cada `montar.js` (não guarde arquivos seus dentro dela).

Em cada pasta de produto também ficam `final_vN.mp4`, `post_vN.txt` e o `status.json`.
Na pasta do dia, `resumo.json`. Histórico detalhado em `logs\AAAA-MM-DD.log`.

---

## 5. Testar com o exemplo

```powershell
node src/exemplo/criar-exemplo.js
node src/montar.js --dia 2026-11-25      # use a data que aparecer na mensagem
```
Cria dois produtos com imagens de teste neutras: o **001** (com clipe de teste 16:9, modelo e 2 versões)
e o **002** (nome com acentos, **sem clipe e sem modelo** — testa o modo sem clipe).

---

## 6. Personalizar (`config.json`)

| Quero… | Altere |
|---|---|
| Montar mais/menos vídeos ao mesmo tempo | `workers` (padrão `2`; cada worker usa bastante CPU) |
| Vozes usadas nas versões (quando o roteiro não diz) | `vozes_variacao` |
| Voz padrão (roteiro de 1 versão) | `voz_padrao` |
| Fala mais rápida/lenta | `velocidade_fala` (ex.: `"+15%"`, `"-5%"`) |
| Texto do topo maior/menor | `texto_tela.tamanho` |
| Legenda mais alta/baixa na tela | `legenda.margem_inferior` (maior = mais alto) |
| Cor da palavra destacada | `legenda.cor_destaque` (ex.: `"#00E5FF"`) |
| Mais/menos palavras por vez na legenda | `legenda.palavras_por_bloco`, `legenda.max_caracteres_bloco` |
| Caixa atrás da legenda | `legenda.caixa` (`true`/`false`), `legenda.opacidade_caixa` (`0.5` = 50%) |
| Área livre embaixo (interface do app) | `zona_segura_inferior_pct` (padrão `15`) |
| Música mais alta/baixa | `musica.volume` (ex.: `0.10` a `0.25`) |
| Desligar a música | `musica.ativa: false` |
| Zoom nas fotos | `ken_burns.zoom_maximo` (ex.: `1.10` a `1.25`) |
| Gancho sem clipe (zoom e texto) | `gancho_sem_clipe.zoom_final`, `duracao_zoom_seg`, `escala_texto`, `cor_texto` |
| Cena de modelo/foto faltando | `cena_faltando`: `"substituir"` (usa outra imagem) ou `"pular"` |
| Tipo de transição | `transicao.tipo`: `"xfade"`, `"zoom_punch"` ou `"nenhuma"` |
| Duração/estilo da transição | `transicao.duracao_seg` (`0.2`), `transicao.efeito_xfade` (`"fade"`, `"slideleft"`…) |
| Pasta vigiada pelo organizador | `organizar.pasta_downloads` (vazio = Downloads do Windows) |
| Qualidade/tamanho do vídeo | `video.crf` (menor = melhor), `video.maxrate` / `video.bufsize` |
| Apagar arquivos temporários | `manter_trabalho: false` |

**Músicas:** arquivos `.mp3`/`.m4a` em `assets\musicas\`. Cada versão usa uma música diferente
(quando há músicas suficientes). Apague o `musica-teste.m4a` quando colocar as suas.
Use apenas músicas com licença para uso comercial.

**Fontes:** nome de uma fonte instalada no Windows (ex.: `"Arial"`, `"Impact"`), ou coloque o `.ttf`/`.otf`
em `assets\fontes\` e escreva o nome da família em `"fonte"`.

---

## 7. Problemas comuns

| Mensagem | Solução |
|---|---|
| `Programa "ffmpeg" não encontrado no PATH` | instale o ffmpeg (passo 1.3) e reabra o terminal |
| `edge-tts falhou` / `Falha na narração` | verifique a internet; teste `python -m edge_tts --version` |
| `Não consegui substituir final_v1.mp4: ele está aberto…` | feche o vídeo no player e rode de novo |
| `Não consegui limpar _PARA_POSTAR/...` | feche os vídeos da pasta `_PARA_POSTAR` e rode de novo |
| `Roteiro inválido: ... contém valor` | tire o preço do `texto_tela`, da `narracao` e da `legenda_post` |
| Produto em **aguardando — sem roteiro.json** | peça "gerar roteiros do dia" |
| Produto em **aguardando — sem imagens** | coloque ao menos uma imagem em `fotos\` ou `modelo\` |
| Organizador: `não existe produto 007` | o número no nome do arquivo não bate com nenhum produto do dia |
| Organizador: `tipo de arquivo não reconhecido` | só imagens (jpg/png/webp) e vídeos (mp4/mov/webm) |
| `roteiro.json inválido` | erro de digitação no JSON — rode `node src/validar.js` para ver onde |
| `final_vN.mp4 reprovado na verificação` | o vídeo saiu com defeito e não foi salvo; rode de novo |
| Computador muito lento durante a montagem | diminua `workers` para `1` |
| Painel: `A porta 3333 já está em uso` | o painel já está aberto em outra janela; feche-a (ou mude `painel.porta`) |
| Painel: página não abre | confira se o `npm run painel` está rodando; rode `npm install` se for a primeira vez |
| Painel: `Claude não encontrado` | defina `claude.caminho` no `config.json` com o caminho do `claude.exe` |
| Painel: `Já existe uma montagem em andamento` | espere terminar (pode ter sido iniciada pelo terminal) |
| Painel: arquivo arrastado recusado | aceitos: fotos/modelo `jpg`, `png`, `webp`; clipe `mp4` |

---

## 8. Regras importantes

### O preço NUNCA aparece no vídeo
Preços e descontos variam de anúncio para anúncio. Por isso o preço **não aparece** no texto da tela,
na legenda, na narração, no post, nem em selo. O CTA é sempre do tipo **"link na descrição"**.
- A esteira **bloqueia** roteiros com valores (R$, "49,90", "reais", "30% off"…) e indica a cena.
  Ajuste em `config.json → bloqueio_valores`.
- Limitação: número por extenso sem a palavra "reais" ("quarenta e nove e noventa") não é detectado.
- O selo de preço existe no código, mas fica **desligado** (`selo_preco.ativo: false`).

### Modo sem clipe
O vídeo **nunca deixa de sair por falta de clipe**:
- Cena `clipe` sem arquivo → usa a **imagem da modelo** ou, se não houver, a **melhor foto**
  (maior resolução). Na abertura, essa imagem entra com **zoom rápido** e **texto do topo maior e amarelo**.
- Cena `modelo` sem imagem → usa outra foto (ou é pulada, com `cena_faltando: "pular"`).
- Só não sai vídeo se o produto não tiver **nenhuma** imagem (fica "aguardando").

### Área livre na parte de baixo
Os 15% inferiores da tela ficam cobertos pelos botões da Shopee/TikTok. A legenda fica sempre acima.

---

## 9. Referência técnica

### `roteiro.json` (com versões)
```json
{
  "versoes": [
    { "id": "v1", "voz": "pt-BR-FranciscaNeural",
      "cenas": [ { "tipo": "clipe", "texto_tela": "Até 4 palavras", "narracao": "Gancho." }, ... ],
      "legenda_post": "...", "hashtags": ["#achadinhos", "#shopee"] },
    { "id": "v2", "voz": "pt-BR-AntonioNeural", "cenas": [ ... ], "legenda_post": "...", "hashtags": [ ... ] }
  ]
}
```
- `tipo`: `clipe` / `foto` / `modelo`. `arquivo` (opcional): nome do arquivo; sem ele, usa o próximo da pasta.
- Opcionais na cena: `inicio` (s, de onde começar o clipe), `duracao` (cena sem narração).
- Opcionais na versão: `voz`, `velocidade`, `musica` (nome de um arquivo de `assets/musicas`).
- O formato antigo (sem `versoes`, com `cenas` direto) continua aceito e gera `final_v1.mp4`.
- Vozes pt-BR: `pt-BR-FranciscaNeural`, `pt-BR-AntonioNeural`, `pt-BR-ThalitaMultilingualNeural`.

### Saídas e status
- `final_vN.mp4`: H.264 (`-crf 20 -preset veryfast -maxrate 6M -bufsize 12M`) + AAC 192k, -14 LUFS.
  Antes de salvar, a esteira **verifica** resolução, codecs e continuidade do áudio.
- `status.json`: `etapa` (`aguardando material`, `pendente`, `narração`, `render`, `concluído`, `erro`),
  `inicio`, `fim`, `duracao_video`, `erro`, `material` {fotos, clipes, modelo}, `tem_roteiro`,
  `versoes` {v1: {etapa, duracao, erro}}.
- `resumo.json` (dia): `total`, `concluidos`, `com_erro`, `aguardando_material`, `pendentes`, `total_videos`, `produtos`.

### Comandos
| Comando | Função |
|---|---|
| `npm run painel` | painel web em http://localhost:3333 |
| `npm run teste:painel [-- --dia D]` | teste automático do painel num navegador (Edge) — com o painel aberto |
| `node src/novo.js [--dia D] [--arquivo X]` | produtos.txt → pastas dos produtos |
| `node src/validar.js [--dia D \| <pasta>]` | confere roteiros (formato, preço, duração estimada) |
| `node src/organizar.js [--dia D] [--pasta P] [--uma-vez]` | organiza downloads nos produtos |
| `node src/montar.js --dia D [--workers N] [--refazer]` | monta todos os vídeos do dia |
| `node src/montar.js <pasta> [--refazer]` | monta um produto |
| `node src/exemplo/criar-exemplo.js` | cria produtos de teste |

### Módulos (`src/`)
| arquivo | função |
|---|---|
| `montar.js` | CLI da montagem e resumo |
| `montagem.js` | montagem de vários produtos (fila paralela) + trava única (painel e terminal) |
| `pipeline.js` | um produto: versões, retomada, modo sem clipe, etapas, progresso |
| `material.js` | listar/salvar/remover fotos, modelo e clipes (upload do painel) |
| `prompts.js` | lê os prompts da modelo e do clipe do `prompts.md` |
| `claude.js` | encontra e executa o Claude Code (`claude -p`) com permissões mínimas |
| `novo.js` | criação de produtos (`criarProdutos`, `lerListaProdutos`) |
| `organizar.js` | organizador de downloads (`organizarUmaVez`, `classificar`) |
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
ao produto/versão. A trava da montagem é o arquivo `logs/.montagem.lock` (liberada sozinha se o processo morrer).

### Observações
- O edge-tts 7.x gera o SRT por frase; o tempo de cada palavra é estimado pelo tamanho das palavras.
- A mixagem de áudio é feita num comando separado do vídeo (juntos, o ffmpeg perdia trechos de áudio).
- Com `xfade`, cada cena (menos a última) é renderizada com a duração da transição a mais no fim,
  para a narração e as legendas não se deslocarem.
- Velocidade medida da fala: ~2,6 palavras/s (usada pelo `validar.js` para estimar a duração).

---

## Roteiro de evolução

| Etapa | Situação |
|---|---|
| Montagem dos vídeos | ✅ pronto |
| Preparação: `novo.js`, roteiros via Claude, `organizar.js` | ✅ pronto |
| Produção em massa: paralelo, retomada, versões, modo sem clipe, `_PARA_POSTAR` | ✅ pronto |
| **Painel web** — novos produtos, roteiros (Claude + editor), material (arrastar e soltar), montagem ao vivo, postar, histórico | ✅ pronto |
| Coleta automática de produtos / links de afiliado | 💡 a definir |

Este README é atualizado a cada etapa nova.

---

## Histórico de mudanças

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
