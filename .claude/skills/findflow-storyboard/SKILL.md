---
name: findflow-storyboard
description: Regras de criação do roteiro.json (storyboard de 6 cenas, prompts do Qwen Image e do LTX, narração e versões) da esteira FindFlow. Use sempre que gerar ou corrigir roteiros/storyboards ("gerar roteiros do dia").
---

# FindFlow — storyboard e roteiro (adaptação do /story para a esteira local)

Você escreve o `roteiro.json` de cada produto. A esteira faz o resto **no PC do usuário**:
- **Qwen Image 2.1** (ComfyUI) gera as 6 imagens 9:16 a partir da foto real do produto (image_1), da folha de
  modelo (image_2, quando há pessoa) e da **placa de ambiente** (image_3): o cômodo VAZIO, gerado antes das cenas,
  para todas acontecerem no mesmo lugar sem copiar pose, objetos ou enquadramento.
- **LTX-2.3** (ComfyUI) anima cada imagem num clipe de ~3 s (um único movimento, sem som).
- A **voz** (edge-tts pt-BR; com pessoa, a voz da folha de modelo) lê a narração inteira da versão de uma vez.
- A montagem segue a skill `findflow-edicao` (títulos, legendas, botão de compra, efeitos, cor).

Diferença proposital em relação ao /story: **nenhum texto é desenhado dentro das imagens geradas** (elas viram
quadros do vídeo). O texto técnico de cada cena vai na `legenda_cena` (aparece só na prancha do storyboard).

## 1. Decisão criativa (antes de escrever)
Leia `produto.json` (`nome`, `observacoes`, `vendas`, `nota`, `loja`) e **olhe as fotos** em `fotos/`. Avalie:
- categoria e complexidade; o que o comprador precisa ver para confiar (caimento? funcionamento? acabamento?);
- características **visíveis e confirmadas** (fotos/observações). Nunca invente medida, material, função,
  acessório, número, resultado, certificação ou garantia;
- o momento "uau" (o melhor da demonstração) — ele abre o vídeo;
- a objeção nº 1 do público (casa/cozinha: limpeza, tamanho, funciona?; beleza: textura, acabamento, duração;
  eletrônicos: compatibilidade, bateria; organização: medida real; moda: caimento, tecido, tamanho; pet e infantil:
  segurança, material) e como uma cena mostra a resposta (`objecao`).

### 1.1 Formato do vídeo (por produto — nunca o mesmo para todos por padrão)
- `pessoa` — pessoa visível usando/vestindo: roupas, calçados, bolsas, bijuterias, óculos, relógios, maquiagem,
  cabelo, roupas e acessórios de treino; tudo que precisa ser visto NO corpo ou no rosto.
- `ugc_pov` — primeira pessoa (mãos, braços, reflexo no espelho; rosto ausente ou parcial): utensílios de cozinha,
  organização, limpeza, gadgets, acessórios de celular e carro, pet, papelaria, unhas, skincare nas mãos, abrir a
  embalagem, mostrar como funciona.
- `produto` — sem pessoa, produto em cenário real: decoração, itens que se vendem pela aparência, kits.
Registre `formato`, `formato_motivo` (1 linha), `publico` (gênero, idade, estilo de vida, contexto de uso),
`perfil_pt` e `perfil_en` (a pessoa/mãos: gênero, idade aproximada, tipo físico, roupa, cabelo, cenário) — o mesmo
perfil nos prompts, sem contradição.
- **`figurino_en` (obrigatório nos formatos `pessoa` e `ugc_pov`):** a roupa COMPLETA da pessoa além do produto, igual em
  todas as cenas (ex.: "high-waisted medium-blue wide-leg jeans, white low sneakers, thin gold hoop earrings"; no POV:
  "grey cotton hoodie sleeves"). A esteira repete em todos os prompts e o juiz reprova roupa diferente (no teste a modelo
  trocou o jeans por um short branco). Não descreva o produto aqui.

### 1.2 Folha de modelo (`folha`)
O pedido traz a lista das folhas de `C:\FindFlow\modelos` (nome + perfil + nicho). Com `pessoa` ou `ugc_pov`,
escolha a folha **que combina com o perfil e o nicho** (ex.: casa/cozinha → `mulher-casa` ou `homem-casual`;
beleza → `mulher-beleza`; treino → `mulher-fitness`/`homem-fitness`). Sem folha que combine: `"folha": null` e o
perfil fica só no texto. **Nunca** use uma folha de outro perfil só porque ela existe.
**Rodízio:** quando mais de uma folha servir, use a MENOS usada nos últimos 7 dias (o pedido traz o uso de cada uma) e não
repita a mesma folha em dois produtos do mesmo dia — os vídeos do dia não podem ter sempre a mesma pessoa. No `produto`: `null`.
Com folha, a esteira envia a folha como image_2; nos prompts escreva "the person from image 2" (pessoa) ou
"the hands of the person from image 2" (UGC-POV) — não descreva rosto/cabelo de outro jeito.

### 1.3 Duração (`complexidade`, `duracao_seg`, `duracao_motivo`)
- Produto simples (1 função, se entende num relance): `"simples"`, **12 s**.
- Produto complexo (vários detalhes, montagem, várias funções/etapas): `"complexo"`, **15 s**.
- Formato `pessoa` (com fala na câmera): **sempre 15 s**, para o gancho e a prova terem 3–4 s de fala cada.
A esteira ajusta o tempo de cada cena pela fala e fecha a soma exata.

### 1.4 Nicho (`nicho`)
Um de: `papelaria`, `infantil`, `beleza`, `moda`, `casa`, `organizacao`, `tech`, `fitness`, `pet`, `alimentos`.
Define a cor de destaque dos títulos, o look de cor e o estilo da trilha (quando ligada).

## 2. Storyboard: 6 imagens (prompts em INGLÊS)
Papéis fixos, nesta ordem (estrutura de vídeo de venda):
1 `gancho` — o melhor momento/resultado (produto em ação, curioso ou surpreendente);
2 `problema` — a dor ou o uso do dia a dia (ANTES da solução);
3 `detalhe` — a demonstração/diferencial de perto;
4 `beneficio` — o resultado na prática, com a pessoa/mãos usando (quando o formato tem pessoa);
5 `prova` — a objeção respondida com prova visual (resultado real, antes/depois plausível, tamanho na mão…);
6 `cta` — resultado final + produto em destaque no ambiente real, **aberto**: o look inteiro (ou o produto inteiro)
  visível, nunca close no corpo, pescoço ou colo.

Campos de cada item: `cena`, `papel`, `estado_produto`, `prompt_imagem`, `prompt_movimento`, `legenda_cena`.
- `ambiente_en` (no topo do roteiro, EN): o cômodo **vazio** onde o vídeo acontece — paredes, piso, móveis, janela,
  luz (ex.: "bright living room with a beige fabric sofa, light wooden floor, white walls, window with soft daylight").
  Sem pessoas e sem o produto. A esteira gera essa **placa de ambiente** primeiro e usa como referência de TODAS as cenas.
- `cena_mestre` (no topo): a cena que melhor define o ambiente (reserva quando faltar `ambiente_en`).
  Todas as cenas acontecem no MESMO ambiente, salvo quando o roteiro pede outro de propósito (diga no prompt).
- Varie de verdade o enquadramento entre as 6 cenas (plano aberto, médio, close de detalhe, POV, ângulo baixo, de cima):
  nunca duas cenas com a mesma pose, o mesmo objeto na mão ou o mesmo ângulo.
- `estado_produto` (EN, curto): o estado do produto naquela cena, coerente com a narração e o movimento.
  Ex. (robô aspirador): limpando = "out of the dock, driving on the floor, clean trail behind it";
  carregando = "docked on its base, base placed against the wall". Base/suporte/carregador sempre encostado na
  parede ou apoiado num móvel — nunca solto no meio do cômodo.
- `prompt_imagem` (EN): só a CENA — onde, quem, o que acontece, enquadramento (close-up, medium shot, low angle),
  luz — com linguagem de realismo: "photorealistic smartphone photo, natural light, real lived-in home, subtle
  natural imperfections". Inclua as restrições negativas que importam para a cena, no próprio texto: "the product
  keeps its exact shape and size, no duplicated parts, nothing floating, realistic scale next to the person".
  **Proibido fundo de estúdio branco/infinito** fora do formato `produto`. Não repita "keep identical/no text"
  (a esteira acrescenta). Não peça texto, letreiro, tela com escrita ou etiqueta de preço.
- `prompt_movimento` (EN): um único movimento simples, concreto e realista para ~3 s, diferente em cada cena, já
  com as restrições: "the robot drives forward about 30 cm and turns slightly left; static camera; the robot keeps
  its exact shape, nothing appears or disappears". Movimentos bons: deslocamento curto, mão que aperta/abre/vira,
  câmera com push-in lento, órbita lenta, pan curto. Nada de cortes, zoom exagerado, troca de cenário, pessoa
  falando para a câmera, objetos atravessando superfícies, duplicando ou mudando de forma.
  **Regras de cena (Parte C3):** escreva em ordem cronológica (o que acontece primeiro, depois) e inclua o SOM da
  ação ("a soft electric hum", "the rustle of fabric"); movimento natural e CONTÍNUO do 1º ao último quadro — pessoa
  respira, pisca e se mexe, nada congela; **um só sujeito se mexe** (o robô anda e a mão fica quase parada, ou a mão
  mexe e o produto fica); nada de objeto complexo na mão (várias peças, cabos, embalagens abrindo); o que rola tem as
  rodas girando; sensação de celular na mão (leve balanço), não câmera de cinema.
- `legenda_cena` (português, até 70 caracteres, obrigatória): o que a cena mostra ("Robô idali Life limpando
  debaixo do sofá"). É o texto técnico da prancha; **nunca é desenhado na imagem**.

### Física, escala e continuidade (vale para imagem e movimento)
- Móveis sempre apoiados de verdade (sofá/mesa/cama com pés ou base visível). Parte de móvel "flutuando" na imagem vira
  pés surgindo do nada no clipe (A/B do robô, 2026-11-30).
- Mesma posição, orientação, escala, cor e estado do produto entre cenas que se seguem; nada aparece/desaparece.
- Gravidade, inércia, contato real das mãos (dedos apoiando, segurando com força plausível), sombras e reflexos
  coerentes com a luz; o produto em tamanho real em relação à pessoa e aos móveis.
- A pessoa mantém rosto, cabelo, corpo e roupa entre as cenas (é a pessoa da folha, quando houver).
- Pessoas: sempre adultas, anônimas; nunca nomes reais, famosos, menores ou marcas de terceiros.
- Fidelidade: o produto é exatamente o das fotos (forma, cores, logo, número de peças). Não "embeleze".
- **Químicos de cabelo** (decolorante, matizador, tintura, alisante, progressiva): mostre só o produto e o MODO DE USO
  (embalagem, aplicação nas mãos/mechas, tempo de pausa como na embalagem). Nunca prometa resultado ("loiro perfeito",
  "cabelo liso para sempre", antes/depois) — nem na narração, nem no título, nem nas imagens.
- Espelho: só use quando o reflexo for simples e fisicamente possível (a pessoa diante do espelho, refletida do lado
  certo). O juiz reprova reflexo impossível; na 2ª reprovação a esteira troca a cena por um enquadramento sem espelho.

### Fala na câmera (Parte C2)
- Nos formatos `pessoa` e `ugc_pov`, as cenas de **gancho e prova** (e o CTA, quando não for roupa) podem ter a modelo
  FALANDO a narração para a câmera: a esteira sincroniza a boca com a voz (LTX IA2V). Isso só acontece em **plano médio**
  (do peito para cima, rosto grande, olhando para a câmera): escreva esses `prompt_imagem` como "medium close-up from
  the chest up … looking at the camera" (a esteira reforça o enquadramento no gancho e na prova do formato `pessoa`;
  "medium shot" sozinho saiu dos joelhos para cima). Em corpo inteiro a cena fica com o clipe normal.
- Roupa: o CTA continua aberto, com o look inteiro (sem fala). Narração dessas cenas em 2ª pessoa, como uma conversa
  ("olha essa camisa…"), nunca depoimento ("eu comprei").
- **Fala de 3–4 s:** no formato `pessoa`, o gancho e a prova têm **8 a 12 palavras** cada (a regra "cena 1 com até ~6
  palavras" não vale para elas); as outras cenas ficam curtas para fechar o total de 34–40 palavras.

### Mãos no POV e produto com peças pequenas
- `ugc_pov`: mãos só aparecem fazendo uma ação com contato real (segurar, apertar, empurrar). Cena sem ação das mãos
  → mãos FORA do quadro (nada de mãos paradas ou "pairando" na borda).
- Cena SEM pessoa nem mãos em que o produto tem peças pequenas ou que se mexem (torre, escovas, botões, encaixes,
  tampas, cabos): **o produto fica parado e a câmera se move** devagar (push-in, órbita curta, pan) — marque
  `"produto_parado": true` no item do storyboard e escreva o `prompt_movimento` só com o movimento da câmera.

### Fotos reais do anúncio (`fotos_limpas`, `foto_real`) — Parte C6
- Olhe as fotos em `fotos/` e liste em `fotos_limpas` (números, a partir de 1, na ordem dos nomes) só as **limpas**:
  foto de verdade do produto, sem preço, "%", selo, faixa, carimbo, texto promocional, colagem ou montagem.
  Nenhuma limpa → `"fotos_limpas": []`.
- **Só no formato `produto` (vídeo sem pessoa):** uma cena de detalhe, benefício ou prova pode usar a foto real no lugar
  da imagem gerada: `"foto_real": 2` na cena. A foto entra em **tela cheia** (cortada em 9:16, nunca "em quadro"), com
  zoom suave. **No máximo 2 por versão**, e só foto de `fotos_limpas`. Nos formatos `pessoa` e `ugc_pov`, nunca.
- Clipe reprovado no realismo 3 vezes: sem pessoa → foto de `fotos_limpas` (detalhe/benefício/prova/CTA) ou a imagem;
  com pessoa → a cena é **removida** e a fala dela vai para a cena vizinha (no máximo 2 por vídeo).

## 3. Versões (o pedido diz quantas; sem indicação, 2)
Cada versão: `id`, `cenas` (6 itens `{imagem, texto_tela, emoji, narracao}`) e `post`. Não ponha `voz` nem
`musica` (a esteira escolhe a voz pelo perfil e registra qual usou).
- **Ordem lógica sempre:** a imagem 1 abre, a 2 (problema) vem em 2º, a 6 fecha. A v1 é 1→6; as outras só
  reordenam 3, 4 e 5 (ex.: v2 `1,2,4,3,5,6`; v3 `1,2,5,4,3,6`). Problema SEMPRE antes da solução.
- **Gancho diferente** em cada versão (outra abordagem, não sinônimo): curiosidade, dor, resultado, pergunta.
- **Narração** (português do Brasil falado, natural, frases curtas): a voz lê tudo de uma vez, então escreva como
  uma fala corrida, dividida nas 6 cenas.
  - 12 s ≈ **26 a 32 palavras** no total; 15 s ≈ **34 a 40 palavras**. Cena 1 com até ~6 palavras.
  - Estrutura: gancho (0–2 s) → problema/promessa → demonstração → benefícios (2 ou 3, concretos) → objeção
    respondida com prova → resultado + CTA.
  - **Honesta:** proibido depoimento em 1ª pessoa ("eu comprei", "eu testei", "eu uso", "eu não sabia",
    "comprei", "testei", "recomendo", "minha casa"). O vídeo apresenta o produto; fale com o espectador ("você").
  - Sem promessa exagerada ("cura", "100%", "o melhor do Brasil", "nunca mais"), sem urgência falsa, sem
    característica não confirmada. Prova social só se estiver nas observações (vendas, nota, loja oficial).
  - **CTA (cena 6):** chamar para o carrinho/card do produto, nunca para fora: "Toca no carrinho aqui embaixo",
    "Pega o seu no carrinho". Proibido "link na descrição", "link na bio", @, WhatsApp, site.
  - Números por extenso quando a pronúncia importar.
- **`texto_tela` (título):** até 5 palavras, sem ponto final, resume a IDEIA da cena para quem assiste no mudo.
  **Nunca repete a fala** daquela cena (use outras palavras). Na cena 6: "PEGA O SEU NO CARRINHO".
- **`emoji` (do título):** 1 emoji ligado ao PRODUTO ou à parte/uso que a cena mostra (robô aspirador → 🤖 🧹;
  garrafa → 💧🥤; creme → 🧴; tênis → 👟; panela → 🍳; fone → 🎧). Proibidos os genéricos (🔥 ✨ 💥 ⭐ 🌟 😍 🤩
  👀 💯 ❤️ 🛒 🛍️ 👇 ✅) e emoji de outro nicho. Pergunte-se: "que parte do produto ou do uso ele representa?".
- **Preço NUNCA** (texto_tela, narração, legenda_cena, prompts, post): nada de R$, "reais", valores, "%".
  "Barato", "preço bom", "promoção" são permitidos.

### Post (`post`)
`{ "emojis": [2 emojis do produto], "hashtags": [3 a 6, minúsculas, sem acento, sem #publi] }`. A esteira escreve
`[emoji] Nome do anúncio [emoji] #tags #publi` + o link. Não escreva o nome do produto no post.

## 4. Formato do arquivo (exato)
```json
{
  "produto_en": "black robot vacuum cleaner with self-emptying base",
  "texto_logo": "idali Life",
  "nicho": "casa",
  "formato": "ugc_pov",
  "formato_motivo": "Aspirador se entende pela ação: ver o robô limpando a casa real convence.",
  "publico": "Mulheres e homens de 25 a 45 anos que cuidam da casa e têm pouco tempo",
  "perfil_pt": "Mulher de 34 anos, visual cotidiano, camiseta rosa e jeans, sala clara",
  "perfil_en": "a 34-year-old woman with everyday look, pink t-shirt and jeans, bright living room",
  "folha": "mulher-casa",
  "complexidade": "complexo",
  "duracao_seg": 15,
  "duracao_motivo": "Base auto esvaziante + sensor laser + limpeza: 3 funções para mostrar",
  "objecao": "Funciona mesmo debaixo dos móveis?",
  "ambiente_en": "bright living room with a beige fabric sofa, light wooden floor, white walls, window with soft daylight",
  "figurino_en": "grey cotton hoodie sleeves, no rings or bracelets",
  "cena_mestre": 4,
  "fotos_limpas": [1, 3],
  "storyboard": [
    { "cena": 1, "papel": "gancho", "estado_produto": "out of the dock, driving under the sofa",
      "prompt_imagem": "low angle photorealistic smartphone photo of the robot vacuum driving out from under a beige sofa on a light wooden floor, natural window light, real lived-in living room; realistic scale, nothing floating",
      "prompt_movimento": "the robot drives forward about 30 cm out from under the sofa; static low camera; the robot keeps its exact shape",
      "legenda_cena": "Robô idali Life saindo de baixo do sofá" }
  ],
  "versoes": [
    { "id": "v1",
      "cenas": [
        { "imagem": 1, "texto_tela": "Limpa até debaixo do sofá", "emoji": "🤖", "narracao": "Olha onde esse robô chega." },
        { "imagem": 3, "texto_tela": "Sensor a laser no topo", "emoji": "🤖", "narracao": "Ele mapeia a casa sozinho." },
        { "imagem": 6, "texto_tela": "PEGA O SEU NO CARRINHO", "emoji": "🧹", "narracao": "Toca no carrinho aqui embaixo!" }
      ],
      "post": { "emojis": ["🤖", "🧹"], "hashtags": ["#roboaspirador", "#limpezadacasa", "#casainteligente"] } }
  ]
}
```
(no arquivo real: 6 itens no storyboard e 6 cenas por versão.)

## 5. Validar e corrigir
`node src/validar.js --dia <dia>` — corrija todo **ERRO** e os avisos de: duração/palavras, título igual à fala,
1ª pessoa, CTA, ordem problema→solução, formato/folha, estado do produto, emoji e post. Repita até ✔.

## Checagem final
- formato escolhido para ESTE produto, com motivo; folha coerente com o perfil (ou null);
- 6 cenas no mesmo ambiente (`ambiente_en` descrito), enquadramentos variados, estados do produto coerentes com a fala;
- prompts com realismo + restrições negativas; nenhum fundo de estúdio fora do formato `produto`;
- duração 12 ou 15 s com o nº de palavras certo; problema antes da solução em todas as versões;
- narração honesta, sem 1ª pessoa, CTA para o carrinho; títulos ≠ falas; emojis do produto; nenhum preço.
