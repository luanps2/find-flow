# CLAUDE.md — Top Achados (esteira de vídeos de afiliado)

Esteira em Node.js que monta vídeos verticais de produtos para Shopee Vídeo / TikTok.
Fluxo do dia: `produtos.txt → novo.js → "gerar roteiros do dia" → imagens/clipes → organizar.js → montar.js --dia`.

## Regras do projeto (sempre)
- Responder e explicar **em português do Brasil**.
- Para etapas novas, **mostrar o plano e esperar aprovação** antes de escrever código.
- **Atualizar o README.md** (passo a passo, problemas comuns, histórico) a cada mudança de uso.
- A aplicação terá **interface gráfica**: módulos novos devem exportar funções reutilizáveis (não só CLI).
- **O preço NUNCA aparece no vídeo**: nem no `texto_tela`, nem na `narracao`/legenda, nem na `legenda_post`,
  nem no selo (`selo_preco.ativo` fica `false`). Também nada de "% de desconto". O `preco` do `produto.json` é só registro.
- Ambiente: Windows, Node 24, Python via `python -m edge_tts`, ffmpeg no PATH.

---

## Quando o usuário pedir "gerar roteiros do dia"

### 1. Encontrar os produtos
- Dia = hoje (`AAAA-MM-DD`), ou a data que o usuário disser.
- Para cada pasta em `saida/<dia>/NNN_*/` que tem `produto.json` e **não tem** `roteiro.json`.
- Leia o `produto.json` (`nome`, `observacoes`) e veja o que já existe em `fotos/`, `clipes/`, `modelo/`
  (normalmente ainda está vazio — o roteiro vem antes do material).
- Se houver fotos, olhe-as para entender o produto. Sem fotos, use nome + observações; não invente
  características específicas (medidas, materiais, números) que não estejam nas observações.

### 2. Escrever `roteiro.json` com 2 ou 3 versões
Formato exato (é o que o `montar.js` lê):
```json
{
  "versoes": [
    {
      "id": "v1",
      "voz": "pt-BR-FranciscaNeural",
      "cenas": [
        { "tipo": "clipe",  "texto_tela": "Até 4 palavras", "narracao": "Gancho forte aqui." },
        { "tipo": "foto",   "texto_tela": "Benefício 1",    "narracao": "..." },
        { "tipo": "modelo", "texto_tela": "Benefício 2",    "narracao": "..." },
        { "tipo": "foto",   "texto_tela": "Link na descrição", "narracao": "CTA sem preço." }
      ],
      "legenda_post": "Texto do post (1–2 frases, pode ter emoji).",
      "hashtags": ["#achadinhos", "#shopee", "#..."]
    }
  ]
}
```
Regras de cada versão:
- **Duração total 15–25 s.** A fala corre a ~2,6 palavras/s → cerca de **38 a 60 palavras** somando as narrações,
  em **4 a 6 cenas** (cada cena com 1 frase curta, ~6 a 14 palavras).
- **Gancho forte nos 3 primeiros segundos** (cena 1, até ~8 palavras): curiosidade, dor ou surpresa
  ("Para tudo!", "Ninguém te conta isso…", "Eu não sabia que precisava disso").
  - A cena 1 é **sempre `"tipo": "clipe"`**: se o clipe não existir, a esteira usa automaticamente
    a imagem da modelo ou a melhor foto, com zoom rápido e texto forte.
- **2 ou 3 benefícios** (um por cena), concretos e tirados das observações/fotos.
- **Prova social** se as observações tiverem (nº de vendas, nota, avaliações). Não inventar números.
- Incluir **uma cena `"modelo"`** (alguém usando o produto). Se a imagem não vier, a esteira usa uma foto.
- **CTA final sem preço**: "O link está na descrição", "Corre no link antes que acabe", "Confere no link".
  Palavras como "barato", "preço bom", "promoção" são permitidas; **valores não** (R$, "reais", "49,90", "%").
- `texto_tela`: **no máximo 4 palavras**, sem ponto final, sem preço.
- `narracao`: português do Brasil natural, falado, frases curtas. Números por extenso quando a pronúncia importar.
- Não usar o campo `"arquivo"` (a esteira escolhe os arquivos da pasta).
- `legenda_post`: 1–2 frases + emoji opcional. `hashtags`: 4 a 6, sempre `#achadinhos` e `#shopee`.

Variação entre as versões (obrigatório):
- **Gancho diferente** em cada versão (abordagem diferente, não só sinônimos).
- **Ordem das cenas diferente** (ex.: v1 benefício→modelo→prova; v2 modelo→prova→benefício).
- **Voz diferente**: v1 `pt-BR-FranciscaNeural`, v2 `pt-BR-AntonioNeural`, v3 `pt-BR-ThalitaMultilingualNeural`.
- A música já é sorteada diferente por versão pela esteira (não colocar `"musica"` no roteiro).
- `legenda_post` diferente em cada versão.

### 3. Escrever `prompts.md` na pasta do produto
```markdown
# Prompts — <nome do produto>

## Imagem da modelo (ChatGPT / Gemini)
Anexe a foto do produto (fotos/...) como referência e use:
> <prompt em português: foto realista vertical 9:16, pessoa brasileira usando/segurando o produto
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
- Corrija todos os **ERRO** e os avisos de duração (fora de 15–25 s) e de `texto_tela` com mais de 4 palavras.
- Repita até ficar ✔ (ou só avisos aceitáveis).

### 5. Responder ao usuário
Liste os produtos com roteiro criado (nº de versões e duração estimada de cada uma) e lembre o próximo passo:
gerar a imagem da modelo e o clipe com os `prompts.md`, salvar com o prefixo do produto e rodar `node src/organizar.js`.
