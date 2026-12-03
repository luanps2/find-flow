// Carrega config.json e completa com valores padrão.
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PADRAO = {
  python: 'python',
  voz_padrao: 'pt-BR-FranciscaNeural',
  velocidade_fala: '+0%',
  folga_cena_seg: 0.25,
  duracao_alvo: { min: 12, max: 15 }, // segundos por vídeo (validação dos roteiros)
  narracao: { cortar_silencio_final: true, cauda_seg: 0.12 },
  duracao_minima_cena_seg: 1.5,
  duracao_cena_sem_narracao_seg: 2.5,
  video: { largura: 1080, altura: 1920, fps: 30, preset: 'veryfast', crf: 20, maxrate: '6M', bufsize: '12M', audio_bitrate: '192k' },
  // (montagem antiga; a edição nova usa "edicao.transicoes": cortes secos e transição só entre blocos)
  transicao: { tipo: 'corte', duracao_seg: 0, efeito_xfade: 'smoothleft', zoom_punch_intensidade: 0.12 },
  // edição no padrão da skill findflow-edicao (títulos com emoji, legendas Fredoka, botão de compra, efeitos, master)
  edicao: {
    transicoes: { ativo: true, entrada: null, cta: null, duracao_seg: 0.2 }, // corte seco + som (whoosh na abertura, caixa no CTA); nunca dissolve
    efeitos: true, // whoosh no gancho, pop no benefício, caixa no CTA
    exportacao: { preset: 'slow', crf: 18, maxrate: '14M', bufsize: '28M', audio_bitrate: '256k' },
    revisao: { ativo: true, claude: true, refazer: 1 }, // folha de contato revisada pelo Claude (1 chamada por produto)
  },
  // voz da narração: edge-tts (a única aprovada). Com pessoa no vídeo vale a voz da folha (modelos.json → voz_edge).
  voz: {
    padrao: 'pt-BR-FranciscaNeural', // sem pessoa no vídeo
    masculina: 'pt-BR-AntonioNeural', // folha de homem sem voz_edge
    python: 'C:/FindFlow/ia-venv/Scripts/python.exe', // ambiente com o faster-whisper (tempos das palavras)
    modelos: 'C:/FindFlow/ia-modelos',
    whisper: true, // tempos das palavras pelo faster-whisper (sem ele: divisão proporcional)
  },

  // abertura do vídeo (cena 1, com clipe ou foto): texto forte + zoom punch nos 2 primeiros segundos
  gancho: { texto_forte: true, zoom_punch: true, punch_intensidade: 0.15, punch_duracao_seg: 0.7 },
  zona_segura_inferior_pct: 15,
  workers: 2,
  vozes_variacao: ['pt-BR-FranciscaNeural', 'pt-BR-AntonioNeural', 'pt-BR-ThalitaMultilingualNeural'],
  gancho_sem_clipe: { zoom_final: 1.3, duracao_zoom_seg: 0.8, escala_texto: 1.2, cor_texto: '#FFE600' },
  painel: { porta: 3333 },
  claude: { caminho: '' }, // vazio = procura no PATH e na extensão do VS Code
  ken_burns: { zoom_maximo: 1.15 },
  fundo_desfocado: { intensidade: 18, brilho: -0.12 },
  pasta_fontes: 'assets/fontes',
  texto_tela: {
    fonte: 'Arial', tamanho: 96, negrito: true, maiusculas: true, cor: '#FFFFFF',
    cor_contorno: '#000000', espessura_contorno: 7, sombra: 3, margem_topo: 230, margem_lateral: 70,
  },
  legenda: {
    fonte: 'Arial', tamanho: 84, negrito: true, maiusculas: true, cor: '#FFFFFF',
    cor_destaque: '#FFE600', escala_destaque: 108, cor_contorno: '#000000', espessura_contorno: 3,
    sombra: 3, margem_inferior: 420, margem_lateral: 80, palavras_por_bloco: 3, max_caracteres_bloco: 18,
    caixa: true, cor_caixa: '#000000', opacidade_caixa: 0.5, espaco_caixa: 16,
  },
  // música de fundo: "nenhuma" (padrão) | "gerar" (ACE-Step no ComfyUI) | "minhas" (biblioteca em assets/musicas)
  musica: {
    modo: 'nenhuma', ativa: false, pasta: 'assets/musicas', volume: 0.15, fade_saida_seg: 0.8,
    ducking: { limiar: 0.02, razao: 10, ataque_ms: 20, liberacao_ms: 450 },
  },
  bloqueio_valores: {
    ativo: true,
    acao: 'erro', // "erro" bloqueia o produto; "aviso" só registra no log
    padroes: [
      'R\\$\\s*\\d[\\d.,]*',
      '\\d+[.,]\\d{2}(?!\\d)',
      '\\b\\d+\\s*(reais|real|centavos)\\b',
      '\\b(reais|centavos)\\b',
      '\\d+\\s*%\\s*(de\\s+)?(off|desconto)',
      '\\b(de|por)\\s+\\d+\\s+(por|pagando)\\b',
    ],
  },
  volume_narracao: 1.0,
  loudness_lufs: -14,
  manter_trabalho: true,

  // ---------------- produção automática ----------------
  // Modo teste: produtos de exemplo, roteiro pronto e imagens/clipes de mentira (sem GPU, rápido);
  // não grava no histórico da mineração. Serve para conferir a esteira inteira em poucos minutos.
  modo_teste: false,
  // MODO NOITE (decisão de 2026-12-02, opção a): ~22 min por produto → 10–11 produtos em 4 h. Vale para
  // "node src/produzir.js --noite" e para a produção da agenda noturna. Wan 576x1024 continua o mesmo de dia.
  modo_noite: { ativo: true, variacoes_por_cena: 1, cenas_animadas: 'principais', juiz_rodadas: 2, fala_papeis: ['gancho', 'prova'] },
  // Parte C7 — modo Premium (Google Flow): para os melhores produtos do dia, o Claude escreve o prompt do Flow
  // (Veo 3.1 Lite, 8 s); você gera o vídeo no Flow e solta o mp4 no painel; a esteira edita no padrão do FindFlow.
  premium: { ativo: false, quantidade: 2 },

  // ---------------- modo "Por link" (docs/PLANO_LINK_VIDEO.md) ----------------
  // Cola o link da Shopee → vídeo 9:16 de 10–15 s com vídeos reais do produto. Trabalho em <dia>/_link/NNN_produto/.
  link_video: {
    modo: 'automatico', // automatico (o sistema escolhe os clipes) | manual (grade para escolher)
    duracao: 'auto', // auto (pela complexidade: 10 · 12 · 15 s) | 10 | 12 | 15
    resolucao: '1080p', // 1080p (1080x1920) | 720p (720x1280)
    narracao: true,
    voz: null, // null = pelo nicho (Francisca padrão; Thalita/Antonio como na A1)
    roteiro: 'modelos', // modelos (banco por nicho, sem IA) | claude (só no FindFlow local)
    // anuncio = abrir a página do produto (vídeo do vendedor + fotos). DESLIGADO: a Shopee exige login para abrir o
    // produto (medido em 2026-12-02) e a decisão foi seguir SEM login — o vídeo do vendedor entra pelo upload.
    fontes: { anuncio: false, avaliacoes: true, youtube: true, upload: true },
    antiban: { ativo: true, recortar_fundo: true, tamanho: 'M' }, // P | M | G
    versao_som_app: false, // versão extra sem narração, para usar um som do app
    // coleta na página da Shopee: perfil separado, sem login, ritmo baixo; captcha/bloqueio → parar
    coleta: { ritmo_seg: [5, 15], max_paginas_dia: 60, perfil: 'C:/FindFlow/navegador-coleta', janela: 'visivel', cache_dias: 7 },
  },

  mineracao: {
    quantidade: 10,
    palavras_chave: ['cozinha', 'organização', 'casa', 'beleza', 'pet', 'eletrônicos'],
    categorias: [], // ids numéricos de categoria da Shopee (opcional)
    faixa_preco: { min: 20, max: 150, bonus: 1.3, filtrar_fora: false },
    nota_minima: 4.5,
    vendas_minimas: 100,
    comissao_minima_pct: 0,
    max_por_categoria: 3,
    dias_sem_repetir: 14,
    paginas_por_busca: 2,
    itens_por_pagina: 50,
    ordenar_por: 'vendas', // vendas | comissao | relevancia
    pontuacao: { peso_comissao: 1, peso_vendas: 1, peso_nota: 2, vendas_escala: 'log' },
    link_por_versao: true,
    // v2: busca por LOJAS (shopOfferV2 → productOfferV2 por shopId), não por palavra-chave
    // Loja oficial (shopType [1]) é OBRIGATÓRIA — regra fixa, sem opção.
    lojas: {
      atualizar_dias: 7, // a lista em dados/lojas_oficiais.json é refeita 1x por semana
      paginas_lista: 6, // páginas de 50 lojas, ordenadas por comissão (sortType 2)
      intervalo_ms: 1500, // pausa entre chamadas (a API devolve "System Error" se apertar)
    },
    // catálogo completo por loja (dados/catalogo/<shopId>.json) → detecção de NOVOS
    catalogo: {
      // medido em 2026-11-28: ~18 páginas e ~88 s por loja (≈ 5 s por página) → ~120 lojas em 3 h
      por_rodada: 120, // lojas por rodada (rodízio: as lidas há mais tempo primeiro)
      minutos: 180, // tempo máximo de leitura por rodada; a loja interrompida continua na próxima
      intervalo_ms: 1500,
      max_paginas: 400, // segurança: páginas de 50 por loja
      novo_exige_id_maior: true, // NOVO só se o itemId for maior que o maior da base (evita falso NOVO)
      novo_max_dias: 14, // depois disso o produto deixa de ser "NOVO"
      horas_validade: 20, // a produção usa os finalistas da mineração da noite se tiverem até X horas
      minutos_sem_noite: 30, // sem mineração recente: rodada curta antes de produzir
    },
    // feeds oficiais: nomes das categorias + fonte extra de NOVOS (linhas NEW do DELTA, só lojas da lista e
    // itemId acima da base da loja — o NEW sozinho não é lançamento)
    feeds: {
      ativo: true,
      nomes: [], // vazio = todos os feeds (ex.: ["Oficial"] = só "Shopee Oficial BR")
      minutos: 40, // tempo máximo lendo o DELTA por rodada
      limite_pagina: 500,
      intervalo_ms: 800,
      max_consultas: 300, // candidatos completados pela API (comissão, vendas, tipo de loja) por rodada
    },
    oportunidade: {
      vendas_maximas: 10, // 0 vendas é permitido (e tem a maior prioridade)
      comissao_minima_total_pct: 12, // commissionRate (Shopee + extra do vendedor)
      nota_minima: 4.5, // produto sem nota também passa
      topo_pct: 10, // itemId no topo X% da própria loja = sinal secundário de recência
      // novidade obrigatória (B1): só entra produto NOVO ou no top X% mais recentes da própria loja
      novidade_obrigatoria: true,
      novidade_max_pct: 20,
      categorias_preferidas: [], // ids de categoria (productCatIds) com bônus
      categorias_bloqueadas: [], // ids de categoria que nunca entram
    },
    // B3: termos no TÍTULO que bloqueiam o produto (sem acento, sem diferenciar maiúsculas; palavra ou expressão inteira)
    bloqueios: {
      licenciados: ['disney', 'marvel', 'stitch', 'homem aranha', 'spiderman', 'spider man', 'pokemon', 'pikachu', 'barbie', 'hello kitty',
        'frozen', 'mickey', 'minnie', 'patrulha canina', 'paw patrol', 'sonic', 'super mario', 'minecraft', 'harry potter', 'star wars',
        'batman', 'superman', 'naruto', 'dragon ball', 'peppa', 'bluey', 'hot wheels', 'toy story', 'vingadores', 'avengers',
        'homem de ferro', 'capitao america', 'minions', 'galinha pintadinha', 'turma da monica', 'kuromi', 'my melody', 'sanrio',
        'cinnamoroll', 'roblox', 'fortnite', 'stranger things', 'lilo'],
      infantis: ['infantil', 'infantis', 'juvenil', 'bebe', 'bebes', 'recem nascido', 'menino', 'menina', 'meninos', 'meninas',
        'kids', 'kid', 'crianca', 'criancas', 'baby', 'newborn', 'fralda', 'fraldas', 'mamadeira', 'chupeta'],
      saude_estetica: ['antiqueda', 'anti queda', 'suplemento', 'suplementos', 'creatina', 'whey', 'termogenico', 'emagrecedor',
        'emagrecedora', 'emagrecimento', 'emagrecer', 'redutor', 'redutora', 'redutoras', 'redutores', 'cinta modeladora',
        'clareador', 'clareadora', 'clareamento', 'colageno', 'capsulas', 'capsula', 'vitamina', 'pre treino', 'detox',
        'queima gordura', 'celulite', 'estrias', 'rejuvenescedor', 'anti idade', 'antirrugas', 'anti rugas', 'minoxidil',
        'crescimento capilar'],
    },
    // bloqueio por CATEGORIA (nome em qualquer nível da cadeia, então as subcategorias entram junto)
    bloqueios_categorias: {
      saude_estetica: ['Food Supplement', 'Vitamins & Supplements', 'Baby Vitamins & Supplements', 'Maternity Vitamins & Supplement',
        'Energy & Isotonic Drinks'],
      infantis: ['Mom & Baby'], // fraldas, mamadeiras… exigiriam bebê no vídeo
      // peças e acessórios de veículos (categoria inteira). Para desbloquear, tire o nome desta lista.
      veiculos: ['Spare Parts and Accessories for Vehicles'],
    },
    // pontuação "oportunidade" 0–100 (src/pontuacao.js); os pesos somam 100
    pontuacao_oportunidade: {
      pesos: { comissao_rs: 30, extra_vendedor: 20, novo: 15, topo_loja: 5, vendas: 10, potencial: 20 },
      comissao_rs_cheia: 30, // R$ de comissão que vale a nota cheia (escala log)
      extra_pct_cheio: 30, // % de comissão extra do vendedor que vale a nota cheia
      faixa_preco: { min: 30, max: 200, fora: 0.85 }, // fora da faixa: penalidade suave
      categoria_preferida: 1.1,
      nota_loja: { minima: 4.5, fator: 0.9 }, // nota da LOJA (o produto novo costuma não ter nota)
      potencial: { ativo: true, quantidade: 100, minimo: 6.5, lote: 10 }, // B2: nota mínima de potencial para o ranking final; // Claude dá 0–10 aos N melhores (1 chamada; até 3× max_por_loja de cada loja)
      max_por_loja: 2, // finalistas: no máximo N produtos da mesma loja (o ranking não fica dominado por uma loja)
    },
  },
  // onde ficam os arquivos (o C: é um SSD pequeno; o J: é o HD externo grande)
  armazenamento: {
    trabalho: 'C:/FindFlow/trabalho', // lotes em andamento (SSD, rápido). Vazio = saida/ dentro do projeto
    final: 'J:/FindFlow/videos', // vídeos prontos + _PARA_POSTAR, por data
    arquivo: 'J:/FindFlow/arquivo', // dias antigos tirados do SSD
    mover_finais: true, // copia os vídeos prontos para o "final" e limpa o SSD
    arquivar_automatico: true, // ao iniciar uma produção, arquiva os dias antigos
    arquivar_apos_dias: 7,
    modelos: 'C:/FindFlow/modelos', // folhas de modelo (character sheets) + modelos.json
  },
  // agenda noturna (src/noite.js): mineração e produção em sequência, sem disputar a GPU
  agenda: {
    ativa: false, // true = tarefa no Agendador do Windows (o painel registra ao salvar)
    mineracao: { inicio: '01:00', fim: '04:00' },
    producao: { inicio: '04:00', fim: '08:00' },
    producao_ativa: true, // false = a noite só minera (a produção fica para o botão "Produzir")
    calibracao_apos_mineracao: false, // true = depois da mineração, grava o ranking em docs/calibracao-fase2.md
  },
  noite: {
    ao_terminar: 'nada', // nada | hibernar | desligar (só no --noite)
    horas: 8, // usado para estimar quantos produtos cabem numa noite
  },
  produzir: {
    minerar: true, // false = usa só os produtos que você cadastrou no dia
    versoes: 2, // versões por produto (ganchos diferentes)
    pausar_no_storyboard: false,
  },
  storyboard: { cenas: 6, juiz: { ativo: true, timeout_seg: 600 } }, // juiz: o Claude escolhe a melhor variação de cada cena
  // ComfyUI local (GPU): imagens com Qwen Image 2.1 e clipes com LTX-2.3.
  // Fallback único: se o ComfyUI falhar, o vídeo sai com as fotos do produto (Ken Burns).
  comfy: {
    url: 'http://127.0.0.1:8188',
    pasta: 'C:\\IA\\ComfyUI_windows_portable',
    bat: 'run_nvidia_gpu.bat',
    auto_iniciar: true,
    iniciar_espera_seg: 240,
    timeouts_seg: { imagem: 300, video: 900 },
    tentativas: 2,
    limpar_saidas: true, // apaga do ComfyUI (output/ e input/findflow/) o que já foi baixado
    espaco_minimo_gb: 30, // aviso quando o C: tiver menos que isso livre
    imagem: {
      qualidade: 'padrao', // padrao (1024x1792) | rapida (768x1344)
      resolucoes: { padrao: [1024, 1792], rapida: [768, 1344], alta: [1024, 1792] },
      variacoes_por_cena: 2, // o juiz (Claude) escolhe a melhor
      max_referencias: 2, // foto principal (image_1) + um close de logo/detalhe (image_2)
    },
    video: {
      // modelo dos clipes (decisão do A/B de 2026-11-30): 'wan' = Wan 2.2 14B + Lightning (padrão: pessoa e produto;
      // único que mexeu escovinha, bebida e tecido de forma coerente) | 'ltx' = LTX-2.3 (fica para a fala com lip-sync, IA2V)
      modelo: 'wan',
      // 576x1024: visivelmente mais nítido que 480x832 (cabelo, botões) por ~+35 s por clipe (teste de 2026-12-01)
      wan: { resolucoes: { padrao: [576, 1024], rapida: [480, 832] }, fps: 16 },
      // C2: a pessoa FALA a narração olhando para a câmera (LTX IA2V, boca sincronizada com a voz edge-tts) nas cenas
      // destes papéis, nos formatos com pessoa, quando o rosto ocupa ao menos rosto_minimo da altura da imagem
      // (rosto_minimo 0,14: do peito para cima o rosto mede ~15%, corpo inteiro 7–11% — no teste de 2026-12-01 a boca não
      // mexeu em corpo inteiro e sincronizou em plano médio)
      fala: { ativa: true, papeis: ['gancho', 'prova', 'cta'], rosto_minimo: 0.14, resolucao: [576, 1024] }, // mesma resolução do Wan: o clipe falado não destoa
      qualidade: 'padrao', // padrao | rapida
      resolucoes: { padrao: [704, 1216], rapida: [512, 896] }, // LTX
      fps: 25, // LTX
      duracao_seg: 3,
      cenas_animadas: 'todas', // todas | principais (gancho, benefício, prova) | gancho
      // juiz de vídeo: o Claude confere 3 quadros de cada clipe (1 chamada por rodada); reprovado → outro seed
      // C5: nota de realismo 1–10; abaixo de nota_minima → outro seed (até rodadas-1 vezes); depois → reprovado
      // ('foto' = foto real do anúncio com zoom suave | 'imagem' = imagem da cena com Ken Burns)
      juiz: { ativo: true, rodadas: 3, nota_minima: 7, reprovado: 'foto', timeout_seg: 600 },
    },
  },
};

function mesclar(base, extra) {
  const out = { ...base };
  for (const [k, v] of Object.entries(extra ?? {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && typeof base[k] === 'object'
      ? mesclar(base[k], v)
      : v;
  }
  return out;
}

export const ARQ_CONFIG = path.join(RAIZ, 'config.json');

/** Lê o config.json "cru" (só o que o usuário escreveu, sem os padrões). */
export function lerConfigUsuario() {
  if (!existsSync(ARQ_CONFIG)) return {};
  return JSON.parse(readFileSync(ARQ_CONFIG, 'utf8').replace(/^﻿/, ''));
}

/** Padrões (cópia), para a aba Configurações mostrar o valor de cada campo. */
export const configPadrao = () => structuredClone(PADRAO);
export { mesclar };

/** Pasta onde ficam os dias de trabalho (padrão C:/FindFlow/trabalho; vazio = saida/ do projeto). */
export const pastaSaida = (cfg = carregarConfig()) => cfg.armazenamento.trabalho;
/** Pasta de um dia de trabalho. */
export const pastaDoDia = (dia, cfg = carregarConfig()) => path.join(pastaSaida(cfg), dia);

export function carregarConfig() {
  const arq = ARQ_CONFIG;
  let usuario = {};
  if (existsSync(arq)) {
    try {
      usuario = JSON.parse(readFileSync(arq, 'utf8'));
    } catch (e) {
      throw new Error(`config.json inválido: ${e.message}`);
    }
  }
  // cópia independente: mudar o cfg de uma execução nunca altera os padrões do processo
  const cfg = structuredClone(mesclar(PADRAO, usuario));
  cfg.pasta_fontes = path.resolve(RAIZ, cfg.pasta_fontes);
  const a = cfg.armazenamento;
  a.trabalho = a.trabalho ? path.resolve(a.trabalho) : path.join(RAIZ, 'saida');
  a.final = a.final ? path.resolve(a.final) : null;
  a.arquivo = a.arquivo ? path.resolve(a.arquivo) : null;
  cfg.musica.pasta = path.resolve(RAIZ, cfg.musica.pasta);
  cfg.workers = Math.max(1, parseInt(cfg.workers, 10) || 1);
  return cfg;
}
