---
name: findflow-ui
description: Padrões de UI/UX do painel do FindFlow. Use sempre que criar ou alterar qualquer tela, componente, estilo ou texto em painel/publico.
---

# FindFlow UI

## Princípios
1. Uma ação principal por tela: o botão INICIAR é o protagonista; todo o resto é secundário.
2. Mostrar o estado, não esconder: cada produto mostra em que etapa está, o que falta e o que fazer.
3. Zero arquivos para o usuário: nada de pedir para abrir pastas ou JSON; tudo se faz na tela.
4. Divulgação progressiva: opções avançadas ficam no painel de configurações ou no menu "Avançado".
5. Texto curto, em português do Brasil, com verbos de ação ("Iniciar", "Copiar legenda", "Marcar como postado"). Nada de jargão técnico (nunca "SSE", "JSON", "worker").

## Stack (sem build)
- HTML + CSS + JavaScript puro em módulos ES (manter sem etapa de build).
- Ícones: Lucide (SVGs salvos localmente em painel/publico/icones/, nada de CDN).
- Fonte: Inter (arquivos woff2 locais em painel/publico/fontes/), fallback system-ui.
- Componentes como funções JS reutilizáveis em painel/publico/componentes/ (um arquivo por componente).

## Design tokens (painel/publico/tokens.css — única fonte de cores, espaços e raios)
- Tema escuro padrão + tema claro (prefers-color-scheme + alternador manual salvo em localStorage com try/catch).
- Cores escuro: fundo #0B0D12, superfície #12151C, superfície elevada #181C25, borda #262B36, texto #E8EAF0, texto secundário #9AA3B2, primária (laranja Shopee suave) #FF6A3D, sucesso #22C55E, alerta #F59E0B, erro #EF4444, info #3B82F6. Definir equivalentes para o tema claro.
- Espaçamento em grade de 4 px (--esp-1: 4px ... --esp-8: 32px, --esp-12: 48px).
- Raios: 8px (campos), 12px (cards), 999px (pílulas).
- Sombras discretas em 2 níveis; no tema escuro usar borda + leve brilho em vez de sombra forte.
- Tipografia: 12/14/16/20/24/32 px; títulos 600, corpo 400; números com font-variant-numeric: tabular-nums.

## Layout
- Cabeçalho fixo: logo "FindFlow", status das integrações (Shopee, Gemini, Claude) como pontos coloridos com tooltip, custo do dia, alternador de tema, engrenagem.
- Barra de comando (hero): palavra-chave + quantidade (stepper − / +) + modo de vídeo (controle segmentado) + botão INICIAR grande. Abaixo, uma linha com o custo estimado antes de iniciar.
- Lote em andamento: grade de cards de produto (auto-fill, mínimo 320 px).
- Seção "Prontos para postar": grade de cards de vídeo 9:16.
- Configurações: drawer lateral à direita, com seções agrupadas e botão Salvar fixo no rodapé.
- Responsivo: ótimo em 1280–1920 px, funcional em tablet (≥768 px).

## Componentes obrigatórios
- Botão (primário, secundário, fantasma, perigo; estados: hover, foco, carregando com spinner, desabilitado).
- Campo de texto, stepper numérico, controle segmentado, switch, select.
- Card de produto com: miniatura, nome (2 linhas no máximo), pontuação em pílula, stepper horizontal das etapas (Buscar → Imagens → Storyboard → Vídeo → Narração → Montagem → Pronto) com a etapa atual animada, barra de progresso, prancha do storyboard em miniaturas 9:16 clicáveis (abre lightbox), lista "o que falta" e ações.
- Card de vídeo pronto: player 9:16 com poster, botões Copiar legenda / Copiar link / Baixar / Marcar como postado; postado fica com selo e opacidade reduzida.
- Fila Flow: por cena, imagem + botão "Copiar prompt" + área de soltar o clipe com contorno tracejado que destaca ao arrastar.
- Toasts (canto inferior direito, somem em 4 s, ação "Desfazer" quando fizer sentido).
- Diálogo de confirmação antes de qualquer ação que gaste dinheiro, mostrando o valor estimado.
- Skeletons durante carregamento; estados vazios com ícone, frase curta e a próxima ação ("Nenhum lote ainda — digite uma palavra-chave ou só clique em Iniciar").
- Log técnico só dentro de um "Detalhes" recolhível em cada card (nunca em destaque).

## Interação e movimento
- Transições de 150–250 ms com ease-out; nada de animação longa ou decorativa.
- Progresso em tempo real sem recarregar a página; atualizar só o card afetado.
- Respeitar prefers-reduced-motion (desligar animações não essenciais).
- Copiar para a área de transferência mostra feedback imediato no botão ("Copiado ✓") e toast.
- Erros: mensagem humana + o que fazer + botão "Tentar de novo"; um produto com erro não bloqueia os outros.

## Acessibilidade (obrigatório)
- Contraste mínimo WCAG AA (4,5:1 para texto).
- Navegação completa por teclado; foco visível (anel com a cor primária); atalho Ctrl+Enter = Iniciar.
- aria-live="polite" para progresso e toasts; rótulos em todos os campos e botões só com ícone (aria-label + tooltip).
- Áreas clicáveis com pelo menos 40×40 px.

## Checklist de revisão (rodar ao final de cada mudança de UI)
1. Abrir o painel no teste e2e (Edge) e tirar capturas: estado vazio, lote em andamento, fila Flow, prontos para postar, drawer de configurações, tema claro e escuro, largura 1366 px e 820 px.
2. Olhar as capturas e corrigir: desalinhamentos, textos cortados, contraste, espaçamentos fora da grade, cores fora dos tokens.
3. Confirmar navegação por teclado e foco visível.
4. Confirmar que não há texto técnico visível fora de "Detalhes".
5. Só então dizer que a etapa está concluída, listando o que foi verificado.
