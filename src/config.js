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
    ativo: false, // preço NUNCA aparece no vídeo (regra do projeto) prefixo: '', fonte: 'Arial', tamanho: 110, cor_texto: '#FFFFFF', cor_fundo: '#E53935',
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

export function carregarConfig() {
  const arq = path.join(RAIZ, 'config.json');
  let usuario = {};
  if (existsSync(arq)) {
    try {
      usuario = JSON.parse(readFileSync(arq, 'utf8'));
    } catch (e) {
      throw new Error(`config.json inválido: ${e.message}`);
    }
  }
  const cfg = mesclar(PADRAO, usuario);
  cfg.pasta_fontes = path.resolve(RAIZ, cfg.pasta_fontes);
  cfg.musica.pasta = path.resolve(RAIZ, cfg.musica.pasta);
  cfg.organizar.pasta_downloads = cfg.organizar.pasta_downloads
    ? path.resolve(cfg.organizar.pasta_downloads)
    : path.join(os.homedir(), 'Downloads');
  cfg.workers = Math.max(1, parseInt(cfg.workers, 10) || 1);
  return cfg;
}
