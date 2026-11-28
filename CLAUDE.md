# CLAUDE.md — FindFlow (esteira de vídeos de afiliado)

Esteira em Node.js que monta vídeos verticais de produtos para Shopee Vídeo / TikTok.
Fluxo automático: `node src/produzir.js` (ou botão "Produzir o dia" no painel) =
minerar → roteiros/storyboard (você, via `claude -p`) → imagens (ComfyUI local / Gemini) → clipes (ComfyUI local) → montar → _PARA_POSTAR.
Fluxo manual continua valendo: `produtos.txt → novo.js → "gerar roteiros do dia" → material → montar.js --dia`.

## Regras do projeto (sempre)
- Responder e explicar **em português do Brasil**.
- Para etapas novas, **mostrar o plano e esperar aprovação** antes de escrever código.
- **Atualizar o README.md** (passo a passo, problemas comuns, histórico) a cada mudança de uso.
- A aplicação tem **interface gráfica** (painel): módulos novos exportam funções reutilizáveis (não só CLI).
- **O preço NUNCA aparece no vídeo**: nem no `texto_tela`, nem na `narracao`/legenda, nem na `legenda_post`,
  nem no `prompt_imagem`/`prompt_movimento`, nem no selo (`selo_preco.ativo` fica `false`). Também nada de
  "% de desconto". O `preco` do `produto.json` é só registro.
- Chaves de API **só no `.env`** (nunca no código, no config.json ou no git).
- Antes de qualquer alteração em painel/publico, leia e siga .claude/skills/findflow-ui/SKILL.md
- Ambiente: Windows, Node 24, Python via `python -m edge_tts`, ffmpeg no PATH.

---

## Quando o usuário pedir "gerar roteiros do dia"
(O pedido pode vir com detalhes, ex.: "gerar roteiros do dia 2026-11-26 (3 versões por produto, formato storyboard)".)

### 1. Encontrar os produtos
- Dia = hoje (`AAAA-MM-DD`), ou a data que o usuário disser.
- A **pasta dos produtos** vem no pedido (ex.: `pasta dos produtos: C:\FindFlow\trabalho\2026-11-28`); sem ela,
  use a pasta `armazenamento.trabalho` do `config.json` + o dia (ou `saida/<dia>/` se estiver vazia).
  Essa pasta pode ficar fora do projeto (no SSD): leia e grave nela pelo caminho completo.
- Para cada subpasta `NNN_*` que tem `produto.json` e **não tem** `roteiro.json`.
- Leia o `produto.json` (`nome`, `observacoes`; produtos minerados também têm `vendas`, `nota`) e olhe
  as fotos em `fotos/` para entender o produto (cor, formato, uso).
- Não invente características específicas (medidas, materiais, números) que não estejam nas observações/fotos.

### 2. Escrever `roteiro.json` no formato STORYBOARD
São **6 imagens por produto** (o storyboard), compartilhadas por todas as versões. Cada versão tem
**6 cenas**, e cada cena aponta para uma imagem pelo número (`"imagem": 1..6`).
Formato exato (é o que a esteira lê):
```json
{
  "produto_en": "black robot vacuum cleaner with self-emptying base",
  "texto_logo": "idali Life",
  "storyboard": [
    { "cena": 1, "papel": "gancho",    "prompt_imagem": "(EN) visual description of scene 1", "prompt_movimento": "(EN) simple realistic motion" },
    { "cena": 2, "papel": "beneficio", "prompt_imagem": "...", "prompt_movimento": "..." },
    { "cena": 3, "papel": "beneficio", "prompt_imagem": "...", "prompt_movimento": "..." },
    { "cena": 4, "papel": "modelo",    "prompt_imagem": "...", "prompt_movimento": "..." },
    { "cena": 5, "papel": "prova",     "prompt_imagem": "...", "prompt_movimento": "..." },
    { "cena": 6, "papel": "cta",       "prompt_imagem": "...", "prompt_movimento": "..." }
  ],
  "versoes": [
    {
      "id": "v1",
      "voz": "pt-BR-FranciscaNeural",
      "cenas": [
        { "imagem": 1, "texto_tela": "Até 4 palavras", "narracao": "Gancho forte aqui." },
        { "imagem": 2, "texto_tela": "Benefício 1",    "narracao": "..." },
        { "imagem": 3, "texto_tela": "Benefício 2",    "narracao": "..." },
        { "imagem": 4, "texto_tela": "...",            "narracao": "..." },
        { "imagem": 5, "texto_tela": "...",            "narracao": "..." },
        { "imagem": 6, "texto_tela": "Link na descrição", "narracao": "CTA sem preço." }
      ],
      "legenda_post": "Texto do post (1–2 frases, pode ter emoji).",
      "hashtags": ["#achadinhos", "#shopee", "#..."]
    }
  ]
}
```

**Storyboard (as 6 imagens) — os prompts são em INGLÊS** (os modelos de imagem e vídeo entendem melhor):
- `produto_en`: o produto em inglês, curto e visual (cor + tipo + parte marcante), ex.: "black robot vacuum
  cleaner with self-emptying base". A esteira monta: "Place the <produto_en> from image 1 into a new vertical
  realistic smartphone photo: <prompt_imagem> Keep the product exactly identical to image 1…".
- `texto_logo`: o texto do logo, **só se ele aparecer legível nas fotos** ou a marca estiver clara no nome; senão omita.
- `prompt_imagem` (EN): só a CENA — onde, quem, o que acontece, enquadramento (close-up, medium shot, low angle),
  luz. Ex.: "the robot vacuum cleaning a light wooden living room floor next to a beige sofa, soft window light,
  low camera angle". Não repita "keep identical/no text" (a esteira já acrescenta).
- Cena 1 = **gancho** visual forte (o momento mais curioso/surpreendente). Cena 6 = **CTA** (produto em destaque).
- Inclua pelo menos uma imagem com **pessoa usando o produto** (`papel: "modelo"`).
- Pessoas: **sempre adultas, anônimas, genéricas** ("a woman", "a man's hands"). Nunca nomes de pessoas reais, famosos ou marcas de terceiros.
- `prompt_movimento` (EN): o movimento do clipe de ~3 s feito a partir daquela imagem — **simples e realista,
  diferente em cada cena** (ex.: "the robot glides slowly forward, side brushes spinning; slow push-in",
  "a hand presses the button and the lid opens; static camera", "slow orbit around the product").
  Um único movimento principal; nada de cortes, zoom exagerado ou mudanças de cenário.
- Nada de preço, "R$", "%", "promoção de X reais" nos prompts.

**Versões:**
- **Número de versões** = o que o pedido disser; sem indicação, **3**.
- **Duração total 12–15 s.** A fala corre a ~3,3 palavras/s, com uma pausa curta entre as cenas → cerca de
  **30 a 38 palavras** somando as narrações das 6 cenas (cada cena com 1 frase bem curta, ~4 a 6 palavras).
- **Gancho forte nos 2 primeiros segundos** (cena 1, até ~6 palavras): curiosidade, dor ou surpresa
  ("Para tudo!", "Ninguém te conta isso…", "Eu não sabia que precisava disso").
- **2 ou 3 benefícios** concretos, tirados das observações/fotos.
- **Prova social** se as observações tiverem (nº de vendas, nota). Não inventar números.
- **Última cena = CTA sem preço**: "O link está na descrição", "Corre no link antes que acabe", "Confere no link".
  Palavras como "barato", "preço bom", "promoção" são permitidas; **valores não** (R$, "reais", "49,90", "%").
- `texto_tela`: **no máximo 4 palavras**, sem ponto final, sem preço.
- `narracao`: português do Brasil natural, falado, frases curtas. Números por extenso quando a pronúncia importar.
- Não usar os campos `"tipo"` nem `"arquivo"` (a esteira escolhe imagem, clipe ou foto sozinha).
- `legenda_post`: 1–2 frases + emoji opcional. `hashtags`: 4 a 6, sempre `#achadinhos` e `#shopee`.

Variação entre as versões (obrigatório):
- **Gancho diferente** em cada versão (abordagem diferente, não só sinônimos).
- **Ordem das cenas diferente**: a v1 segue as imagens 1→6; as outras reordenam as imagens do meio
  (ex.: v2 `1,4,5,2,3,6`; v3 `1,3,2,4,5,6`). Mantenha a imagem 1 abrindo e a 6 fechando em todas
  (a imagem 1 é o gancho e é sempre animada).
- **Voz diferente**: v1 `pt-BR-FranciscaNeural`, v2 `pt-BR-AntonioNeural`, v3 `pt-BR-ThalitaMultilingualNeural`.
- A música já é sorteada diferente por versão pela esteira (não colocar `"musica"` no roteiro).
- `legenda_post` diferente em cada versão.

### 3. Escrever `prompts.md` na pasta do produto (para o modo `flow_manual`)
```markdown
# Prompts — <nome do produto>

## Imagem da modelo (ChatGPT / Gemini)
Anexe a foto do produto (fotos/...) como referência e use:
> <prompt em português: foto realista vertical 9:16, pessoa brasileira adulta usando/segurando o produto
> num ambiente coerente com o uso, luz natural, estilo UGC de celular, produto IDÊNTICO ao da foto
> de referência (cor, formato, detalhes), sem texto, sem logos, sem marca d'água>

Salve como: `NNN_modelo.jpg`

## Clipe de 6 s (Google Flow)
Use a foto do produto como imagem de referência (frame inicial / ingrediente) e o prompt:
> <prompt: vídeo vertical 9:16 de 6 segundos, ação concreta mostrando o produto em uso no
> momento do gancho, movimento de câmera simples (push-in lento ou handheld leve), produto idêntico
> à referência, iluminação natural, sem texto, sem legendas, sem pessoas falando>

Salve como: `NNN_clipe.mp4`
```
- Troque `NNN` pelo número do produto (ex.: `003_modelo.jpg`) — é o que o `organizar.js` usa.
- O clipe deve ilustrar o **gancho da v1**.

### 4. Validar e corrigir
```powershell
node src/validar.js --dia <dia>
```
- Corrija todos os **ERRO** e os avisos de duração (fora de 12–15 s), de `texto_tela` com mais de 4 palavras
  e de CTA na última cena.
- Repita até ficar ✔ (ou só avisos aceitáveis).

### 5. Responder ao usuário
Liste os produtos com roteiro criado (nº de versões e duração estimada de cada uma). Próximo passo:
no fluxo automático a esteira gera as imagens e os vídeos sozinha; no manual, gerar o material com os
`prompts.md`, salvar com o prefixo do produto e rodar `node src/organizar.js`.
