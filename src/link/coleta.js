// COLETA na página do produto (fase L1): fotos e vídeo do vendedor que a API de afiliados não traz.
// Regras (plano 6.1 e decisão 3 do plano-v2): Edge instalado com PERFIL SEPARADO e SEM LOGIN, janela visível por
// padrão, ritmo baixo (5–15 s entre páginas), no máximo N páginas por dia e cache por itemId. Login obrigatório,
// captcha ou bloqueio → PARA na hora e devolve { ok: false, motivo } ("envie os vídeos manualmente"). Nunca tenta
// burlar captcha, nunca faz login, nunca troca de caminho para escapar do bloqueio.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { RAIZ } from '../config.js';
import { lerDados, gravarDados, esperar } from '../dados.js';
import { dataLocal } from '../log.js';

const ARQ_CONTADOR = 'coleta_link.json';
const require = createRequire(path.join(RAIZ, 'package.json'));

/** Mensagens humanas para cada motivo de parada. */
export const MOTIVOS = {
  login: 'a Shopee pediu login para abrir o produto — envie os vídeos manualmente',
  captcha: 'a Shopee mostrou uma verificação (captcha) — envie os vídeos manualmente',
  bloqueio: 'a Shopee bloqueou o acesso à página — envie os vídeos manualmente',
  limite: 'limite diário de páginas atingido — envie os vídeos manualmente ou tente amanhã',
  sem_navegador: 'Microsoft Edge não encontrado para a coleta — envie os vídeos manualmente',
  sem_resposta: 'a página do produto não respondeu — envie os vídeos manualmente',
};

/** O que a página devolveu indica parada? (url final + corpo da API pdp/get_pc). Retorna o motivo ou null. */
export function motivoDeParada({ url = '', resposta = null } = {}) {
  const u = String(url);
  if (/\/verify\/captcha|captcha/i.test(u)) return 'captcha';
  if (/\/verify\/traffic/i.test(u)) return /is_logged_in=false|type=4/i.test(u) ? 'login' : 'bloqueio';
  if (/\/buyer\/login/i.test(u)) return 'login';
  const erro = resposta && typeof resposta === 'object' ? Number(resposta.error ?? resposta['3'] ?? 0) : 0;
  if (erro === 90309999) return 'login'; // anti-robô da Shopee para sessão sem login (medido em 2026-12-02)
  if (erro) return 'bloqueio';
  return null;
}

/** Fotos e vídeos do vendedor na resposta da API da página (pdp/get_pc). */
export function midiaDaPagina(resposta) {
  const item = resposta?.data?.item ?? resposta?.item ?? resposta?.data ?? {};
  const urlImagem = (h) => (/^https?:/.test(h) ? h : `https://down-br.img.susercontent.com/file/${h}`);
  const fotos = (Array.isArray(item.images) ? item.images : []).filter(Boolean).map(urlImagem);
  const videos = (Array.isArray(item.video_info_list) ? item.video_info_list : []).map((v) => {
    const f = v.default_format ?? (v.formats ?? [])[0] ?? {};
    return { url: f.url ?? v.video_url ?? null, duracao: Number(v.duration ?? f.duration ?? 0) || null, largura: f.width ?? null, altura: f.height ?? null };
  }).filter((v) => v.url);
  return { nome: item.title ?? item.name ?? null, fotos, videos };
}

/** Páginas abertas hoje (contador em dados/coleta_link.json). */
export function paginasHoje() {
  const c = lerDados(ARQ_CONTADOR, { dia: null, paginas: 0, ultima: 0 });
  return c.dia === dataLocal() ? c : { dia: dataLocal(), paginas: 0, ultima: c.ultima ?? 0 };
}

function registrarPagina() {
  const c = paginasHoje();
  gravarDados(ARQ_CONTADOR, { dia: c.dia, paginas: c.paginas + 1, ultima: Date.now() });
}

/** Cache da página por itemId: <cache>/<itemId>.json, válido por `dias`. */
function lerCache(pastaCache, itemId, dias) {
  const arq = path.join(pastaCache, `${itemId}.json`);
  if (!existsSync(arq)) return null;
  if ((Date.now() - statSync(arq).mtimeMs) / 864e5 > dias) return null;
  try { return JSON.parse(readFileSync(arq, 'utf8')); } catch { return null; }
}

/**
 * Abre a página do produto e lê a resposta da API dela. Retorna
 * { ok: true, midia, origem: 'pagina'|'cache', paginas } ou { ok: false, motivo, mensagem, paginas }.
 */
export async function coletarPagina({ itemId, shopId, cfgLink, pastaCache, aoLinha = () => {} }) {
  const col = cfgLink.coleta;
  mkdirSync(pastaCache, { recursive: true });
  const cache = lerCache(pastaCache, itemId, col.cache_dias ?? 7);
  if (cache) return { ok: true, midia: midiaDaPagina(cache), origem: 'cache', paginas: paginasHoje().paginas };
  const hoje = paginasHoje();
  if (hoje.paginas >= col.max_paginas_dia) return { ok: false, motivo: 'limite', mensagem: MOTIVOS.limite, paginas: hoje.paginas };
  // ritmo baixo: espera um tempo sorteado desde a última página
  const [min, max] = col.ritmo_seg;
  const espera = (min + Math.random() * (max - min)) * 1000 - (Date.now() - (hoje.ultima || 0));
  if (espera > 0) { aoLinha(`aguardando ${Math.round(espera / 1000)} s (ritmo da coleta)…`); await esperar(espera); }

  let chromium;
  try { ({ chromium } = require('playwright-core')); } catch { return { ok: false, motivo: 'sem_navegador', mensagem: MOTIVOS.sem_navegador, paginas: hoje.paginas }; }
  let ctx;
  try {
    ctx = await chromium.launchPersistentContext(col.perfil, {
      channel: 'msedge', headless: col.janela === 'oculta', viewport: { width: 1280, height: 900 }, locale: 'pt-BR',
    });
  } catch {
    return { ok: false, motivo: 'sem_navegador', mensagem: MOTIVOS.sem_navegador, paginas: hoje.paginas };
  }
  try {
    const page = ctx.pages()[0] ?? await ctx.newPage();
    let resposta = null;
    page.on('response', async (r) => {
      if (!/\/api\/v4\/pdp\/get_pc/.test(r.url())) return;
      try { resposta = JSON.parse(await r.text()); } catch { /* sem corpo */ }
    });
    registrarPagina();
    aoLinha(`abrindo a página do produto ${itemId}…`);
    await page.goto(`https://shopee.com.br/product/${shopId}/${itemId}`, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    for (let i = 0; i < 30 && !resposta && !motivoDeParada({ url: page.url() }); i++) await page.waitForTimeout(500);
    const motivo = motivoDeParada({ url: page.url(), resposta });
    const paginas = paginasHoje().paginas;
    if (motivo) return { ok: false, motivo, mensagem: MOTIVOS[motivo], paginas };
    if (!resposta) return { ok: false, motivo: 'sem_resposta', mensagem: MOTIVOS.sem_resposta, paginas };
    writeFileSync(path.join(pastaCache, `${itemId}.json`), JSON.stringify(resposta), 'utf8');
    return { ok: true, midia: midiaDaPagina(resposta), origem: 'pagina', paginas };
  } finally {
    await ctx.close().catch(() => {});
  }
}
