// FEEDS OFICIAIS da Shopee Affiliate (listItemFeeds / getItemFeedData), v2 Fase 2.
//   - nomes das categorias: global_category1-3 + global_catid1-3 → dados/categorias.json
//     (os ids batem com os productCatIds do productOfferV2: nível 1 → 3);
//   - fonte EXTRA de NOVOS: linhas NEW do feed DELTA cuja loja (shopId do product_link) está na lista de lojas
//     oficiais e cujo itemId é maior que o maior da base daquela loja. O NEW do delta sozinho NÃO é lançamento
//     (medido em 2026-11-28: só ~1 em 5 tem itemId recente) — por isso o filtro pela base.
//     Cada candidato é completado pela API (productOfferV2 itemId: comissão, vendas, tipo de loja).
// Colunas do feed: itemid, title, price, sale_price, item_rating, shop_name, shop_rating, product_link,
// global_category1-3, global_catid1-3, image_link, image_link_3. Não trazem tipo de loja, vendas nem comissão.
import { consultar, buscarOfertas } from './shopee.js';
import { lerDados, gravarDados, esperar } from './dados.js';
import { lerCatalogo, gravarCatalogo } from './catalogo.js';
import { dataLocal } from './log.js';

export const ARQ_CATEGORIAS = 'categorias.json';
const ARQ_FEEDS = 'feeds.json'; // quais deltas já foram lidos

/** Feeds disponíveis: [{ id, referencia, nome, total, data, modo }]. */
export async function listarFeeds(modo = 'DELTA') {
  const d = await consultar(`{ listItemFeeds(feedMode: ${modo === 'FULL' ? 'FULL' : 'DELTA'}) { feeds { datafeedId referenceId datafeedName totalCount date feedMode } } }`, { tentativas: 4 });
  return (d?.listItemFeeds?.feeds ?? []).map((f) => ({ id: f.datafeedId, referencia: f.referenceId, nome: f.datafeedName, total: Number(f.totalCount) || 0, data: f.date, modo: f.feedMode }));
}

/** Uma página do feed: { linhas: [{ tipo, c (colunas) }], temMais }. */
export async function lerPaginaFeed(id, offset, limite = 500) {
  const d = await consultar(`{ getItemFeedData(datafeedId: ${JSON.stringify(id)}, offset: ${offset}, limit: ${limite}) { rows { columns updateType } pageInfo { hasMore } } }`, { tentativas: 4 });
  const r = d?.getItemFeedData ?? {};
  return {
    linhas: (r.rows ?? []).map((x) => {
      try { return { tipo: x.updateType ?? null, c: JSON.parse(x.columns) }; } catch { return null; }
    }).filter(Boolean),
    temMais: !!r.pageInfo?.hasMore,
  };
}

/** shopId a partir do product_link do feed (https://shopee.com.br/product/<shopId>/<itemId>). */
export const lojaDoLink = (link) => (String(link ?? '').match(/product\/(\d+)\/(\d+)/) ?? [])[1] ?? null;

/** Junta as categorias de uma linha do feed ao mapa { id: { nome, nivel, pai } }. */
export function juntarCategorias(mapa, c) {
  let pai = null;
  for (const n of [1, 2, 3]) {
    const id = c[`global_catid${n}`];
    const nome = c[`global_category${n}`];
    if (!id || !nome) break;
    mapa[id] ??= { nome, nivel: n, pai };
    pai = id;
  }
  return mapa;
}

/** Mapa de categorias guardado ({ atualizado_em, categorias }). */
export const categoriasGuardadas = () => lerDados(ARQ_CATEGORIAS, { atualizado_em: null, categorias: {} });

/** "Home & Living › Party Supplies" (nome com os pais), ou o próprio id se não conhecido. */
export function nomeCategoria(id, mapa = categoriasGuardadas().categorias) {
  const partes = [];
  let atual = mapa[String(id)];
  while (atual && partes.length < 3) {
    partes.unshift(atual.nome);
    atual = atual.pai ? mapa[atual.pai] : null;
  }
  return partes.length ? partes.join(' › ') : String(id);
}

/**
 * Lê o(s) DELTA(s) do dia: categorias (sempre) + candidatos a NOVO (só lojas da lista, itemId acima da base).
 * Cada delta é lido uma vez por dia (dados/feeds.json). `prazo` = timestamp ms para parar.
 * Retorna { linhas, novos: [oferta com novo_origem 'feed'], candidatos, categorias, falhas, feeds }.
 */
export async function lerDeltaDoDia({ cfg, lojas, dia = dataLocal(), prazo = Infinity, forcar = false, aoLinha = () => {} }) {
  const f = cfg.mineracao.feeds;
  const out = { linhas: 0, novos: [], candidatos: 0, categorias: 0, falhas: [], feeds: [] };
  const lidos = lerDados(ARQ_FEEDS, { deltas: {} });
  const naLista = new Map(lojas.map((l) => [String(l.loja_id), l]));
  const mapa = categoriasGuardadas().categorias;
  const cats = new Map(); // cache dos catálogos durante a leitura
  const catDe = (id) => (cats.has(id) ? cats.get(id) : cats.set(id, lerCatalogo(id)).get(id));
  const antes = Object.keys(mapa).length;
  let feeds;
  try {
    feeds = (await listarFeeds('DELTA')).filter((x) => !f.nomes?.length || f.nomes.some((n) => x.nome.includes(n)));
  } catch (e) {
    out.falhas.push(`lista de feeds: ${e.message}`);
    return out;
  }
  for (const feed of feeds) {
    if (!forcar && lidos.deltas[feed.id]) {
      aoLinha(`Feed ${feed.nome} (${feed.data}): já lido hoje.`);
      continue;
    }
    aoLinha(`Feed DELTA ${feed.nome} (${feed.data}): ${feed.total} linhas…`);
    const candidatos = [];
    let completo = true;
    for (let offset = 0; offset < feed.total; offset += f.limite_pagina) {
      if (Date.now() > prazo) {
        completo = false;
        aoLinha('  tempo esgotado — o resto do feed fica para a próxima noite');
        break;
      }
      let pg;
      try {
        pg = await lerPaginaFeed(feed.id, offset, f.limite_pagina);
      } catch (e) {
        out.falhas.push(`feed ${feed.nome} offset ${offset}: ${e.message}`);
        await esperar(f.intervalo_ms * 2);
        continue;
      }
      for (const { tipo, c } of pg.linhas) {
        out.linhas++;
        juntarCategorias(mapa, c);
        if (tipo !== 'NEW') continue;
        const lojaId = lojaDoLink(c.product_link);
        if (!lojaId || !naLista.has(lojaId)) continue;
        const cat = catDe(lojaId);
        const id = String(c.itemid);
        if (!cat.base_completa || cat.itens[id] || BigInt(id) <= BigInt(cat.maior_id_base || '0')) continue;
        candidatos.push({ lojaId, id, imagens: [c.image_link, c.image_link_2, c.image_link_3, c.image_link_4].filter(Boolean) });
      }
      if (!pg.temMais) break;
      await esperar(f.intervalo_ms);
    }
    out.candidatos += candidatos.length;
    // completa cada candidato pela API (comissão, vendas, tipo de loja) e registra como NOVO · feed
    for (const { lojaId, id, imagens } of candidatos.slice(0, f.max_consultas)) {
      if (Date.now() > prazo) break;
      try {
        const r = await buscarOfertas({ itemId: id, ordenar: 'relevancia', limite: 1, tentativas: 3 });
        const o = r.ofertas[0];
        const cat = lerCatalogo(lojaId, naLista.get(lojaId).nome);
        if (o && !cat.itens[id]) {
          cat.itens[id] = { visto: dia, novo: dia, origem: 'feed' };
          cat.novos[id] = { ...o, novo_em: dia, novo_origem: 'feed', imagens_feed: imagens };
          gravarCatalogo(cat);
          out.novos.push({ ...cat.novos[id], loja_info: naLista.get(lojaId) });
        }
      } catch (e) {
        out.falhas.push(`feed item ${id}: ${e.message}`);
      }
      await esperar(f.intervalo_ms);
    }
    if (completo) lidos.deltas[feed.id] = new Date().toISOString();
    out.feeds.push({ nome: feed.nome, data: feed.data, total: feed.total, completo, candidatos: candidatos.length });
    aoLinha(`  ${candidatos.length} candidato(s) a NOVO nas lojas da lista`);
  }
  // guarda só os deltas dos últimos 14 dias
  for (const [id, quando] of Object.entries(lidos.deltas)) if (Date.now() - new Date(quando) > 14 * 86400000) delete lidos.deltas[id];
  gravarDados(ARQ_FEEDS, lidos);
  gravarDados(ARQ_CATEGORIAS, { atualizado_em: new Date().toISOString(), categorias: mapa });
  out.categorias = Object.keys(mapa).length - antes;
  return out;
}
