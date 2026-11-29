// OPORTUNIDADES (v2, Fase 2): produtos das lojas oficiais com pouca concorrência.
//   - loja oficial OBRIGATÓRIA (regra fixa);
//   - NOVO = itemId que apareceu no catálogo da loja depois da base (src/catalogo.js) — sinal principal;
//   - topo X% da faixa de itemId da própria loja (catálogo inteiro) — sinal secundário;
//   - filtros: vendas ≤ N (0 permitido), comissão total ≥ X%, nota ≥ 4,5 ou sem nota, categoria bloqueada,
//     título QUEBRADO (só a mesma palavra repetida / vazio — SEO repetido e nome curto de marca passam),
//     produtos já divulgados (histórico) e ignorados no painel.
import { listarLojasOficiais } from './lojas.js';
import { rodadaCatalogo, lerCatalogo, resumoCatalogos } from './catalogo.js';
import { itensRecentes } from './minerar.js';
import { lerDados } from './dados.js';
import { dataLocal } from './log.js';

const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** "título quebrado" (vazio, ou só a mesma palavra repetida sem outra informação) ou null se está ok. */
export function motivoTituloQuebrado(nome) {
  const palavras = semAcento(nome).match(/[a-z0-9]+/g) ?? [];
  if (!palavras.length) return 'título quebrado';
  const distintas = new Set(palavras.filter((p) => p.length >= 2));
  if (distintas.size <= 1) return 'título quebrado';
  return null;
}

/**
 * Posição de cada produto pelo itemId dentro do catálogo INTEIRO da loja (1 = o mais recente).
 * Acrescenta: posicao_loja, total_loja, topo_pct (ex.: 4 = "top 4% mais recentes"), topo (≤ topo_pct do config).
 */
export function marcarPosicoes(produtos, idsDaLoja, cfg) {
  const ordenados = [...new Set(idsDaLoja.map(String))].sort((a, b) => (BigInt(b) > BigInt(a) ? 1 : BigInt(b) < BigInt(a) ? -1 : 0));
  const pos = new Map(ordenados.map((id, i) => [id, i + 1]));
  const total = ordenados.length || 1;
  return produtos.map((o) => {
    const p = pos.get(String(o.item_id)) ?? total;
    const topo = Math.max(1, Math.ceil((p / total) * 100));
    return { ...o, posicao_loja: p, total_loja: total, topo_pct: topo, topo: topo <= cfg.mineracao.oportunidade.topo_pct };
  });
}

/** Itens ignorados no painel ("Ignorar" = nunca mais aparece). */
export const ignorados = () => new Set(lerDados('ignorados.json', { itens: [] }).itens.map((x) => String(x.item_id ?? x)));

/** Aplica os filtros. Retorna { aprovados, motivos: { motivo: quantidade }, exemplos: { motivo: [título] } }. */
export function filtrarOportunidades(produtos, cfg, { jaDivulgados = new Set(), ignorar = new Set() } = {}) {
  const op = cfg.mineracao.oportunidade;
  const bloqueadas = new Set((op.categorias_bloqueadas ?? []).map(String));
  const motivos = {};
  const exemplos = {};
  const aprovados = [];
  for (const o of produtos) {
    let motivo = null;
    if (o.loja_tipo !== 'oficial') motivo = 'não é loja oficial';
    else if (jaDivulgados.has(o.item_id)) motivo = 'já divulgado';
    else if (ignorar.has(o.item_id)) motivo = 'ignorado no painel';
    else if (o.vendas > op.vendas_maximas) motivo = `mais de ${op.vendas_maximas} vendas`;
    else if (o.comissao_pct < op.comissao_minima_total_pct) motivo = `comissão abaixo de ${op.comissao_minima_total_pct}%`;
    else if (o.nota > 0 && o.nota < op.nota_minima) motivo = `nota abaixo de ${op.nota_minima}`;
    else if (bloqueadas.has(String(o.categoria))) motivo = 'categoria bloqueada';
    else motivo = motivoTituloQuebrado(o.nome);
    if (motivo) {
      motivos[motivo] = (motivos[motivo] ?? 0) + 1;
      if ((exemplos[motivo] ??= []).length < 5) exemplos[motivo].push(o.nome);
    } else aprovados.push(o);
  }
  return { aprovados, motivos, exemplos };
}

/**
 * Rodada completa: lista de lojas → rodada do catálogo (rodízio, leitura completa) → posição na loja → filtros.
 * Retorna { lista, rodada, lidos, aprovados, motivos, exemplos, falhas }.
 */
export async function coletarOportunidades({ cfg, dia = dataLocal(), forcarLojas = false, soComBase = false, aoLinha = () => {} }) {
  const lista = await listarLojasOficiais({ cfg, forcar: forcarLojas, aoLinha });
  // soComBase: relê só as lojas que já têm base completa (para detectar NOVOS logo, sem esperar o rodízio)
  const resumo = soComBase ? resumoCatalogos() : null;
  const lojasRodada = soComBase ? lista.lojas.filter((l) => resumo[l.loja_id]?.base_completa) : lista.lojas;
  const rodada = await rodadaCatalogo({ cfg, lojas: lojasRodada, dia, aoLinha });
  const maxDias = cfg.mineracao.catalogo.novo_max_dias;
  // posição de cada produto no catálogo inteiro da própria loja
  const porLoja = {};
  for (const o of rodada.produtos) (porLoja[o.loja_info.loja_id] ??= []).push(o);
  const marcados = Object.entries(porLoja).flatMap(([lojaId, lista]) => {
    const ids = Object.keys(lerCatalogo(lojaId).itens);
    return marcarPosicoes(lista, ids, cfg).map((o) => ({
      ...o,
      novo_dias: o.novo_dias != null && o.novo_dias <= maxDias ? o.novo_dias : null,
    }));
  });
  const { aprovados, motivos, exemplos } = filtrarOportunidades(marcados, cfg, {
    jaDivulgados: itensRecentes(dia, 3650), // "nunca repetir": todo o histórico guardado
    ignorar: ignorados(),
  });
  return {
    lista: { atualizado_em: lista.atualizado_em, total: lista.lojas.length, do_cache: lista.do_cache },
    rodada: { lojas: rodada.lojas, minutos: rodada.minutos, novos: rodada.novos.length },
    lidos: rodada.produtos.length, aprovados, motivos, exemplos,
    falhas: [...lista.falhas, ...rodada.falhas],
  };
}
