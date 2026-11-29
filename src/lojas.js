// LOJAS OFICIAIS (v2, Fase 2): a mineração parte das lojas, não de palavras-chave.
// Lista de lojas (shopOfferV2, shopType [1] = oficial — OBRIGATÓRIO, sortType 2 = maior comissão),
// guardada em dados/lojas_oficiais.json e refeita 1x por semana (mineracao.lojas.atualizar_dias).
// Os produtos de cada loja vêm do catálogo completo (src/catalogo.js).
import { lerDados, gravarDados, esperar } from './dados.js';
import { buscarLojas } from './shopee.js';

export const ARQ_LOJAS = 'lojas_oficiais.json';
const TIPOS = [1]; // regra fixa: só loja oficial

const diasDesde = (iso) => (Date.now() - new Date(iso).getTime()) / 86400000;

/** Lista guardada (sem chamar a API). */
export const lojasGuardadas = () => lerDados(ARQ_LOJAS, { lojas: [] }).lojas ?? [];

/**
 * Lista de lojas oficiais (cache semanal). forcar = true refaz agora.
 * Retorna { atualizado_em, lojas: [...], falhas: [texto], do_cache }.
 */
export async function listarLojasOficiais({ cfg, forcar = false, aoLinha = () => {} }) {
  const l = cfg.mineracao.lojas;
  const cache = lerDados(ARQ_LOJAS, null);
  if (!forcar && cache?.lojas?.length && diasDesde(cache.atualizado_em) < l.atualizar_dias) {
    return { ...cache, falhas: [], do_cache: true };
  }
  const porId = new Map();
  const falhas = [];
  for (let pagina = 1; pagina <= l.paginas_lista; pagina++) {
    aoLinha(`Lojas oficiais: página ${pagina}/${l.paginas_lista}…`);
    try {
      const r = await buscarLojas({ tipos: TIPOS, sortType: 2, pagina, limite: 50, tentativas: 4 });
      for (const loja of r.lojas) if (loja.tipo === 'oficial') porId.set(loja.loja_id, loja);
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
  // loja que saiu da lista (campanha de comissão acabou) sai do rodízio; o catálogo dela fica guardado
  const lojas = [...porId.values()].sort((a, b) => b.comissao_pct - a.comissao_pct);
  const dados = { atualizado_em: new Date().toISOString(), lojas };
  gravarDados(ARQ_LOJAS, dados);
  return { ...dados, falhas, do_cache: false };
}
