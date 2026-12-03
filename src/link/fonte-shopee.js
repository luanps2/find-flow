// FONTE SHOPEE (fase L1): link colado → Produto, com fotos e vídeo do vendedor baixados na pasta do item.
//  1) resolve o link (curto, completo ou de afiliado) até itemId/shopId;
//  2) dados pela API de afiliados (nome, categoria → nicho, foto principal, priceDiscountRate só para o botão);
//  3) página do produto (coleta.js) para fotos e vídeo do vendedor — login/captcha/bloqueio → aviso, sem quebrar;
//  4) MEU link de afiliado: sempre gerado do link LIMPO do produto (nunca reaproveita o colado, que pode ser de
//     outro afiliado). Produto fora do programa (a API não devolve) → dados da página + aviso "sem comissão".
import path from 'node:path';
import { consultar, gerarLinkCurto, tipoDeLoja } from '../shopee.js';
import { temShopee } from '../env.js';
import { resolverLink, linkLimpo } from './links.js';
import { coletarPagina } from './coleta.js';
import { baixarArquivo, baixarVideo } from './baixar.js';
import { nichoDaCategoria } from './nicho.js';
import { criarProduto } from './tipos.js';

export const AVISOS = {
  sem_comissao: 'produto sem comissão de afiliado (a API de afiliados não o devolve)',
  sem_link: 'não consegui gerar o seu link de afiliado — confira a chave da Shopee no .env',
  link_de_outro: 'o link colado era de afiliado (de outra pessoa ou seu): o link do vídeo foi gerado de novo, no seu nome',
  envie_video: 'vídeo do vendedor: baixe pelo app da Shopee e envie no item (a busca na página está desligada — a Shopee exige login)',
};

/** Dados do item na API de afiliados (ou null se o item não está no programa). */
export async function lerDaApi(itemId, { consulta = consultar } = {}) {
  const d = await consulta(`{ productOfferV2(itemId: ${String(itemId).replace(/\D/g, '')}, limit: 1) { nodes { itemId productName shopId shopName shopType imageUrl productCatIds priceDiscountRate priceMin productLink commissionRate commission sales ratingStar } } }`, { tentativas: 2 });
  const n = d?.productOfferV2?.nodes?.[0];
  if (!n) return null;
  return {
    nome: String(n.productName ?? '').trim(),
    shopId: n.shopId != null ? String(n.shopId) : null,
    loja: n.shopName ?? '',
    loja_tipo: tipoDeLoja(n.shopType),
    preco: Number(n.priceMin) || null, // só para a lista da tela (nunca entra no vídeo)
    imagem: n.imageUrl ?? null,
    categorias: (n.productCatIds ?? []).map(String).filter((c) => c && c !== '0'),
    desconto: Math.max(0, Number(n.priceDiscountRate) || 0),
    // só registro para a vitrine (nunca entra no vídeo)
    comissao_pct: Math.round((Number(n.commissionRate) || 0) * 10000) / 100,
    comissao_rs: Number(n.commission) || null,
    vendas: parseInt(n.sales, 10) || 0,
    nota: Number(n.ratingStar) || 0,
  };
}

/**
 * Lê um produto a partir do link. `dep` injeta as partes com rede (testes).
 * Retorna { produto: Produto, avisos: string[], origem: 'api'|'pagina'|'api+pagina', coleta, video }.
 */
export async function lerProduto(link, { pasta, cfgLink, pastaCache, aoLinha = () => {}, dep = {} } = {}) {
  const resolver = dep.resolverLink ?? resolverLink;
  const api = dep.lerDaApi ?? lerDaApi;
  const coletar = dep.coletarPagina ?? coletarPagina;
  const gerarLink = dep.gerarLinkCurto ?? gerarLinkCurto;
  const baixar = dep.baixarArquivo ?? baixarArquivo;
  const baixarVid = dep.baixarVideo ?? baixarVideo;
  const comChave = dep.temShopee ?? temShopee;
  const avisos = [];

  const r = await resolver(link);
  if (r.afiliado) avisos.push(AVISOS.link_de_outro);
  let dados = null;
  if (comChave()) {
    try { dados = await api(r.itemId); } catch (e) { avisos.push(`API de afiliados: ${e.message}`); }
  }
  if (!dados) avisos.push(AVISOS.sem_comissao);
  const shopId = dados?.shopId || r.shopId;

  // página do produto: fotos + vídeo do vendedor (se a fonte "anuncio" estiver ligada)
  let coleta = { ok: false, motivo: 'desligada', mensagem: AVISOS.envie_video };
  if (cfgLink.fontes.anuncio) {
    coleta = await coletar({ itemId: r.itemId, shopId, cfgLink, pastaCache, aoLinha });
    if (!coleta.ok) avisos.push(coleta.mensagem);
  } else {
    avisos.push(AVISOS.envie_video);
  }
  const midia = coleta.ok ? coleta.midia : { nome: null, fotos: [], videos: [] };
  const nome = dados?.nome || midia.nome || '';
  if (!nome) throw new Error(`não consegui ler o produto ${r.itemId}: a API não o devolve e a página não abriu (${coleta.mensagem}) — envie as fotos e os vídeos manualmente`);

  // fotos: as da página (todas) ou a da API
  const fotos = [];
  const urls = midia.fotos.length ? midia.fotos : [dados?.imagem].filter(Boolean);
  for (const [i, u] of urls.entries()) {
    try { fotos.push(await baixar(u, path.join(pasta, 'fotos', `foto${i + 1}.jpg`))); } catch (e) { avisos.push(`foto ${i + 1}: ${e.message}`); }
  }
  // vídeo do vendedor (o 1º; HLS pelo ffmpeg, conferido no ffprobe)
  let video = null;
  if (midia.videos.length) {
    const v = midia.videos[0];
    try {
      video = await baixarVid(v.url, path.join(pasta, 'videos', 'anuncio.mp4'), { duracaoEsperada: v.duracao });
    } catch (e) { avisos.push(`vídeo do vendedor: ${e.message}`); }
  }

  // MEU link de afiliado, sempre do link limpo
  let meuLink = linkLimpo({ shopId, itemId: r.itemId });
  try {
    if (!comChave()) throw new Error('sem chave');
    meuLink = await gerarLink(linkLimpo({ shopId, itemId: r.itemId }), ['porlink']);
  } catch {
    avisos.push(AVISOS.sem_link);
  }

  const produto = criarProduto({
    itemId: r.itemId, shopId, nome, categoria: dados?.categorias?.[0] ?? null,
    nicho: nichoDaCategoria(dados?.categorias ?? []), fotos, videoVendedor: video?.arquivo ?? null,
    desconto: dados?.desconto ?? null, link: meuLink, loja: dados?.loja ?? null, loja_tipo: dados?.loja_tipo ?? null, preco: dados?.preco ?? null,
    comissao_pct: dados?.comissao_pct ?? null, comissao_rs: dados?.comissao_rs ?? null, vendas: dados?.vendas ?? null, nota: dados?.nota ?? null,
  });
  const origem = dados && coleta.ok ? 'api+pagina' : dados ? 'api' : 'pagina';
  return { produto, avisos, origem, coleta, video, tipoLink: r.tipo, linkAfiliadoColado: !!r.afiliado };
}
