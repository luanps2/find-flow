# CLAUDE.md — FindFlow (esteira de vídeos de afiliado)

Esteira em Node.js que monta vídeos verticais de produtos para Shopee Vídeo / TikTok.
Fluxo automático: `node src/produzir.js` (ou botão "Produzir o dia" no painel) =
minerar → roteiros/storyboard (você, via `claude -p`) → imagens (ComfyUI local) → clipes (ComfyUI local) → montar → _PARA_POSTAR.
Tudo roda no PC do usuário (sem APIs pagas). Se o ComfyUI falhar, o vídeo sai com as fotos do produto (Ken Burns).
Cadastro manual continua valendo: `produtos.txt → novo.js → "gerar roteiros do dia" → produzir/montar`.

## Regras do projeto (sempre)
- Responder e explicar **em português do Brasil**.
- Para etapas novas, **mostrar o plano e esperar aprovação** antes de escrever código.
- **Atualizar o README.md** (passo a passo, problemas comuns, histórico) a cada mudança de uso.
- A aplicação tem **interface gráfica** (painel): módulos novos exportam funções reutilizáveis (não só CLI).
- **O preço NUNCA aparece no vídeo**: nem no `texto_tela`, nem na `narracao`/legenda, nem no `post`,
  nem na `legenda_cena`, nem no `prompt_imagem`/`prompt_movimento`. Também nada de "% de desconto". O `preco` do `produto.json` é só registro.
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
    { "cena": 1, "papel": "gancho",    "prompt_imagem": "(EN) scene", "prompt_movimento": "(EN) one simple motion", "legenda_cena": "Robô aspirador idali Life saindo da base sozinho" },
    { "cena": 2, "papel": "problema",  "prompt_imagem": "...", "prompt_movimento": "...", "legenda_cena": "..." },
    { "cena": 3, "papel": "detalhe",   "prompt_imagem": "...", "prompt_movimento": "...", "legenda_cena": "..." },
    { "cena": 4, "papel": "beneficio", "prompt_imagem": "...", "prompt_movimento": "...", "legenda_cena": "..." },
    { "cena": 5, "papel": "prova",     "prompt_imagem": "...", "prompt_movimento": "...", "legenda_cena": "..." },
    { "cena": 6, "papel": "cta",       "prompt_imagem": "...", "prompt_movimento": "...", "legenda_cena": "..." }
  ],
  "versoes": [
    {
      "id": "v1",
      "voz": "pt-BR-FranciscaNeural",
      "cenas": [
        { "imagem": 1, "texto_tela": "Até 4 palavras", "narracao": "Gancho forte aqui." },
        { "imagem": 2, "texto_tela": "...", "narracao": "..." },
        { "imagem": 3, "texto_tela": "...", "narracao": "..." },
        { "imagem": 4, "texto_tela": "...", "narracao": "..." },
        { "imagem": 5, "texto_tela": "...", "narracao": "..." },
        { "imagem": 6, "texto_tela": "Link na descrição", "narracao": "O link está na descrição!" }
      ],
      "post": { "emojis": ["🤖", "🧹"], "hashtags": ["#roboaspirador", "#limpeza", "#casa"] }
    }
  ]
}
```

**Storyboard premium (as 6 imagens) — prompts em INGLÊS** (os modelos de imagem e vídeo entendem melhor):
- **Papéis fixos, nesta ordem:** 1 `gancho` (o momento mais curioso/surpreendente), 2 `problema` (a dor ou o
  uso do dia a dia), 3 `detalhe` (o diferencial, de perto), 4 `beneficio` (o resultado na prática, com
  **pessoa usando o produto**), 5 `prova` (resultado/antes-depois/produto em uso real), 6 `cta` (produto em destaque).
- `produto_en`: o produto em inglês, curto e visual (cor + tipo + parte marcante), ex.: "black robot vacuum
  cleaner with self-emptying base". A esteira monta o prompt de imagem no formato de instrução: "Place the
  <produto_en> from image 1 into a new vertical realistic smartphone photo: <prompt_imagem> Keep the product exactly
  identical to image 1 (logo "<texto_logo>")… single photo, no text, no watermark".
- `texto_logo`: a marca/logo, **só se aparecer legível nas fotos** ou estiver clara no título do anúncio; senão omita.
- `prompt_imagem` (EN): só a CENA — onde, quem, o que acontece, enquadramento (close-up, medium shot, low angle),
  luz. Ex.: "the robot vacuum cleaning a light wooden living room floor next to a beige sofa, soft window light,
  low camera angle". Não repita "keep identical/no text" (a esteira já acrescenta).
- `prompt_movimento` (EN): o movimento do clipe de ~3 s feito a partir daquela imagem — **simples, realista e
  diferente em cada cena** (ex.: "the robot glides slowly forward, side brushes spinning; slow push-in",
  "a hand presses the button and the lid opens; static camera", "slow orbit around the product").
  Um único movimento principal; nada de cortes, zoom exagerado ou mudanças de cenário.
- `legenda_cena` (**português**, obrigatória, até 70 caracteres): uma frase curta que descreve o produto/marca
  naquela cena ("Robô aspirador idali Life limpando debaixo do sofá"). Vai como contexto para o vídeo e aparece
  na prancha do storyboard; **nunca é desenhada na imagem**.
- Pessoas: **sempre adultas, anônimas, genéricas** ("a woman", "a man's hands"). Nunca nomes de pessoas reais, famosos ou marcas de terceiros.
- Nada de preço, "R$", "%", "promoção de X reais" nos prompts nem na `legenda_cena`.

**Versões:**
- **Número de versões** = o que o pedido disser; sem indicação, **2**.
- **Duração total 12–15 s.** A fala corre a ~3,3 palavras/s, com uma pausa curta entre as cenas → cerca de
  **30 a 38 palavras** somando as narrações das 6 cenas (cada cena com 1 frase bem curta, ~4 a 6 palavras).
- **Gancho forte nos 2 primeiros segundos** (cena 1, até ~6 palavras): curiosidade, dor ou surpresa
  ("Para tudo!", "Ninguém te conta isso…", "Eu não sabia que precisava disso").
- **2 ou 3 benefícios** concretos, tirados das observações/fotos.
- **Prova social** se as observações tiverem (nº de vendas, nota, "loja oficial"). Não inventar números.
- **Última cena = CTA sem preço, com "link na descrição"**: "O link está na descrição", "Corre no link da descrição".
  Palavras como "barato", "preço bom", "promoção" são permitidas; **valores não** (R$, "reais", "49,90", "%").
- `texto_tela`: **no máximo 4 palavras**, sem ponto final, sem preço. Na última cena: "Link na descrição".
- `narracao`: português do Brasil natural, falado, frases curtas. Números por extenso quando a pronúncia importar.
- Não usar os campos `"tipo"` nem `"arquivo"` (formato antigo, recusado pela validação): a esteira escolhe clipe, imagem ou foto sozinha.

**Post de cada versão (`post`)** — a esteira escreve o `post_vN.txt` com 2 linhas:
`[emoji] Nome do produto igual ao anúncio [emoji] #hashtag1 #hashtag2 #hashtag3 #publi` e o link de afiliado.
- `post.emojis`: **exatamente 2 emojis com relação direta com o produto** (robô aspirador → "🤖" e "🧹";
  garrafa térmica → "🥤" e "❄️"). Nunca genéricos (🔥 ✨ 💥 ⭐ 🌟 😍 🤩 👀 💯 ❤️ 🛒 🛍️ 👇 ✅).
- `post.hashtags`: **3 a 6**, em português, minúsculas, **sem acento** e sem espaço (`#roboaspirador`,
  `#limpezadacasa`). Não coloque `#publi` (a esteira põe sempre no fim).
- O nome do produto vem do anúncio (`produto.json`); não escreva o nome no `post`.
- Não use mais `legenda_post` nem `hashtags` soltos na versão (formato antigo).

Variação entre as versões (obrigatório):
- **Gancho diferente** em cada versão (abordagem diferente, não só sinônimos).
- **Ordem das cenas diferente**: a v1 segue as imagens 1→6; as outras reordenam as imagens do meio
  (ex.: v2 `1,4,5,2,3,6`; v3 `1,3,2,4,5,6`). Mantenha a imagem 1 abrindo e a 6 fechando em todas
  (a imagem 1 é o gancho e é sempre animada).
- **Voz diferente**: v1 `pt-BR-FranciscaNeural`, v2 `pt-BR-AntonioNeural`, v3 `pt-BR-ThalitaMultilingualNeural`.
- A música já é sorteada diferente por versão pela esteira (não colocar `"musica"` no roteiro).
- Hashtags podem variar um pouco entre as versões; os 2 emojis podem ser os mesmos.

### 3. Validar e corrigir
```powershell
node src/validar.js --dia <dia>
```
- Corrija todos os **ERRO** e os avisos de duração (fora de 12–15 s), de `texto_tela` com mais de 4 palavras,
  de CTA na última cena, de papel/`legenda_cena` do storyboard e do `post` (emojis, hashtags).
- Repita até ficar ✔ (ou só avisos aceitáveis).

### 4. Responder ao usuário
Liste os produtos com roteiro criado (nº de versões e duração estimada de cada uma). Próximo passo:
a esteira gera as imagens e os clipes no ComfyUI e monta os vídeos sozinha (botão "Produzir" no painel ou
`node src/produzir.js --dia <dia>`).
