// LINKS da Shopee (fase L1): extrair do texto colado (lote), classificar (curto, completo, afiliado) e resolver o
// redirecionamento dos links curtos até o itemId/shopId. Nunca reaproveita o link colado como link de afiliado:
// ele pode ser de outro afiliado (a comissão iria para ele) — ver fonte-shopee.js (linkLimpo + gerarLinkCurto).

const DOMINIOS_CURTOS = /^(s\.shopee\.com\.br|br\.shp\.ee|shope\.ee|shp\.ee|s\.shopee\.com)$/i;
const DOMINIO_SHOPEE = /(^|\.)shopee\.com\.br$/i;
// parâmetros de rastreio de afiliado (do link colado; servem só para avisar que era link de outra pessoa)
const PARAMS_AFILIADO = /(^|[?&])(utm_source=an_|af_siteid|af_sub|smtt|mmp_pid|uls_trackid|utm_medium=affiliates|sp_atk|xptdk)/i;

/** Links da Shopee num texto (um ou vários, em qualquer posição), sem repetidos e na ordem. */
export function extrairLinks(texto) {
  const achados = String(texto ?? '').match(/https?:\/\/[^\s"'<>]+/gi) ?? [];
  const vistos = new Set();
  const out = [];
  for (let u of achados) {
    u = u.replace(/[),.;!?]+$/, '');
    let host;
    try { host = new URL(u).hostname; } catch { continue; }
    if (!DOMINIOS_CURTOS.test(host) && !DOMINIO_SHOPEE.test(host)) continue;
    if (vistos.has(u)) continue;
    vistos.add(u);
    out.push(u);
  }
  return out;
}

/** itemId/shopId de uma URL da Shopee (formatos -i.SHOP.ITEM e /product/SHOP/ITEM, também dentro de redir=). */
export function idsDaUrl(url) {
  let s = String(url ?? '');
  for (let i = 0; i < 3; i++) { try { s = decodeURIComponent(s); } catch { break; } }
  const m = s.match(/-i\.(\d+)\.(\d+)/) ?? s.match(/\/product\/(\d+)\/(\d+)/) ?? s.match(/[?&]shopid=(\d+)[^#]*?[?&]itemid=(\d+)/i)
    // o link curto de afiliado resolve para /opaanlp/LOJA/ITEM (medido em 2026-12-02); qualquer /prefixo/LOJA/ITEM serve
    ?? s.match(/shopee\.com\.br\/[a-z_-]+\/(\d{4,})\/(\d{6,})(?=[/?#]|$)/i);
  return m ? { shopId: m[1], itemId: m[2] } : null;
}

/** { tipo: 'curto' | 'completo', afiliado: bool, itemId, shopId } — sem rede (o curto só se resolve em resolverLink). */
export function classificarLink(url) {
  let u;
  try { u = new URL(url); } catch { return { tipo: 'invalido', afiliado: false, itemId: null, shopId: null }; }
  if (DOMINIOS_CURTOS.test(u.hostname)) return { tipo: 'curto', afiliado: false, itemId: null, shopId: null };
  if (!DOMINIO_SHOPEE.test(u.hostname)) return { tipo: 'invalido', afiliado: false, itemId: null, shopId: null };
  const ids = idsDaUrl(url);
  return { tipo: ids ? 'completo' : 'invalido', afiliado: PARAMS_AFILIADO.test(u.search), itemId: ids?.itemId ?? null, shopId: ids?.shopId ?? null };
}

/** URL limpa do produto (sem rastreio de ninguém) — é dela que sai o MEU link de afiliado. */
export const linkLimpo = ({ shopId, itemId }) => `https://shopee.com.br/product/${shopId}/${itemId}`;

/**
 * Resolve o link (segue os redirecionamentos dos curtos, sem abrir navegador) → { tipo, afiliado, itemId, shopId, final }.
 * Erro claro quando não dá para achar o produto. `buscar` = fetch (injetável nos testes).
 */
export async function resolverLink(url, { buscar = fetch, saltos = 6 } = {}) {
  const c = classificarLink(url);
  if (c.tipo === 'invalido') throw new Error(`link não é de um produto da Shopee: ${url}`);
  if (c.tipo === 'completo') return { ...c, final: url };
  let atual = url;
  for (let i = 0; i < saltos; i++) {
    const r = await buscar(atual, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0' } });
    const destino = r.headers?.get?.('location');
    if (!destino) break;
    atual = new URL(destino, atual).toString();
    const ids = idsDaUrl(atual);
    if (ids) {
      let busca = '';
      try { busca = new URL(atual).search; } catch { /* */ }
      // link curto de afiliado: o destino traz o rastreio de quem gerou
      return { tipo: 'curto', afiliado: PARAMS_AFILIADO.test(busca) || PARAMS_AFILIADO.test(decodeURIComponent(atual)), itemId: ids.itemId, shopId: ids.shopId, final: atual };
    }
  }
  throw new Error(`não consegui achar o produto no link curto (${url}) — abra no navegador, copie o link completo e cole de novo`);
}
