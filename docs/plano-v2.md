# FindFlow v2 — "1 clique, tudo local" (plano aprovado em 2026-11-28)

Branch: `v2-1clique`. Implementar em fases, testando cada uma, **commit por fase**.
Seguir o CLAUDE.md e a skill `.claude/skills/findflow-ui/SKILL.md` em toda mudança de interface.

## Situação das fases
- [x] **0. Commit + mudança de pasta** — commit `9023f5f` na `main`; branch `v2-1clique`; projeto copiado para
  `C:\FindFlow\app` (a pasta antiga `J:\Downloads\automation\top-achados-esteira` fica até o usuário confirmar);
  dia `2026-11-25` arquivado em `J:\FindFlow\arquivo`; simulado `2026-11-26` apagado. Nenhuma tarefa agendada existia.
- [x] **1. Refatoração / remoções** — feito em 2026-11-28. Removidos: `src/gemini.js`, `src/custos.js`, `src/prompts.js`,
  `src/organizar.js`, `dados/custos.json`, `GEMINI_API_KEY` (do código e do `.env.exemplo`; o `.env` do usuário não foi mexido),
  `selo_preco`, `provedores`, `imagem_ia`, `video_ia`, `custo`, `organizar`, `cena_faltando`, rota `/organizador` e `/custos`,
  pasta `modelo/`, upload de modelo/clipe, prompts para copiar, formato antigo de roteiro (`tipo`/`arquivo`/`inicio`).
  Renomeados: `video_ia.js` → `clipes.js`, `roteiro_simulado.js` → `roteiro_teste.js`, `simulado` → `modo_teste` / `--teste`.
  Estimativa em minutos. Modo teste não grava em `dados/minerados.json`. Testes: produção 21/21, painel (--sem-claude) 24/24.
- [ ] **2. Mineração de oportunidades** (+ Explorar produtos manual + extensão do Chrome)
  - [x] **2.1 Calibração** (2026-11-28): `src/calibracao.js` (`amostraCalibracao`, `tabelaCalibracao`; CLI `node src/calibracao.js`)
    gerou `docs/calibracao-fase2.md` — 20 produtos de 345 lidos (6 palavras-chave × 2 páginas, relevância), espalhados
    por itemId (4,6 bi → 58,2 bi), com vendas, nota, tipo de loja (`shopType`), comissão, comissão extra do vendedor e link.
    Observações: a API devolve `System Error (10000)` de forma intermitente (5 de 12 páginas; a calibração pula e segue,
    com 1,5 s entre chamadas); a busca por relevância traz muito anúncio de 0 vendas e títulos-lixo ("Beleza Beleza");
    nenhuma loja oficial (Mall) caiu na amostra.
  - [x] **2.2 Nova estratégia: lojas oficiais** (2026-11-28, pedido do usuário: a amostra por palavra-chave não trouxe loja oficial).
    API conferida por introspecção + teste (não há descrições): `shopOfferV2(keyword, shopType: [Int!], sortType, sellerCommCoveRatio,
    page, limit, shopId, isKeySeller)` — `shopType: [1]` = só oficiais; `sortType: 2` = maior comissão (1 e 3 dão outras ordens);
    loja traz commissionRate, sellerCommCoveRatio, ratingStar, remainingBudget, período. `productOfferV2(shopId, isAMSOffer)` filtra
    pela loja (conferido). Não existe ordenação por itemId/data: a "posição na loja" é entre os produtos LIDOS (até 4×50 por loja).
    Código: `src/lojas.js` (lista em `dados/lojas_oficiais.json`, 1x/semana; produtos por loja, AMS primeiro, 1,5 s, pula
    "System Error"), `src/oportunidades.js` (posição/lançamento, filtros, histórico), `src/calibracao.js` (amostra),
    config `mineracao.lojas` e `mineracao.oportunidade`. Rodada: 300 lojas na lista (44% → 13%), 40 lidas (≥ 23%),
    5089 produtos, 3569 aprovados, 327 lançamentos, 5 páginas com falha, ~25 min. Amostra de 20 em `docs/calibracao-fase2.md`.
    Pontos para o usuário decidir: filtro de título derruba títulos SEO de loja oficial ("Quadro … Quadro … Quadro") e nomes
    curtos de marca ("Total Reset"); a rodada de 40 lojas leva ~25 min.
  - [x] **2.3 Amostra conferida** (2026-11-28): "melhor, mas ainda pouco pertinente". Plano refinado aprovado com mudanças:
    **verificador de vídeos e penalidade por concorrência saíram do plano**; detecção de NOVOS por catálogo completo.
  - [x] **2.4 feito (código)** — `src/catalogo.js`, `src/lojas.js` (shopType [1] fixo), `src/oportunidades.js`,
    config `mineracao.catalogo`, testes `testes/unit-mineracao.js`. **Medição (6 lojas, 2026-11-28):** 2 a 39 páginas,
    média ~18 páginas e ~88 s por loja (≈ 5 s/página com a pausa de 1,5 s), sem falhas → rodízio ajustado para
    **120 lojas / 180 min** (base das 300 ≈ 7 h = ~2,5 noites). As páginas por relevância se sobrepõem (33 páginas →
    1363 itens, não 1650): por isso o NOVO exige itemId maior que o da base (`novo_exige_id_maior`).
    **Feeds oficiais:** existem FULL e DELTA ("Shopee Brasil - 2022", 10 mil; "Shopee Oficial BR - 2022", 100 mil;
    delta de hoje com 174 mil linhas NEW/UPDATE/DELETE). Colunas: itemid, title, description, price/sale_price,
    item_rating, shop_name, shop_rating, product_link (com o shopId), global_category1-3 **com nome** (em inglês) e
    id, image_link e image_link_3 (sem image_link_2/4 em 10 mil linhas). **Não trazem** tipo de loja, vendas nem
    comissão. O **NEW do delta não é lançamento**: de 4830 NEW, só 1041 têm itemId ≥ 50 bi (o resto é antigo) —
    significa "entrou na seleção do feed". Não implementado: aguardando decisão do usuário.
  - Pedido original do 2.4: **Regras fixas + catálogo completo por loja** — loja oficial (`shopType [1]`) OBRIGATÓRIA (fixo, também na busca
    manual); ler TODAS as páginas de cada loja e guardar os itemIds conhecidos em `dados/catalogo/<shopId>.json` (a 1ª leitura
    completa é a base, distribuída em várias noites); nas leituras seguintes (rodízio, ~60 lojas/noite, ajustado para caber
    em ~3 h) todo itemId fora da base = **NOVO** com data da detecção ("NOVO há X dias"); vendas 0–10 (configurável);
    comissão total ≥ 12%; filtro de título só para títulos quebrados (não recusa SEO nem nome curto de marca);
    categorias preferidas/bloqueadas no config; histórico (nunca repetir). Medir tempo da leitura completa e páginas por loja.
    Feeds oficiais (`listItemFeeds`/`getItemFeedData`): investigar delta, tipo de loja, categorias e imagens e **informar o
    usuário antes de usar**.
  - [x] **2.5b Aprovado pelo usuário (2026-11-29)** e feito: `novo_exige_id_maior` true; `max_por_loja` 2; **feed**
    (`src/feeds.js`): nomes das categorias (preferidas/bloqueadas com nome no config e no painel) e DELTA como fonte
    extra de NOVOS (só NEW de lojas da lista com itemId acima da base; origem "NOVO · feed" / "NOVO · releitura");
    **agenda noturna** (`src/noite.js`, `src/agenda.js`): mineração 1h–4h → produção 4h–8h em sequência, horários
    no painel (registra a tarefa no Windows), PC acordado (`SetThreadExecutionState`), relatório da noite.
    A produção passou a usar os finalistas das lojas oficiais (`dados/finalistas.json`); histórico sem expirar.
  - [ ] **2.5 Pontuação "oportunidade" 0–100** (pesos aprovados, no config): comissão R$ 30 (log, R$ 30 = cheio) · extra do
    vendedor 20 (proporcional, 30% = cheio) · NOVO 15 · top 10% da loja 5 · vendas 10 (0 = cheio, 10 = zero) · potencial
    de vídeo 20 (Claude, 1 chamada para os 50 melhores: demonstrar / problema / impulso / apelo visual, 0–10 + motivo).
    Multiplicadores: preço fora de R$ 30–200 ×0,85; categoria preferida ×1,1; nota da loja < 4,5 ×0,9. Sem nota não perde.
    Motivo no card ("Loja oficial · NOVO há 2 dias · 0 vendas · R$ 89,90 · 33% = R$ 29,67 (+30% extra) · potencial 8/10").
    **Calibração: rodada real → 20 melhores com "NOVO há X dias", motivo e link → PARAR para o usuário conferir.**
  - [ ] **2.6 Explorar produtos — servidor**: busca com filtros (palavra-chave, loja oficial por nome, preço, comissão mínima,
    só com extra, vendas máx., só NOVOS, ocultar divulgados); ordenação (pontuação, mais novos, comissão R$, vendas);
    Adicionar (vai para a esteira, mesmo storyboard/vídeo) / Ignorar (`dados/ignorados.json`); "Adicionar por link"
    (inclusive `s.shopee`, resolve o itemId pela API e mostra o card para confirmar); "System Error" → aviso + tentar de novo.
  - [ ] **2.7 Explorar produtos — tela** (skill findflow-ui): grade de cards (imagem, nome, loja, preço, comissão % e R$ Shopee
    + extra, vendas, nota da loja, selo "NOVO há X dias", pontuação, Adicionar/Ignorar), filtros, lista de lojas com
    "Novidades da loja" (abre a loja na Shopee ordenada por mais recentes, no navegador normal), campo "Adicionar por link".
  - [ ] **2.8 Extensão do Chrome** (`extensao/`, modo desenvolvedor, instruções no README): na página de produto da Shopee,
    botão "Adicionar ao FindFlow" envia só a URL clicada para o painel local; não navega sozinha nem lê outras páginas.
- [x] **3. Storyboard premium** (2026-11-29; feito na branch `v2-fase3-4` e juntado na `v2-1clique`)
  - [x] **3.1** papéis fixos (gancho, problema, detalhe, beneficio, prova, cta), `legenda_cena` (PT; contexto do LTX e
    legenda da prancha, nunca na imagem), prancha numerada com legendas em até 3 linhas; CLAUDE.md, roteiro de teste e editor.
  - [x] **3.2** 2 variações por cena + Claude juiz (`src/juiz.js`, 1 chamada por produto, critério escrito,
    `storyboard/juiz.json`, motivo na aba Material); roteiro inválido → o Claude tenta de novo → "precisa de roteiro".
  - [x] **3.3** teste real na GPU (robô aspirador). 1ª rodada (2030-01-10, 12,2 min): o LTX **escreveu texto embaralhado**
    no clipe do gancho por causa da legenda_cena entre aspas no prompt → correção: legenda sem aspas ("About this shot…")
    + "text, captions, subtitles…" no prompt negativo do LTX (`comfy/mapa.json` → `video.negativo`). 2ª rodada
    (2030-01-11, **13,1 min**: roteiro ~1 min, 12 imagens ~4 min, juiz ~20 s, 6 clipes ~7 min, montagem ~1 min): sem texto
    nos clipes; juiz trocou 2 de 6 cenas com motivos concretos; post validado. Testes: unit 27, e2e produção 21/21, painel 24/24.
- [x] **4. Vídeo premium + legenda do post** (2026-11-29; idem)
  - [x] **4.1** abertura com texto forte + zoom punch (`cfg.gancho`), transição 0,1 s, 2 versões por produto, CTA "link na descrição".
  - [x] **4.2** `post_vN.txt` em 2 linhas (`[emoji] Nome do anúncio [emoji] #tags #publi` + link), `src/post.js` com validação;
    sai o `legenda_post` (decisão do usuário).
- [ ] **R. Realismo ultra e edição profissional** (plano aprovado em 2026-11-29, passos numerados 5.0–5.9 na
  conversa; branch `v2-fase5`, worktree `C:\FindFlow\app-fase5`; não mexe na mineração nem na tarefa agendada).
  Referências do usuário em `docs/referencias/` (story.md, editor-video-vendas.md, shopee.md).
  Decisões do usuário: música **desligada por padrão**, com 3 opções no painel (Sem música | Gerar trilha no ComfyUI
  com ACE-Step 1.5 (MIT) | Minhas músicas, biblioteca com nome e estilo); 2º produto de teste vem do catálogo salvo
  (loja oficial, moda ou beleza, busca só dele na API); folhas extras descritas por mim e conferidas pelo usuário;
  juiz de vídeo com até 2 rodadas; **voz realista** (5.8) com teste comparativo edge-tts × Qwen3-TTS × Kokoro antes
  de trocar o padrão.
  - [x] **5.0** skills `findflow-storyboard` (adaptação do /story para Qwen + LTX + voz local; texto técnico só na
    legenda_cena/prancha) e `findflow-edicao` (adaptação do /edit para a montagem automática); CLAUDE.md aponta para elas;
    CTA para o carrinho (memória atualizada).
  - [x] **5.3** roteiro (`src/roteiro.js`): formato/público/perfil/folha, 12 s ou 15 s exatos (28–34 / 36–42 palavras),
    cena-mestre, estado do produto, títulos ≠ falas (sobreposição ≥ 75% = erro), emoji do título, narração sem 1ª pessoa,
    CTA para o carrinho (link na descrição/bio = erro), problema antes da solução nas versões, fundo de estúdio só em "produto".
  - [x] **5.1** folhas em `C:\FindFlow\modelos` (9 PNG + `modelos.json`; as 3 extras descritas por mim — **conferir**),
    recorte sem o painel de texto (`modelos/_ref/`), folha como image_2, juiz confere a pessoa; formato e folha no card.
  - [x] **5.2** cena-mestre gerada primeiro (juiz só dela) e enviada como image_3; prompts com estado do produto, realismo e
    física; negativo do Qwen ampliado; imagens 1024x1792 (rápida 768x1344); juiz de vídeo (`src/juiz_video.js`).
  - [x] **5.4** edição (`src/edicao/`, `scripts/edicao/`): títulos PNG com emoji (Segoe UI Emoji), Fredoka/Baloo/Nunito/
    Montserrat (OFL, `assets/fonts`), legenda karaokê, botão de compra (desconto real via `src/desconto.js`), cortes secos +
    smoothleft/fadewhite só entre blocos, efeitos, look por nicho, −14 LUFS 2 passagens + limitador, CRF 18 slow bt709, capa.
  - [x] **5.5** revisão (`src/revisao.js`): técnica + folha de contato pelo Claude (1 chamada por produto) + correção de
    texto/emoji/posição e nova exportação (1 vez).
  - [x] **5.6** lembrete fixo e capa no card da aba Postar; capa também em `_PARA_POSTAR`.
  - [x] **5.7** música (`src/musica.js`): nenhuma (padrão) | gerar (ACE-Step 1.5 turbo, `comfy/ace_musica_api.json`) |
    minhas (biblioteca no painel); por produto na aba Material.
  - [ ] **5.8** voz: comparativo feito (`C:\FindFlow\comparativo-vozes`, 6 áudios) — **aguardando a escolha do usuário**;
    código pronto (`src/voz.js`, `scripts/voz/`): narração numa passada, faster-whisper (CPU), vozes fixas por folha
    (VoiceDesign → clonagem), Microsoft de reserva. Padrão continua `voz.motor = "edge"` até a escolha.
  - [x] **5.9** testes reais (dia 2030-03-01; 1ª rodada guardada em `C:\FindFlow\trabalho\2030-03-01-antes`):
    robô aspirador (**UGC-POV**, folha `mulher-casa`, 15 s) e Camisa Cropped Malwee (**pessoa**, folha `mulher-morena`,
    12 s, loja oficial, desconto real 46% → "DESCONTO EXCLUSIVO"). 1ª rodada 44,6 min / 2ª 43,1 min para os 2 (~22 min
    por produto: imagens ~10 min, clipes + 2 rodadas do juiz ~10 min, montagem ~1 min). Achados e correções:
    cena-mestre copiava o enquadramento (prompt "só ambiente" + critério de variedade no juiz: melhorou nas cenas 1–3,
    ainda repete → **proposta: placa de ambiente vazia**); juiz de vídeo reprovava ação diferente (0/6 animadas →
    calibrado: 3/6 no robô, 2/6 na camisa, só defeitos reais do LTX); título do CTA cobria a legenda/produto (→ topo);
    emoji 🗑️ virava quadrado (→ sem seletor U+FE0F). Pendentes: títulos do topo cobrem o rosto no formato "pessoa";
    `smoothleft` apontado como sobreposição; revisão do robô na 2ª rodada pulada (limite de 5 h do Claude);
    abertura automática do ComfyUI não sobe pelo terminal do Claude (pré-existente).
- [ ] **R2. Etapa completa (aprovada em 2026-11-30): A decisões da Fase 5 → B mineração → C realismo**
  Decisões: Wan 2.2 14B + ID-LoRA baixados (Wan sai se perder no A/B; C: sempre ≥ 30 GB livres); LTX-2.5 fora;
  fadewhite antes do CTA mantido; B8 reaproveita o catálogo salvo (sem releitura); FLF2V montado por API no
  checkpoint atual. A v2-1clique (tarefa agendada) só recebe junções com todos os testes passando.
  - [x] **A1** voz só edge-tts (`voz_edge` nas folhas: Francisca casa/loira, Thalita ruiva/beleza/morena/fitness,
    Antonio homens; sem pessoa Francisca); Qwen3-TTS/Kokoro removidos (README: reprovados; Base guardado p/ clonagem futura).
  - [x] **A2** placa de ambiente (`storyboard/ambiente.png`, `ambiente_en`, juiz "vazia?" + 1 refação) no lugar da cena-mestre.
  - [x] **A3** título fora do rosto (OpenCV YuNet, `scripts/edicao/rostos.py`; faixas topo/meio/meio-alto/topo reduzido;
    revisão acusa título sobre rosto).
  - [x] **A4** abertura com corte seco + whoosh.
  - [x] **A5** testes (unit 37, e2e produção 21/21, painel 24/24) + 1 produto real (camisa, dia 2030-03-02: placa vazia na
    1ª tentativa, 6 cenas realmente diferentes, mesma modelo). Ajustes do teste: título de lado do rosto quando a pessoa
    veste o produto; a revisão não muda mais a posição do título; palavras 26–32/34–40 e aceleração até 1,2× (Thalita é
    mais lenta). **Juntado na v2-1clique** (merge 35aacf8).
  - [x] **B1–B5** novidade obrigatória (NOVO ou top 20%), potencial mínimo 6, bloqueios no título (licenciados, infantis,
    saúde/estética — listas em `mineracao.bloqueios`), categoria sem o nível vazio "0", System Error lido de novo no fim da rodada.
  - [x] **B6** voz_edge nas folhas (na A1). **B7** rodízio de modelos (uso dos últimos 7 dias no pedido + aviso no validar).
  - [ ] **B8** a última leitura NÃO tinha guardado os dados dos produtos (só os itemIds) → agora a mineração grava
    `dados/leitura.json` e `node src/calibracao.js --dos-dados` refaz o ranking sem a API. Não há tarefa agendada no
    Windows (agenda desligada): falta decidir quando fazer a leitura que alimenta o ranking novo.
- [ ] **L. Link → Vídeo** (plano aprovado em 2026-12-01): ver `docs/PLANO_LINK_VIDEO.md` (fases L0–L10, branch `v2-link`).
  Na tela única (fase 5), o modo entra como controle segmentado **Minerar | Por link**.
  - [x] **Parte C** (branch `v2-realismo`) — **juntada na v2-1clique em 2026-12-03** (versão 1.0)
    - [x] conversor de templates (`scripts/comfy/converter.mjs`: UI com subgrafos → API, dynamic combos, defaults);
      workflows `comfy/ltx_flf2v_api.json` (dev-fp8 + LoRA distilled 0,5, 704x1216), `ltx_ia2v_api.json`,
      `wan22_i2v_api.json`, `wan22_flf2v_api.json`; `workflowVideoFLF` + `mapa.video_flf`.
    - [x] **C3** regras de cena no prompt do clipe (câmera na mão, contínuo, um sujeito, rodas girando) + negativo de realismo; skill.
    - [x] **C5** nota de realismo 1–10 (mínima 7), freezedetect, 3 rodadas, depois foto real limpa com zoom suave.
    - [x] **C6** `fotos_limpas` + `foto_real` (detalhe/benefício/prova, máx. 2 por versão).
    - [x] **C4 A/B** (2026-11-30, `C:FindFlowabobo|camisa`): robô a/b/c nota 7, d (FLF2V) 4 — o quadro final do Qwen
      mudou o sofá; camisa a/b 6 (calça e botões mudam no giro), c (Wan) 7 e a única meia-volta fiel, d 7 (giro de 360°
      e espelho vazio que o juiz não viu). Tempos: LTX ~76–95 s, Wan+Lightning ~62 s, FLF2V 81–104 s (3 s de clipe).
      **Decisão do usuário (2026-12-01):** Wan 2.2 + Lightning padrão para pessoa E produto (só ele mexeu escovinha,
      bebida e tecido); b descartada; d só manual; LTX fica (IA2V). Juiz: 8 quadros + mapa de movimento + critérios de
      partes pequenas/móveis/espelho (re-julgado: pegou os pés do sofá e o espelho vazio). Negativo de móveis; juiz de
      imagem reprova móvel flutuando (o negativo sozinho não tirou os pés: a causa é a imagem). Upscale Real-ESRGAN
      testado (x2plus 21 s, general-x4v3 14 s por clipe): pele "plástica" → não adotado; modelos apagados.
    - [x] **C1** quadro inicial→final como opção manual (Qwen edita a cena; Wan FLF2V + Lightning; aba Material). Teste: 108 s.
    - [x] **C2** fala na câmera (LTX IA2V, trecho exato do plano da montagem; cache por cena). Teste: corpo inteiro (rosto
      12%) a boca quase não mexeu; plano médio (22%) fala de verdade → `rosto_minimo` 0,18; skill pede plano médio.
    - [x] **C7** Premium (Flow), desligado por padrão: prompt validado (sem preço/emoji genérico/urgência, CTA carrinho),
      card na aba Material, edição do vídeo do Flow (voz = áudio do Flow) → final_premium.mp4 em Prontos para postar.
    - [x] **C8** (2026-12-01) robô (2030-03-06, ugc_pov, folha homem-casual, 15 s) e camisa (2030-03-08, pessoa, folha
      mulher-morena, 12 s), 54 min os dois + 16 min a camisa refeita. Juiz: robô cenas 1/4/6 aprovadas na 1ª, 2 na 3ª,
      3 e 5 reprovadas (notas 3–5: torre do laser derrete, rampa preta surge) → imagem; camisa 1/3/4/5 nota 8, 2 (camisetas
      derretem) e 6 (modelo diferente já na IMAGEM) reprovadas. Fala na câmera funcionando no gancho e na prova da camisa.
      Achados e correções: `rostos.py` lia PNG como sequência (medida errada); rosto mínimo 0,14; enquadramento do
      peito para cima no gancho/prova; foto real do anúncio trazia OUTRA modelo → nunca no formato pessoa nem em
      gancho/problema. Pendentes: placa de ambiente do robô recusada 2× (o Qwen põe o robô no cômodo "vazio"); juiz de
      vídeo não refaz a IMAGEM quando a pessoa já está errada nela; mãos "pairando" no POV do robô.
      (juntado depois, em 2026-12-03).
    - [x] **Correções pedidas (2026-12-01, 10 itens)** e refação no dia 2030-03-09 (robô + camisa, 94,8 min os dois):
      placa sem o produto (nome do produto só no negativo — "NO robot vacuum" desenhava um robô) → mesma sala nas 6 cenas;
      figurino_en; juiz de imagem refaz pessoa/figurino/espelho/mãos; juiz de vídeo refaz a IMAGEM quando o defeito está
      nela; com pessoa, cena reprovada 3× sai (camisa: cena 6 com outra modelo; robô: cena 5 fundindo na base); fala de
      3–4 s (camisa falou 5 s no fecho; o gancho saiu em corpo inteiro e não falou); Wan 576x1024 (+~35 s/clipe, mais
      nítido) e mesmo acabamento (nitidez + grão) em todos os clipes; tela cheia sempre; cena longa sem congelar.
      Regra do gancho (close forte até 2x, senão sem fala) e modo noite (opção a) incluídos antes da junção.
- [ ] **5. Interface nova (tela única)**
- [ ] **6. Testes finais e entrega**

## Decisões do usuário
1. **Recência:** usar o `itemId` como indicador de anúncio novo (IDs maiores ≈ mais recentes), junto com poucas vendas e nota.
   **Calibrar:** pegar ~20 produtos, mostrar itemId, vendas e nota; o usuário confere alguns na Shopee. Incluir "novo" no motivo do card.
2. **Imagens extras:** usar os **feeds oficiais** (`listItemFeeds` / `getItemFeedData`) — `image_link`, `image_link_2`, `image_link_3`…
   Índice local atualizado **1x por dia**. Produtos fora do feed → verificador (item 3).
3. ~~Verificador de finalistas~~ — **retirado do plano pelo usuário em 2026-11-28** (junto com a penalidade por concorrência).
   Texto original: (opcional, **desligado por padrão**, liga/desliga no painel): Playwright com perfil de Chrome
   **separado e sem login**, só finalistas do dia (máx. 30 páginas/dia, configurável), pausas aleatórias de 5–15 s.
   Por produto: baixar todas as imagens do anúncio, registrar sinais de novidade (sem avaliações, poucas vendas) e se a
   página mostra vídeos do produto. **Captcha, login obrigatório ou bloqueio → parar imediatamente**, marcar
   "verificação manual" no card e seguir o lote sem esses dados. **Nunca** tentar burlar captcha/anti-robô.
   Bônus na pontuação para produto sem vídeos encontrados. (Avisado ao usuário: pode contrariar os termos da Shopee.)
4. **Variação mais fiel:** Claude como juiz (compara as variações de cada cena com a foto real; critério escrito:
   mesmo formato/cores, logo legível, produto sem deformação, sem objetos/textos estranhos).
5. **Modo teste:** produtos de exemplo, imagens/clipes **simulados e rápidos (sem GPU)**, sem mexer no histórico.
6. **Remover** o formato antigo de roteiro (cenas clipe/foto/modelo) e a pasta `modelo/`.
7. Fase 0 concluída e parada para o usuário reabrir em `C:\FindFlow\app`.

## Pedido original (resumo)
**1. Remover** (código, config, painel, docs): Google Flow (flow_manual, fila Flow, organizador de Downloads, prompts para
copiar — `src/prompts.js`, `src/organizar.js`, `prompts.md`), Veo/Gemini/Omni (`src/gemini.js`, `imagem_ia`, `video_ia`,
batch, `GEMINI_API_KEY`), ElevenLabs, tudo de custo em dinheiro (`src/custos.js`, `dados/custos.json`, US$, gasto hoje,
limite diário, diálogo de gasto), selo de preço. "Simulado" → **Modo teste**. Fallback único: ComfyUI falhou → fotos do
produto com Ken Burns. Apagar arquivos/rotas/componentes/chaves órfãos; listar o que foi removido; testes passando.

**2. Mineração** focada em oportunidades e POUCA concorrência: filtros configuráveis (loja oficial/Mall, recência,
comissão mínima, faixa de preço, categorias, palavra-chave opcional). Pontuação "oportunidade" = comissão R$ × fator de
novidade × nota × bônus loja oficial (+ bônus comissão extra do vendedor, + bônus sem vídeos do verificador).
Motivo no card ("Loja oficial · 12 vendas · comissão 14% · novo"). Sem palavra-chave: melhores oportunidades gerais.
Histórico do que já foi divulgado em `dados/historico.json` → **nunca repetir**. Baixar todas as imagens (principal =
referência do Qwen). Sem credenciais: aviso claro + cadastro manual por link (resolver `itemId` pela própria API;
link curto `s.shopee` via redirecionamento).

**3. Storyboard premium:** 6 cenas com papéis fixos (1 gancho, 2 problema/uso, 3 detalhe/diferencial, 4 benefício,
5 resultado/prova, 6 CTA sem preço). Cada cena: `prompt_imagem` (EN, "Place the [produto] from image 1 into…", logo
entre aspas), `prompt_movimento` (EN, diferente por cena), `legenda_cena` (PT, descreve produto/marca na cena — entra no
prompt do LTX e na prancha; NÃO desenhada na imagem), `texto_tela`, `narracao` (12–15 s, sem preço). Prancha com as 6
imagens numeradas e a `legenda_cena`. 2 variações por cena (configurável) + escolha automática (Claude juiz).

**4. Vídeo premium:** 6 clipes LTX de 2–3 s (704x1216, sem áudio), Ken Burns só no fallback. Ritmo viral: gancho forte
nos 2 primeiros segundos, cortes rápidos, texto curto, karaokê, música com ducking, CTA "link na descrição".
**2 versões** por produto (configurável).

**5. post.txt** (uma linha): `[emoji] Nome igual ao anúncio [emoji] #hashtag1 #hashtag2 #hashtag3 #hashtag4 #publi`
— nome = título do anúncio (só limpar símbolos/maiúsculas em excesso); 3–6 hashtags PT sem acento + `#publi` no fim;
link de afiliado em **linha separada** e com botão próprio no painel.

**6. Interface — tela única** (skill à risca): cabeçalho (logo, pílulas PC/VRAM, Claude, Shopee, espaço C:/J:, seletor
de data discreto, tema, engrenagem); barra principal (palavra-chave opcional "Deixe vazio para buscar as melhores
oportunidades", quantidade com stepper padrão 10, "▶ Produzir" Ctrl+Enter, previsão "~95 min para 10 produtos",
"Agendar para a noite"); lote em andamento (cards: miniatura, nome, motivo, etapas Buscar → Imagens → Storyboard →
Clipes → Montagem → Pronto, progresso, clique abre a prancha); prontos para postar (player 9:16, Copiar legenda, Copiar
link, Baixar, Marcar como postado, "X de Y postados hoje"); configurações em gaveta lateral (critérios de mineração,
quantidade, versões, variações, qualidade, voz, música, horário noturno, desligar/hibernar, pastas, verificador);
"Detalhes" em cada card (logs, reprocessar etapa, editar roteiro); estados vazios, skeleton, erros humanos com "Tentar de
novo", toasts; tema escuro + claro. Checklist da skill com capturas (vazio, produzindo, prontos, gaveta, tema claro,
1366 px e 820 px). Abas antigas removidas.

**7. Entrega:** Modo teste ponta a ponta + 1 produto real; README, CLAUDE.md e e2e atualizados; mostrar lista de
removidos, capturas, 1 vídeo final, 1 prancha e 1 post.txt.

## O que a Shopee Affiliate API devolve (testado em 2026-11-28, introspecção GraphQL funciona)
- `productOfferV2(listType, matchId, keyword, sortType, page, limit, itemId, shopId, productCatId, isAMSOffer, isKeySeller)`
  — campos: itemId, productName, commissionRate, commission (R$), price, priceMin, priceMax, sales, ratingStar,
  imageUrl (**só 1 imagem**), shopName, shopId, **shopType** (lista: `[1]` = Mall/oficial, `[2]` = Indicada, `[]` = comum),
  productCatIds, periodStartTime/periodEndTime (início da **campanha**, quase sempre 26/08/2026 — não é data do anúncio),
  priceDiscountRate, sellerCommissionRate (comissão extra paga pela loja), shopeeCommissionRate, app/web Exist/New rates,
  productLink, offerLink.
- **Não existe:** nº de avaliações, data de publicação, nº de afiliados/vídeos.
- sortType: 1 relevância, 2 mais vendidos, 5 maior comissão. listType 2 devolve lista de alta comissão; listType 1 veio vazio.
- Outras: `shopOfferV2` (aceita filtro shopType: SHOPEE_MALL_CB/NON_CB, PREFERRED_*, C2C_*), `generateShortLink`,
  `generateBatchShortLink`, `conversionReport`, `listItemFeeds(feedMode: FULL|DELTA) { feeds { datafeedId datafeedName date totalCount } }`
  (2 feeds: 10 mil e 100 mil itens), `getItemFeedData(datafeedId, offset, limit) { rows { columns updateType } pageInfo { offset limit totalCount hasMore } }`
  — `columns` é um JSON com itemid, title, description, image_link, image_link_2/3…, item_rating, price, sale_price,
  global_category1/2, product_link.

## Lembretes técnicos
- Claude gravando fora do projeto (pasta de trabalho no SSD): `--add-dir <pasta>` + regra `Edit(//c/FindFlow/trabalho/**)`.
- Escrever arquivos com as ferramentas Write/Edit; escapes de `\` e `$$(` em heredoc/python já quebraram arquivos.
- Testes: `npm run teste:painel` / `npm run teste:producao` (painel aberto), em dias de teste 2030-xx; foto real de teste
  em `entrada/teste/robo-aspirador.png`; apagar os dias de teste no C: e no J: ao final.
- ComfyUI: `C:\IA\ComfyUI_windows_portable`, workflows em `comfy/`, mapa em `comfy/mapa.json`.
- Tempos medidos: imagem ~20 s, clipe 3 s ~65 s, montagem ~17 s por versão.
- Nunca exibir/registrar a SHOPEE_APP_SECRET.
