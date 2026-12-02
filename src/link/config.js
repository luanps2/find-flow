// Configuração do modo "Por link": lê cfg.link_video (padrões em src/config.js, sobrescrita no config.json),
// corrige valores fora do permitido e calcula o que as outras fases precisam (resolução, duração, pastas).
import path from 'node:path';
import { DURACOES } from './tipos.js';

/** Pasta do modo por link dentro do dia (começa com "_": a esteira, o painel e a montagem do dia a ignoram). */
export const PASTA_LINK = '_link';
export const pastaLinkDoDia = (pastaDia) => path.join(pastaDia, PASTA_LINK);

const RESOLUCOES = { '1080p': [1080, 1920], '720p': [720, 1280] };
const TAMANHOS_ANTIBAN = ['P', 'M', 'G'];

/** Duração (s) pela complexidade do produto: simples 10 · médio 12 · complexo 15. */
export function duracaoPorComplexidade(nivel) {
  return { simples: 10, medio: 12, médio: 12, complexo: 15 }[String(nivel ?? '').toLowerCase()] ?? 12;
}

/**
 * Resolução de saída: { largura, altura, escala } — escala = fator das coordenadas desenhadas em 1080x1920
 * (720p: 0,6667, plano seção 7 "mesmo plano com todas as coordenadas ×0,6667").
 */
export function resolucaoSaida(cfgLink) {
  const [largura, altura] = RESOLUCOES[cfgLink?.resolucao] ?? RESOLUCOES['1080p'];
  return { largura, altura, escala: Math.round((largura / 1080) * 10000) / 10000 };
}

/**
 * cfg.link_video já validado. Valor inválido volta ao padrão e entra em `avisos` (nada quebra por config errada).
 * @returns {{ modo, duracao, resolucao, narracao, voz, roteiro, fontes, antiban, versao_som_app, coleta, avisos: string[] }}
 */
export function configLink(cfg) {
  const c = structuredClone(cfg?.link_video ?? {});
  const avisos = [];
  const corrigir = (campo, valido, padrao) => {
    if (!valido) { avisos.push(`link_video.${campo} inválido (${JSON.stringify(c[campo])}) — usando ${JSON.stringify(padrao)}`); c[campo] = padrao; }
  };
  corrigir('modo', ['automatico', 'manual'].includes(c.modo), 'automatico');
  corrigir('duracao', c.duracao === 'auto' || DURACOES.includes(Number(c.duracao)), 'auto');
  if (c.duracao !== 'auto') c.duracao = Number(c.duracao);
  corrigir('resolucao', Object.hasOwn(RESOLUCOES, c.resolucao), '1080p');
  corrigir('roteiro', ['modelos', 'claude'].includes(c.roteiro), 'modelos');
  c.narracao = c.narracao !== false;
  c.voz = c.voz || null;
  c.versao_som_app = !!c.versao_som_app;
  c.fontes = { anuncio: false, avaliacoes: true, youtube: true, upload: true, ...(c.fontes ?? {}) };
  c.antiban = { ativo: true, recortar_fundo: true, tamanho: 'M', ...(c.antiban ?? {}) };
  if (!TAMANHOS_ANTIBAN.includes(c.antiban.tamanho)) {
    avisos.push(`link_video.antiban.tamanho inválido (${JSON.stringify(c.antiban.tamanho)}) — usando "M"`);
    c.antiban.tamanho = 'M';
  }
  const col = { ritmo_seg: [5, 15], max_paginas_dia: 60, perfil: null, janela: 'visivel', cache_dias: 7, ...(c.coleta ?? {}) };
  if (!['visivel', 'oculta'].includes(col.janela)) { avisos.push(`link_video.coleta.janela inválido (${JSON.stringify(col.janela)}) — usando "visivel"`); col.janela = 'visivel'; }
  col.cache_dias = Math.max(0, Number(col.cache_dias) || 0);
  let [rMin, rMax] = Array.isArray(col.ritmo_seg) ? col.ritmo_seg.map(Number) : [5, 15];
  if (!(rMin >= 1) || !(rMax >= rMin)) { avisos.push('link_video.coleta.ritmo_seg inválido — usando [5, 15]'); [rMin, rMax] = [5, 15]; }
  col.ritmo_seg = [rMin, rMax];
  col.max_paginas_dia = Math.max(1, parseInt(col.max_paginas_dia, 10) || 60);
  c.coleta = col;
  c.avisos = avisos;
  return c;
}

/** Duração final do vídeo: a fixa da config ou a da complexidade. */
export const duracaoDoVideo = (cfgLink, complexidade) => (cfgLink.duracao === 'auto' ? duracaoPorComplexidade(complexidade) : cfgLink.duracao);
