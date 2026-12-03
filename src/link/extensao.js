// EXTENSÃO "Enviar ao FindFlow" (fase L1b): recebe o que a página de produto da Shopee — aberta pelo USUÁRIO, no
// navegador dele, logado — já carregou (dados do produto com fotos e vídeo do vendedor; avaliações com mídia que
// ele abriu na tela) e baixa tudo para o item em <dia>/_link/NNN_produto/. A extensão é PASSIVA: nunca navega,
// nunca abre outras páginas, nunca faz requisição à Shopee por conta própria (extensao/captura.js só escuta).
// Vídeos de avaliação entram como "referencia": ficam FORA da montagem automática (conteúdo de compradores).
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { PASTA_DADOS } from '../dados.js';
import { gerarLinkCurto } from '../shopee.js';
import { temShopee } from '../env.js';
import { idsDaUrl, linkLimpo } from './links.js';
import { midiaDaPagina } from './coleta.js';
import { lerDaApi, AVISOS } from './fonte-shopee.js';
import { baixarArquivo, baixarVideo } from './baixar.js';
import { nichoDaCategoria } from './nicho.js';
import { criarProduto } from './tipos.js';
import { pastaDoItem, gravarItem } from './item.js';

const ARQ_TOKEN = path.join(PASTA_DADOS, 'extensao.json');
export const MAX_VIDEOS_AVALIACAO = 6;

/** Token de pareamento da extensão (gerado uma vez; fica em dados/extensao.json, fora do git). */
export function tokenExtensao({ arquivo = ARQ_TOKEN } = {}) {
  try {
    const t = JSON.parse(readFileSync(arquivo, 'utf8')).token;
    if (typeof t === 'string' && t.length >= 24) return t;
  } catch { /* ainda não existe */ }
  const token = randomBytes(18).toString('base64url');
  mkdirSync(path.dirname(arquivo), { recursive: true });
  writeFileSync(arquivo, JSON.stringify({ token, criado_em: new Date().toISOString() }, null, 2), 'utf8');
  return token;
}

/** Compara o token recebido com o do PC (tempo constante). */
export function tokenConfere(recebido, { arquivo = ARQ_TOKEN } = {}) {
  if (!existsSync(arquivo) || typeof recebido !== 'string') return false;
  const certo = Buffer.from(tokenExtensao({ arquivo }));
  const veio = Buffer.from(recebido);
  return certo.length === veio.length && timingSafeEqual(certo, veio);
}

/** Vídeos e fotos das avaliações (resposta da própria página: get_ratings). Formato tolerante. */
export function midiaDasAvaliacoes(respostas = []) {
  const videos = [];
  const fotos = [];
  const vistos = new Set();
  for (const r of [].concat(respostas)) {
    const lista = r?.data?.ratings ?? r?.data?.items ?? r?.ratings ?? [];
    for (const av of Array.isArray(lista) ? lista : []) {
      for (const v of av.videos ?? []) {
        const url = v.url ?? v.video_url ?? v.default_format?.url ?? null;
        if (url && !vistos.has(url)) { vistos.add(url); videos.push({ url, duracao: Number(v.duration) || null }); }
      }
      for (const h of av.images ?? []) {
        const url = /^https?:/.test(h) ? h : `https://down-br.img.susercontent.com/file/${h}`;
        if (!vistos.has(url)) { vistos.add(url); fotos.push(url); }
      }
    }
  }
  return { videos, fotos };
}

/**
 * Recebe o pacote da extensão: { url, titulo, pdp, avaliacoes: [json] }.
 * Retorna { pasta, produto, resumo: { fotos, videoVendedor, avaliacoes }, avisos }.
 */
export async function receberDaExtensao(pacote, { pastaDia, dep = {} } = {}) {
  const api = dep.lerDaApi ?? lerDaApi;
  const gerarLink = dep.gerarLinkCurto ?? gerarLinkCurto;
  const baixar = dep.baixarArquivo ?? baixarArquivo;
  const baixarVid = dep.baixarVideo ?? baixarVideo;
  const comChave = dep.temShopee ?? temShopee;
  const item = pacote?.pdp?.data?.item ?? {};
  const ids = idsDaUrl(pacote?.url) ?? (item.item_id ? { itemId: String(item.item_id), shopId: String(item.shop_id) } : null);
  if (!ids) throw new Error('não reconheci o produto desta página — abra a página do produto na Shopee e clique de novo');
  const avisos = [];
  let dados = null;
  if (comChave()) {
    try { dados = await api(ids.itemId); } catch (e) { avisos.push(`API de afiliados: ${e.message}`); }
  }
  if (!dados) avisos.push(AVISOS.sem_comissao);
  const midia = midiaDaPagina(pacote?.pdp ?? {});
  const nome = dados?.nome || midia.nome || String(pacote?.titulo ?? '').replace(/\s*\|\s*Shopee.*$/i, '').trim();
  if (!nome) throw new Error('a página ainda não terminou de carregar — espere aparecer o produto e clique de novo');
  const pasta = pastaDoItem(pastaDia, ids.itemId, nome);

  const fotos = [];
  for (const [i, u] of (midia.fotos.length ? midia.fotos : [dados?.imagem].filter(Boolean)).entries()) {
    try { fotos.push(await baixar(u, path.join(pasta, 'fotos', `foto${i + 1}.jpg`))); } catch (e) { avisos.push(`foto ${i + 1}: ${e.message}`); }
  }
  let video = null;
  if (midia.videos.length) {
    try {
      video = await baixarVid(midia.videos[0].url, path.join(pasta, 'videos', 'anuncio.mp4'), { duracaoEsperada: midia.videos[0].duracao });
    } catch (e) { avisos.push(`vídeo do vendedor: ${e.message}`); }
  } else {
    avisos.push('esta página não tem vídeo do vendedor — o vídeo será feito com as fotos');
  }
  // avaliações: só "referencia" (fora da montagem automática)
  const av = midiaDasAvaliacoes(pacote?.avaliacoes ?? []);
  const referencias = [];
  for (const [i, v] of av.videos.slice(0, MAX_VIDEOS_AVALIACAO).entries()) {
    try {
      const r = await baixarVid(v.url, path.join(pasta, 'referencia', `avaliacao_${String(i + 1).padStart(2, '0')}.mp4`), { duracaoEsperada: v.duracao });
      referencias.push({ arquivo: r.arquivo, origem: 'avaliacao', uso: 'referencia', duracao: r.duracao, largura: r.largura, altura: r.altura });
    } catch (e) { avisos.push(`vídeo de avaliação ${i + 1}: ${e.message}`); }
  }
  if (!pacote?.avaliacoes?.length) avisos.push('para incluir os vídeos das avaliações, role a página até as avaliações antes de clicar');

  let meuLink = linkLimpo(ids);
  try {
    if (!comChave()) throw new Error('sem chave');
    meuLink = await gerarLink(linkLimpo(ids), ['porlink']);
  } catch {
    avisos.push(AVISOS.sem_link);
  }
  const produto = criarProduto({
    itemId: ids.itemId, shopId: dados?.shopId || ids.shopId, nome, categoria: dados?.categorias?.[0] ?? null,
    nicho: nichoDaCategoria(dados?.categorias ?? []), fotos, videoVendedor: video?.arquivo ?? null,
    desconto: dados?.desconto ?? null, link: meuLink, loja: dados?.loja ?? null, loja_tipo: dados?.loja_tipo ?? null, preco: dados?.preco ?? null,
  });
  gravarItem(pasta, { produto, linkColado: pacote.url, avisos, origem: dados ? 'api+extensao' : 'extensao', video, coleta: { ok: true, origem: 'extensao' } });
  writeFileSync(path.join(pasta, 'referencias.json'), `${JSON.stringify(referencias, null, 2)}\n`, 'utf8');
  return { pasta, produto, avisos, resumo: { fotos: fotos.length, videoVendedor: video ? { duracao: video.duracao, largura: video.largura, altura: video.altura } : null, avaliacoes: referencias.length } };
}
