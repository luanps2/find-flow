// LOJAS OFICIAIS (v2, Fase 2): a mineração parte das lojas, não de palavras-chave.
//   1) lista de lojas (shopOfferV2, shopType [1] = oficial, sortType 2 = maior comissão),
//      guardada em dados/lojas_oficiais.json e refeita 1x por semana (mineracao.lojas.atualizar_dias);
//   2) produtos de cada loja (productOfferV2 por shopId), primeiro os com comissão extra
//      do vendedor (isAMSOffer: true). Páginas com "System Error" são puladas.
import { lerDados, gravarDados, esperar } from './dados.js';
import { buscarLojas, buscarOfertas } from './shopee.js';

export const ARQ_LOJAS = 'lojas_oficiais.json';

const diasDesde = (iso) => (Date.now() - new Date(iso).getTime()) / 86400000;

/**
 * Lista de lojas (cache semanal). forcar = true refaz agora.
 * Retorna { atualizado_em, tipos, lojas: [...], falhas: [texto], do_cache }.
 */
export async function listarLojasOficiais({ cfg, forcar = false, aoLinha = () => {} }) {
  const l = cfg.mineracao.lojas;
  const tipos = (l.tipos ?? [1]).map(Number);
  const cache = lerDados(ARQ_LOJAS, null);
  const mesmoFiltro = cache && JSON.stringify(cache.tipos) === JSON.stringify(tipos);
  if (!forcar && mesmoFiltro && cache.lojas?.length && diasDesde(cache.atualizado_em) < l.atualizar_dias) {
    return { ...cache, falhas: [], do_cache: true };
  }
  const porId = new Map();
  const falhas = [];
  for (let pagina = 1; pagina <= l.paginas_lista; pagina++) {
    aoLinha(`Lojas oficiais: página ${pagina}/${l.paginas_lista}…`);
    try {
      const r = await buscarLojas({ tipos, sortType: 2, pagina, limite: 50, tentativas: 4 });
      for (const loja of r.lojas) if (tipos.some((t) => (t === 1 ? loja.tipo === 'oficial' : t === 2 ? loja.tipo === 'indicada' : true))) porId.set(loja.loja_id, loja);
      if (!r.temMais) break;
    } catch (e) {
      falhas.push(`lojas página ${pagina}: ${e.message}`);
    }
    await esperar(l.intervalo_ms);
  }
  if (!porId.size) {
    if (cache?.lojas?.length) return { ...cache, falhas, do_cache: true }; // API fora: usa a lista antiga
    throw new Error(`Não consegui ler a lista de lojas da Shopee (${falhas[0] ?? 'resposta vazia'})`);
  }
  const lojas = [...porId.values()].sort((a, b) => b.comissao_pct - a.comissao_pct);
  const dados = { atualizado_em: new Date().toISOString(), tipos, lojas };
  gravarDados(ARQ_LOJAS, dados);
  return { ...dados, falhas, do_cache: false };
}

/**
 * Produtos de UMA loja: até `paginas` páginas com isAMSOffer: true (comissão extra do vendedor);
 * se vierem poucos (< 10), completa com as páginas normais da loja.
 * Retorna { produtos (sem repetição), falhas: [texto] }.
 */
export async function produtosDaLoja({ lojaId, paginas, intervaloMs = 1500, aoLinha = () => {} }) {
  const porId = new Map();
  const falhas = [];
  const ler = async (ams) => {
    for (let pagina = 1; pagina <= paginas; pagina++) {
      try {
        const r = await buscarOfertas({ lojaId, ams, ordenar: 'relevancia', pagina, limite: 50, tentativas: 4 });
        for (const o of r.ofertas) if (!porId.has(o.item_id)) porId.set(o.item_id, { ...o, ams: !!ams });
        await esperar(intervaloMs);
        if (!r.temMais) break;
      } catch (e) {
        falhas.push(`loja ${lojaId} ${ams ? 'AMS ' : ''}página ${pagina}: ${e.message}`);
        aoLinha(`  loja ${lojaId}: página ${pagina} falhou (${e.message}) — seguindo`);
        await esperar(intervaloMs * 2);
      }
    }
  };
  await ler(true);
  if (porId.size < 10) await ler(null);
  // a busca por shopId devolve só a loja pedida (testado), mas confere
  const produtos = [...porId.values()].filter((o) => !o.loja_id || o.loja_id === String(lojaId));
  return { produtos, falhas };
}
