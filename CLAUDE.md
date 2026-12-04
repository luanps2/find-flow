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
- **LinkClip (ex-ShoVideo) é outro projeto (`C:\LinkClip`): o LinkClip não depende do FindFlow; o FindFlow consome `@linkclip/core`.**
  Nunca copie código do core para cá; o que é do meu uso (edge-tts, Claude local, ffmpeg, Wan, J:\, sem créditos) vai em `src/linkclip/provedores.js`.
- Chaves de API **só no `.env`** (nunca no código, no config.json ou no git).
- Antes de qualquer alteração em painel/publico, leia e siga .claude/skills/findflow-ui/SKILL.md
- **Toda geração de roteiro/storyboard segue .claude/skills/findflow-storyboard/SKILL.md; toda montagem segue .claude/skills/findflow-edicao/SKILL.md.**
- Ambiente: Windows, Node 24, ffmpeg no PATH, Python (Pillow) para os gráficos; voz pelo edge-tts (`python -m edge_tts`); faster-whisper em `C:\FindFlow\ia-venv`.

---

## Quando o usuário pedir "gerar roteiros do dia"
(O pedido pode vir com detalhes, ex.: "gerar roteiros do dia 2026-11-26 (2 versões por produto, formato storyboard)".)

### 1. Encontrar os produtos
- Dia = hoje (`AAAA-MM-DD`), ou a data que o usuário disser.
- A **pasta dos produtos** vem no pedido (ex.: `pasta dos produtos: C:\FindFlow\trabalho\2026-11-28`); sem ela,
  use a pasta `armazenamento.trabalho` do `config.json` + o dia (ou `saida/<dia>/` se estiver vazia).
  Essa pasta pode ficar fora do projeto (no SSD): leia e grave nela pelo caminho completo.
- Para cada subpasta `NNN_*` que tem `produto.json` e **não tem** `roteiro.json`.
- Leia o `produto.json` (`nome`, `observacoes`; produtos minerados também têm `vendas`, `nota`) e olhe
  as fotos em `fotos/` para entender o produto (cor, formato, uso).
- O pedido traz também a lista das **folhas de modelo** disponíveis (nome, perfil e nicho).

### 2. Escrever `roteiro.json`
Leia e siga **.claude/skills/findflow-storyboard/SKILL.md** (formato do vídeo, folha de modelo, duração 12/15 s,
cena-mestre, estado do produto, prompts em inglês com realismo e restrições, versões, narração honesta,
CTA para o carrinho, títulos ≠ falas, emoji do título e post). O formato exato do arquivo está na skill.
Resumo do que nunca muda:
- 6 imagens no storyboard (papéis gancho, problema, detalhe, beneficio, prova, cta) e 6 cenas por versão;
- número de versões = o que o pedido disser (sem indicação, **2**); problema sempre antes da solução;
- nada de preço, "R$", "%", "link na descrição"/"link na bio"; nada de depoimento em 1ª pessoa;
- não usar os campos antigos `tipo`, `arquivo`, `legenda_post`, `hashtags` soltos, `voz` ou `musica`.

### 3. Validar e corrigir
```powershell
node src/validar.js --dia <dia>
```
- Corrija todos os **ERRO** e os avisos (duração/palavras, título repetindo a fala, 1ª pessoa, CTA, ordem,
  formato/folha, estado do produto, emoji, post). Repita até ficar ✔ (ou só avisos aceitáveis).

### 4. Responder ao usuário
Liste os produtos com roteiro criado (formato + motivo, folha, duração e nº de versões). Próximo passo:
a esteira gera as imagens e os clipes no ComfyUI e monta os vídeos sozinha (botão "Produzir" no painel ou
`node src/produzir.js --dia <dia>`).
