// Carrega config.json e completa com valores padrão.
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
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
  transicao: { tipo: 'xfade', duracao_seg: 0.2, efeito_xfade: 'fade', zoom_punch_intensidade: 0.12 },
  zona_segura_inferior_pct: 15,
  workers: 2,
  vozes_variacao: ['pt-BR-FranciscaNeural', 'pt-BR-AntonioNeural', 'pt-BR-ThalitaMultilingualNeural'],
  cena_faltando: 'substituir', // "substituir" (usa outra imagem) ou "pular"
  gancho_sem_clipe: { zoom_final: 1.3, duracao_zoom_seg: 0.8, escala_texto: 1.2, cor_texto: '#FFE600' },
  organizar: { pasta_downloads: '', intervalo_ms: 2000, estabilidade_ms: 1500 },
  painel: { porta: 3333 },
  claude: { caminho: '' }, // vazio = procura no PATH e na extensão do VS Code
  selo_preco: {
    ativo: false, // preço NUNCA aparece no vídeo (regra do projeto)
    prefixo: '', fonte: 'Arial', tamanho: 110, cor_texto: '#FFFFFF', cor_fundo: '#E53935',
    espessura_caixa: 26, rotacao_graus: 6, posicao_y_pct: 58, atraso_seg: 0.3,
  },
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
  musica: {
    ativa: true, pasta: 'assets/musicas', volume: 0.15, fade_saida_seg: 1.5,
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
  simulado: false, // true = tudo simulado (Shopee, Claude, imagens, vídeo) — para testar sem gastar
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
  },
  // onde ficam os arquivos (o C: é um SSD pequeno; o J: é o HD externo grande)
  armazenamento: {
    trabalho: 'C:/FindFlow/trabalho', // lotes em andamento (SSD, rápido). Vazio = saida/ dentro do projeto
    final: 'J:/FindFlow/videos', // vídeos prontos + _PARA_POSTAR, por data
    arquivo: 'J:/FindFlow/arquivo', // dias antigos tirados do SSD
    mover_finais: true, // copia os vídeos prontos para o "final" e limpa o SSD
    arquivar_automatico: true, // ao iniciar uma produção, arquiva os dias antigos
    arquivar_apos_dias: 7,
  },
  noite: {
    ao_terminar: 'nada', // nada | hibernar | desligar (só no --noite)
    horas: 8, // usado para estimar quantos produtos cabem numa noite
  },
  produzir: {
    minerar: true, // false = usa só os produtos que você cadastrou no dia
    versoes: 3,
    pausar_no_storyboard: false,
  },
  storyboard: { cenas: 6 },
  // quem gera as imagens e os clipes (com queda automática para fotos / Ken Burns)
  provedores: {
    imagem: 'local', // local (ComfyUI) | gemini | fotos
    video: 'local', // local (ComfyUI) | flow_manual | api | kenburns
  },
  // ComfyUI local (GPU): imagens com Qwen Image 2.1 e clipes com LTX-2.3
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
      qualidade: 'padrao', // padrao | alta
      resolucoes: { padrao: [768, 1344], alta: [1024, 1792] },
      variacoes_por_cena: 1,
    },
    video: {
      qualidade: 'padrao', // padrao | rapida
      resolucoes: { padrao: [704, 1216], rapida: [512, 896] },
      fps: 25,
      duracao_seg: 3,
      cenas_animadas: 'todas', // todas | gancho
    },
  },
  imagem_ia: {
    modelo: 'gemini-nano-banana-2.1',
    tamanho: '1K',
    batch: 'auto', // auto (só no --auto) | sempre | nunca
    batch_espera_max_min: 120,
    paralelo: 3,
    max_referencias: 3,
    timeout_seg: 180,
  },
  video_ia: {
    modo: 'equilibrado', // economico | equilibrado | completo | flow_manual
    provedor: 'omni',
    modelo: 'gemini-omni-1.2-flash',
    resolucao: '720p',
    duracao_seg: 4,
    paralelo: 2,
    timeout_min: 10,
  },
  custo: {
    limite_diario_usd: 5,
    precos: {
      fator_batch: 0.5,
      imagem: {
        'gemini-nano-banana-2.1': { '1K': 0.0336, '2K': 0.0504, '4K': 0.113 },
        'gemini-3.1-flash-lite-image': { '1K': 0.0336 },
        'gemini-3.1-flash-image': { '1K': 0.067, '2K': 0.101, '4K': 0.151 },
        'gemini-3-pro-image': { '1K': 0.134, '2K': 0.134, '4K': 0.24 },
      },
      video_por_seg: {
        'gemini-omni-1.2-flash': { '360p': 0.023, '720p': 0.07, '1080p': 0.104 },
      },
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
  cfg.organizar.pasta_downloads = cfg.organizar.pasta_downloads
    ? path.resolve(cfg.organizar.pasta_downloads)
    : path.join(os.homedir(), 'Downloads');
  cfg.workers = Math.max(1, parseInt(cfg.workers, 10) || 1);
  return cfg;
}
