// Post de cada versão (post_vN.txt), v2 Fase 4 — 2 linhas:
//   1) [emoji] Nome do produto igual ao anúncio [emoji] #hashtag1 #hashtag2 #hashtag3 #publi
//   2) link de afiliado da versão
// Os 2 emojis e as hashtags vêm do roteiro (versão.post = { emojis, hashtags }); o nome vem do produto.json.
// O preço nunca entra.
import { writeFileSync } from 'node:fs';
import { encontrarValores } from './validacao.js';

/** Emojis genéricos: não dizem nada sobre o produto (proibidos no post). */
export const EMOJIS_GENERICOS = new Set(['🔥', '✨', '💥', '⭐', '🌟', '😍', '🤩', '👀', '💯', '❤️', '❤', '🛒', '🛍️', '🛍', '👇', '✅', '🎉', '💖', '💕', '😱', '🚀', '⚡', '💰', '🤑', '👉', '👍', '🙌', '😎', '🥰']);

const SIGLAS = new Set(['USB', 'USB-C', 'LED', 'LCD', 'HD', 'FHD', 'UHD', 'TV', 'PC', 'UV', 'RGB', 'BT', 'ABS', 'PVC', 'PET', 'MDF', 'GPS', 'NFC', 'IOS', 'SSD', 'HDMI', 'AC', 'DC', 'XL', 'XXL', 'GG', 'P', 'M', 'G']);
const PEQUENAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'com', 'para', 'por', 'a', 'o', 'as', 'os', 'na', 'no', 'nas', 'nos', 'ao', 'sem']);
const semAcento = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '');
const segmentador = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' });

/** É um único emoji (um grafema pictográfico)? */
export function ehEmoji(e) {
  const s = String(e ?? '').trim();
  return [...segmentador.segment(s)].length === 1 && /\p{Extended_Pictographic}/u.test(s);
}

/**
 * Nome do anúncio "limpo": tira símbolos em excesso (【】★✔|…), espaços repetidos e CAIXA ALTA
 * (palavras inteiras em maiúsculas viram "Primeira maiúscula"; siglas curtas como USB e LED ficam).
 */
export function limparTitulo(nome) {
  let t = String(nome ?? '')
    .replace(/[【】「」『』〔〕★☆✔✓✅❤♥●•◆◇■□▶►|~^*_=<>{}\\]+/gu, ' ')
    .replace(/\p{Extended_Pictographic}/gu, ' ')
    .replace(/([!?.,;:+\-/])\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s\-–—:;,.]+|[\s\-–—:;,]+$/g, '');
  const letras = t.replace(/[^\p{L}]/gu, '');
  const maiusculas = t.replace(/[^\p{Lu}]/gu, '');
  if (letras.length && maiusculas.length / letras.length > 0.6) {
    t = t.split(' ').map((p, i) => {
      if (SIGLAS.has(p) || /^\d+[A-Z]{1,3}$/.test(p)) return p; // USB, LED, 4K, 3D, 20W
      const m = p.toLocaleLowerCase('pt-BR');
      return i > 0 && PEQUENAS.has(m) ? m : m.charAt(0).toLocaleUpperCase('pt-BR') + m.slice(1);
    }).join(' ');
  }
  return t;
}

/** "#Limpeza Fácil" → "#limpezafacil" (minúsculas, sem acento, sem espaço/símbolo). */
export function normalizarHashtag(h) {
  const s = semAcento(String(h ?? '')).toLowerCase().replace(/[^a-z0-9]/g, '');
  return s ? `#${s}` : null;
}

/** Hashtags da versão (normalizadas, sem repetir, sem #publi — a esteira põe no fim). */
export function hashtagsDoPost(post) {
  let tags = post?.hashtags ?? [];
  if (typeof tags === 'string') tags = tags.split(/[\s,]+/);
  const out = [];
  for (const t of tags) {
    const n = normalizarHashtag(t);
    if (n && n !== '#publi' && !out.includes(n)) out.push(n);
  }
  return out;
}

/**
 * Valida o campo `post` de uma versão do roteiro. Retorna { erros, avisos }.
 * Erros: emojis faltando/genéricos/não-emoji, menos de 3 ou mais de 6 hashtags, valor (preço).
 * Avisos: hashtag com acento/maiúscula/espaço (a esteira corrige sozinha).
 */
export function validarPostRoteiro(post, cfg) {
  const erros = [];
  const avisos = [];
  if (!post || typeof post !== 'object') return { erros: ['sem "post" (emojis e hashtags)'], avisos };
  const emojis = Array.isArray(post.emojis) ? post.emojis.map((e) => String(e).trim()) : [];
  if (emojis.length !== 2) erros.push(`post: precisa de exatamente 2 emojis (tem ${emojis.length})`);
  for (const e of emojis) {
    if (!ehEmoji(e)) erros.push(`post: "${e}" não é um emoji`);
    else if (EMOJIS_GENERICOS.has(e) || EMOJIS_GENERICOS.has(e.replace(/️/g, ''))) erros.push(`post: emoji genérico "${e}" (use emojis do produto)`);
  }
  const brutas = Array.isArray(post.hashtags) ? post.hashtags : String(post.hashtags ?? '').split(/[\s,]+/).filter(Boolean);
  const tags = hashtagsDoPost(post);
  if (tags.length < 3 || tags.length > 6) erros.push(`post: ${tags.length} hashtag(s) (são 3 a 6, sem contar #publi)`);
  for (const h of brutas) {
    const n = normalizarHashtag(h);
    if (n && n !== '#publi' && String(h).trim() !== n && `#${String(h).trim()}` !== n) avisos.push(`post: hashtag "${h}" vira "${n}" (minúsculas, sem acento)`);
  }
  if (cfg?.bloqueio_valores?.ativo) {
    const v = encontrarValores([...emojis, ...brutas].join(' '), cfg.bloqueio_valores.padroes);
    if (v.length) erros.push(`post contém valor: ${v.join(', ')}`);
  }
  return { erros, avisos };
}

/** Linha 1 do post: "🤖 Nome do anúncio 🧹 #tag1 #tag2 #tag3 #publi". */
export function linhaTitulo({ nome, emojis = [], hashtags = [], marca = '' }) {
  const [e1, e2] = emojis;
  let titulo = limparTitulo(nome);
  // a marca mantém a grafia do logo ("idali Life", não "Idali Life")
  const m = String(marca ?? '').trim();
  if (m) titulo = titulo.replace(new RegExp(m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m);
  return [e1, titulo, e2, ...hashtags, '#publi'].filter(Boolean).join(' ');
}

/**
 * Confere o texto pronto do post_vN.txt: 2 linhas, emoji no começo e depois do nome, #publi no fim da
 * linha 1, link na linha 2 e nenhum preço. Retorna a lista de problemas (vazia = ok).
 */
export function validarTextoPost(texto, cfg) {
  const problemas = [];
  const linhas = String(texto ?? '').replace(/\r/g, '').trim().split('\n');
  if (linhas.length !== 2) problemas.push(`o post tem ${linhas.length} linha(s) (são 2: título e link)`);
  const [l1 = '', l2 = ''] = linhas;
  const partes = l1.split(' ');
  if (!ehEmoji(partes[0])) problemas.push('a linha 1 não começa com emoji');
  const iTag = partes.findIndex((p) => p.startsWith('#'));
  if (iTag < 2 || !ehEmoji(partes[iTag - 1])) problemas.push('falta o emoji depois do nome do produto');
  const tags = iTag >= 0 ? partes.slice(iTag) : [];
  if (tags.at(-1) !== '#publi') problemas.push('#publi não está no fim da linha 1');
  if (tags.some((t) => !/^#[a-z0-9]+$/.test(t))) problemas.push('hashtag fora do padrão (minúsculas, sem acento)');
  if (tags.length < 4 || tags.length > 7) problemas.push(`${tags.length - 1} hashtag(s) além do #publi (são 3 a 6)`);
  if (!/^https?:\/\/\S+$/.test(l2.trim())) problemas.push('a linha 2 não é o link de afiliado');
  if (cfg?.bloqueio_valores?.ativo) {
    const v = encontrarValores(l1, cfg.bloqueio_valores.padroes);
    if (v.length) problemas.push(`preço no post: ${v.join(', ')}`);
  }
  return problemas;
}

/** Grava o post_vN.txt. Retorna o texto. (Roteiro antigo, sem `post`: sai sem emojis e com as hashtags antigas.) */
export function gerarPost({ produto, roteiro, arquivo }) {
  const post = roteiro.post ?? { emojis: [], hashtags: roteiro.hashtags ?? [] };
  const link = produto.links_versao?.[roteiro.id] ?? produto.link_afiliado ?? '';
  const texto = `${linhaTitulo({ nome: produto.nome, emojis: post.emojis ?? [], hashtags: hashtagsDoPost(post).slice(0, 6), marca: roteiro.texto_logo })}\n${link}\n`;
  writeFileSync(arquivo, texto, 'utf8');
  return texto;
}
