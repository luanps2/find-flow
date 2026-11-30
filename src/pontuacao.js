// PONTUAÇÃO "OPORTUNIDADE" (v2, Fase 2), de 0 a 100. Pesos em cfg.mineracao.pontuacao_oportunidade.
//   comissão em R$ (escala log; R$ cheio = nota cheia) · extra do vendedor (proporcional) · NOVO · topo da loja ·
//   vendas (0 = cheio) · potencial de vídeo (Claude, 0–10).
//   Multiplicadores: preço fora da faixa, categoria preferida, nota da LOJA baixa. Produto sem nota não perde.
// A comissão e o preço são só para escolher produtos: NUNCA aparecem no vídeo.
import { perguntarClaude } from './claude.js';
import { textoNovo } from './catalogo.js';

const lim = (x) => Math.max(0, Math.min(1, x));
const reais = (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`;
const pct = (v) => `${String(Math.round(v * 10) / 10).replace('.', ',')}%`;

/** Partes da pontuação (cada uma já multiplicada pelo peso). potencial: 0–10 ou null (ainda não avaliado). */
export function partesPontuacao(o, cfg, potencial = null) {
  const p = cfg.mineracao.pontuacao_oportunidade;
  const op = cfg.mineracao.oportunidade;
  const partes = {
    comissao: p.pesos.comissao_rs * lim(Math.log1p(o.comissao_rs || 0) / Math.log1p(p.comissao_rs_cheia)),
    extra: p.pesos.extra_vendedor * lim((o.comissao_vendedor_pct || 0) / p.extra_pct_cheio),
    novo: o.novo_dias != null ? p.pesos.novo : 0,
    topo: o.topo ? p.pesos.topo_loja : 0,
    vendas: p.pesos.vendas * lim(1 - (o.vendas || 0) / Math.max(1, op.vendas_maximas)),
    potencial: potencial == null ? 0 : p.pesos.potencial * lim(potencial / 10),
  };
  let mult = 1;
  const [min, max] = [p.faixa_preco.min, p.faixa_preco.max];
  if (o.preco < min || o.preco > max) mult *= p.faixa_preco.fora;
  const preferidas = (op.categorias_preferidas ?? []).map(String);
  if ([o.categoria, ...(o.categorias ?? [])].some((c) => preferidas.includes(String(c)))) mult *= p.categoria_preferida;
  const notaLoja = o.loja_info?.nota ?? 0;
  if (notaLoja > 0 && notaLoja < p.nota_loja.minima) mult *= p.nota_loja.fator;
  return { partes, mult };
}

/** Pontuação 0–100 (arredondada). */
export function pontuar(o, cfg, potencial = null) {
  const { partes, mult } = partesPontuacao(o, cfg, potencial);
  return Math.min(100, Math.round(Object.values(partes).reduce((a, b) => a + b, 0) * mult));
}

/** Motivo do card: "Loja oficial · NOVO há 2 dias · 0 vendas · R$ 89,90 · 33% = R$ 29,67 (+30% extra) · potencial 8/10". */
export function motivoOportunidade(o) {
  return [
    'Loja oficial',
    textoNovo(o.novo_dias) && `${textoNovo(o.novo_dias)}${o.novo_origem ? ` (${o.novo_origem})` : ''}`,
    o.novo_dias == null && o.topo ? `top ${o.topo_pct}% mais recentes da loja` : null,
    o.vendas === 0 ? '0 vendas' : `${o.vendas} venda${o.vendas === 1 ? '' : 's'}`,
    reais(o.preco),
    `${pct(o.comissao_pct)} = ${reais(o.comissao_rs)}${o.comissao_vendedor_pct ? ` (+${pct(o.comissao_vendedor_pct)} extra)` : ''}`,
    o.potencial != null ? `potencial ${o.potencial}/10` : null,
  ].filter(Boolean).join(' · ');
}

export const CRITERIO_POTENCIAL = [
  'fácil de demonstrar em vídeo curto (o uso aparece em 3 segundos)',
  'resolve um problema claro do dia a dia',
  'compra por impulso (preço/uso que não pede muita pesquisa)',
  'apelo visual (bonito, curioso ou satisfatório de ver)',
];

/** Texto do pedido ao Claude (lista numerada; resposta só JSON). */
export function pedidoPotencial(produtos) {
  const lista = produtos.map((o, i) => `${i + 1}. [${o.item_id}] ${o.nome.slice(0, 140)} (loja: ${o.loja})`).join('\n');
  return [
    'Você avalia produtos para vídeos curtos de afiliado (Shopee Vídeo / TikTok, 12–15 s, vertical).',
    'Para cada produto, dê uma nota de 0 a 10 em cada critério:',
    ...CRITERIO_POTENCIAL.map((c, i) => `  ${['d', 'p', 'i', 'v'][i]} = ${c}`),
    'e um motivo curto em português (até 12 palavras). Use só o nome do produto; não invente características.',
    'Responda APENAS com JSON, sem texto antes ou depois, neste formato:',
    '[{"id":"<itemId>","d":8,"p":7,"i":9,"v":6,"motivo":"..."}]',
    '',
    'Produtos:',
    lista,
  ].join('\n');
}

/**
 * Lê a resposta do Claude → { itemId: { potencial (média 0–10, 1 casa), notas, motivo } }.
 * Tolerante: lê objeto por objeto (um objeto quebrado não derruba os outros) e valida id e notas.
 * ids: se informado, só aceita esses itemIds.
 */
export function lerRespostaPotencial(texto, ids = null) {
  const out = {};
  const aceitos = ids ? new Set(ids.map(String)) : null;
  for (const bruto of String(texto ?? '').match(/\{[^{}]*\}/g) ?? []) {
    let r;
    try { r = JSON.parse(bruto); } catch { continue; }
    const id = String(r.id ?? '');
    if (!id || (aceitos && !aceitos.has(id))) continue;
    const notas = ['d', 'p', 'i', 'v'].map((k) => Number(r[k]));
    if (notas.some((n) => !Number.isFinite(n) || n < 0 || n > 10)) continue; // nota faltando ou fora de 0–10
    out[id] = {
      potencial: Math.round((notas.reduce((a, b) => a + b, 0) / 4) * 10) / 10,
      notas: { demonstrar: notas[0], problema: notas[1], impulso: notas[2], visual: notas[3] },
      motivo: String(r.motivo ?? '').slice(0, 120),
    };
  }
  return out;
}

/**
 * Notas de potencial em LOTES (cfg …potencial.lote, padrão 10): cada lote é 1 chamada; os produtos que vierem sem
 * nota válida ganham 1 nova tentativa (todos juntos). Quem continuar sem nota fica sem potencial (e fora do ranking).
 * Retorna { notas: { itemId: … }, falhas: n }.
 */
export async function notasDePotencial(produtos, cfg, { perguntar = perguntarClaude, aoLinha = () => {} } = {}) {
  const tam = Math.max(1, cfg.mineracao.pontuacao_oportunidade.potencial.lote ?? 10);
  const notas = {};
  const pedir = async (lista) => {
    try {
      Object.assign(notas, lerRespostaPotencial(await perguntar({ cfg, pedido: pedidoPotencial(lista) }), lista.map((o) => o.item_id)));
    } catch (e) {
      aoLinha(`Nota de potencial: lote de ${lista.length} falhou (${String(e.message).split(String.fromCharCode(10))[0]})`);
    }
  };
  for (let i = 0; i < produtos.length; i += tam) await pedir(produtos.slice(i, i + tam));
  const faltam = produtos.filter((o) => !notas[o.item_id]);
  if (faltam.length) {
    aoLinha(`Nota de potencial: tentando de novo ${faltam.length} produto(s) sem nota válida…`);
    for (let i = 0; i < faltam.length; i += tam) await pedir(faltam.slice(i, i + tam));
  }
  return { notas, falhas: produtos.filter((o) => !notas[o.item_id]).length };
}

/**
 * Ranking final: pontua sem potencial, pega os `potencial.quantidade` melhores, pede a nota de potencial ao
 * Claude (1 chamada) e recalcula. Se o Claude falhar, segue sem potencial (avisa em `aviso`).
 * Retorna { ranking (ordenado, com pontuacao, potencial, potencial_motivo, motivo), aviso }.
 */
export async function ranquear(aprovados, cfg, { usarClaude = cfg.mineracao.pontuacao_oportunidade.potencial.ativo, perguntar = perguntarClaude, aoLinha = () => {} } = {}) {
  const pre = aprovados.map((o) => ({ ...o, pontuacao: pontuar(o, cfg) })).sort((a, b) => b.pontuacao - a.pontuacao);
  let aviso = null;
  const n = cfg.mineracao.pontuacao_oportunidade.potencial.quantidade;
  if (usarClaude && pre.length) {
    const topo = variarLojas(pre, n, cfg.mineracao.pontuacao_oportunidade.max_por_loja * 3);
    aoLinha(`Pedindo ao Claude a nota de potencial de vídeo dos ${topo.length} melhores (lotes de ${cfg.mineracao.pontuacao_oportunidade.potencial.lote ?? 10})…`);
    const { notas, falhas } = await notasDePotencial(topo, cfg, { perguntar, aoLinha });
    for (const o of topo) {
      const r = notas[o.item_id];
      if (!r) continue;
      o.potencial = r.potencial;
      o.potencial_notas = r.notas;
      o.potencial_motivo = r.motivo;
      o.pontuacao = pontuar(o, cfg, r.potencial);
    }
    if (falhas) {
      aviso = `${falhas} produto(s) ficaram sem nota de potencial válida (mesmo na 2ª tentativa) e ficaram FORA do ranking.`;
      aoLinha(aviso);
    }
  }
  let ranking = pre.sort((a, b) => b.pontuacao - a.pontuacao).map((o) => ({ ...o, motivo: motivoOportunidade(o) }));
  // B2: com a nota do Claude, só fica no ranking final quem tem potencial ≥ mínimo. Sem nota (não avaliado, ou o
  // Claude falhou mesmo na 2ª tentativa) = FORA — nunca entra "sem filtro".
  const minimo = cfg.mineracao.pontuacao_oportunidade.potencial.minimo ?? 0;
  let abaixoPotencial = 0;
  if (usarClaude && minimo > 0) {
    const antes = ranking.length;
    ranking = ranking.filter((o) => o.potencial != null && o.potencial >= minimo);
    abaixoPotencial = antes - ranking.length;
  }
  return { ranking, aviso, abaixoPotencial, finalistas: variarLojas(ranking, ranking.length, cfg.mineracao.pontuacao_oportunidade.max_por_loja) };
}

/** Os `n` primeiros da lista (já ordenada) com no máximo `porLoja` produtos de cada loja. */
export function variarLojas(lista, n, porLoja) {
  const usados = {};
  const out = [];
  for (const o of lista) {
    if (out.length >= n) break;
    const k = o.loja_id ?? o.loja;
    if ((usados[k] ?? 0) >= porLoja) continue;
    usados[k] = (usados[k] ?? 0) + 1;
    out.push(o);
  }
  return out;
}
