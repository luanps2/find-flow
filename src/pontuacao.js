// PONTUAÇÃO "OPORTUNIDADE" (v2, Fase 2), de 0 a 100. Pesos em cfg.mineracao.pontuacao_oportunidade.
//   comissão em R$ (escala log; R$ cheio = nota cheia) · extra do vendedor (proporcional) · NOVO · topo da loja ·
//   vendas (0 = cheio) · potencial de vídeo (Claude, 0–10).
//   Multiplicadores: preço fora da faixa, categoria preferida, nota da LOJA baixa. Produto sem nota não perde.
// A comissão e o preço são só para escolher produtos: NUNCA aparecem no vídeo.
import { perguntarClaude } from './claude.js';
import { textoNovo } from './catalogo.js';
import { esperar } from './dados.js';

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
/**
 * A mensagem é de LIMITE DE USO do Claude ("You've hit your 5-hour limit · resets 4am (America/Sao_Paulo)")?
 * Retorna { reset: Date|null } (hora local de volta; se já passou hoje, é amanhã) ou null.
 * Em 2026-12-01 o limite estourou às 03:38 e as 40 chamadas da nota falharam em 65 s — o ranking saiu vazio.
 */
export function limiteDoClaude(mensagem, agora = new Date()) {
  const m = String(mensagem ?? '');
  if (!/hit your [\w\s-]*limit|usage limit|limite de uso|rate[_ -]?limit/i.test(m)) return null;
  const r = m.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!r) return { reset: null };
  let h = Number(r[1]);
  const min = Number(r[2] ?? 0);
  const ap = (r[3] ?? '').toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  const reset = new Date(agora);
  reset.setHours(h, min, 0, 0);
  if (reset <= agora) reset.setDate(reset.getDate() + 1);
  return { reset };
}

const hhmm = (d) => (d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '?');
export const FOLGA_RESET_MS = 2 * 60000;

/**
 * Notas de potencial em lotes. LIMITE DE USO do Claude → para na hora (não gasta os outros lotes); se a volta
 * (reset + 2 min) cabe antes do `prazo` (fim da janela), espera e continua de onde parou (até 2 vezes); senão
 * devolve `limite.ativo = true` e o ranking sai provisório. Resposta inválida continua com 1 nova tentativa.
 * Retorna { notas, falhas, limite: null | { quando, reset, esperou, ativo } }.
 */
export async function notasDePotencial(produtos, cfg, { perguntar = perguntarClaude, aoLinha = () => {}, prazo = null, esperarMs = esperar, agora = () => new Date() } = {}) {
  const tam = Math.max(1, cfg.mineracao.pontuacao_oportunidade.potencial.lote ?? 10);
  const notas = {};
  let limite = null;
  let esperas = 0;
  // true = seguiu (ok ou resposta inválida); false = parou no limite
  const pedir = async (lista) => {
    try {
      Object.assign(notas, lerRespostaPotencial(await perguntar({ cfg, pedido: pedidoPotencial(lista) }), lista.map((o) => o.item_id)));
      return true;
    } catch (e) {
      const msg = String(e.message).split(String.fromCharCode(10))[0];
      const l = limiteDoClaude(msg, agora());
      if (l) {
        limite = { quando: agora(), reset: l.reset, esperou: limite?.esperou ?? false, ativo: true };
        aoLinha(`Nota de potencial: limite de uso do Claude atingido às ${hhmm(limite.quando)}${l.reset ? ` (volta às ${hhmm(l.reset)})` : ''} — parando os pedidos`);
        return false;
      }
      aoLinha(`Nota de potencial: lote de ${lista.length} falhou (${msg})`);
      return true;
    }
  };
  // espera o reset se couber no prazo; true = esperou (dá para tentar de novo)
  const esperarReset = async () => {
    if (!limite?.reset || !prazo || esperas >= 2) return false;
    const volta = limite.reset.getTime() + FOLGA_RESET_MS;
    if (volta >= prazo) {
      aoLinha(`Nota de potencial: o limite só volta às ${hhmm(limite.reset)}, depois do fim da janela — ranking provisório`);
      return false;
    }
    esperas++;
    aoLinha(`Nota de potencial: aguardando o limite do Claude voltar (${hhmm(new Date(volta))})…`);
    await esperarMs(Math.max(0, volta - agora().getTime()));
    limite = { ...limite, esperou: true, ativo: false };
    return true;
  };
  const rodada = async (lista) => {
    for (let i = 0; i < lista.length; i += tam) {
      const ok = await pedir(lista.slice(i, i + tam));
      if (!ok) {
        if (await esperarReset()) { i -= tam; continue; } // de novo o mesmo lote
        return false;
      }
    }
    return true;
  };
  if (await rodada(produtos)) {
    const faltam = produtos.filter((o) => !notas[o.item_id]);
    if (faltam.length) {
      aoLinha(`Nota de potencial: tentando de novo ${faltam.length} produto(s) sem nota válida…`);
      await rodada(faltam);
    }
  }
  return { notas, falhas: produtos.filter((o) => !notas[o.item_id]).length, limite };
}

/**
 * Ranking final: pontua sem potencial, pega os `potencial.quantidade` melhores, pede a nota de potencial ao
 * Claude (1 chamada) e recalcula. Se o Claude falhar, segue sem potencial (avisa em `aviso`).
 * Retorna { ranking (ordenado, com pontuacao, potencial, potencial_motivo, motivo), aviso }.
 */
export async function ranquear(aprovados, cfg, { usarClaude = cfg.mineracao.pontuacao_oportunidade.potencial.ativo, perguntar = perguntarClaude, aoLinha = () => {}, prazo = null, esperarMs = esperar, agora = () => new Date() } = {}) {
  const pre = aprovados.map((o) => ({ ...o, pontuacao: pontuar(o, cfg) })).sort((a, b) => b.pontuacao - a.pontuacao);
  let aviso = null;
  let limiteAtivo = false;
  const n = cfg.mineracao.pontuacao_oportunidade.potencial.quantidade;
  if (usarClaude && pre.length) {
    const topo = variarLojas(pre, n, cfg.mineracao.pontuacao_oportunidade.max_por_loja * 3);
    aoLinha(`Pedindo ao Claude a nota de potencial de vídeo dos ${topo.length} melhores (lotes de ${cfg.mineracao.pontuacao_oportunidade.potencial.lote ?? 10})…`);
    const { notas, falhas, limite } = await notasDePotencial(topo, cfg, { perguntar, aoLinha, prazo, esperarMs, agora });
    limiteAtivo = !!limite?.ativo;
    if (limite?.ativo) {
      aviso = `Limite de uso do Claude atingido às ${hhmm(limite.quando)}${limite.reset ? ` (volta às ${hhmm(limite.reset)})` : ''}: `
        + `ranking PROVISÓRIO, sem a nota de potencial de ${falhas} produto(s). Refaça depois com: node src/calibracao.js --dos-dados`;
      aoLinha(aviso);
    }
    for (const o of topo) {
      const r = notas[o.item_id];
      if (!r) continue;
      o.potencial = r.potencial;
      o.potencial_notas = r.notas;
      o.potencial_motivo = r.motivo;
      o.pontuacao = pontuar(o, cfg, r.potencial);
    }
    if (falhas && !limite?.ativo) {
      aviso = `${falhas} produto(s) ficaram sem nota de potencial válida (mesmo na 2ª tentativa) e ficaram FORA do ranking.`;
      aoLinha(aviso);
    }
    if (limite?.esperou && !limite.ativo) aoLinha('Nota de potencial: o limite do Claude voltou e a nota foi concluída');
  }
  let ranking = pre.sort((a, b) => b.pontuacao - a.pontuacao).map((o) => ({ ...o, motivo: motivoOportunidade(o) }));
  // B2: com a nota do Claude, só fica no ranking final quem tem potencial ≥ mínimo. Sem nota (não avaliado, ou o
  // Claude falhou mesmo na 2ª tentativa) = FORA — nunca entra "sem filtro".
  const minimo = cfg.mineracao.pontuacao_oportunidade.potencial.minimo ?? 0;
  let abaixoPotencial = 0;
  // por LIMITE de uso do Claude, o ranking não esvazia: sai provisório, com quem tem nota avaliado pelo mínimo e
  // quem ficou sem nota mantido (a regra "sem nota = fora" vale só para resposta inválida)
  if (usarClaude && minimo > 0 && limiteAtivo) {
    const antes = ranking.length;
    ranking = ranking.filter((o) => o.potencial == null || o.potencial >= minimo);
    abaixoPotencial = antes - ranking.length;
  } else if (usarClaude && minimo > 0) {
    const antes = ranking.length;
    ranking = ranking.filter((o) => o.potencial != null && o.potencial >= minimo);
    abaixoPotencial = antes - ranking.length;
  }
  return { ranking, aviso, abaixoPotencial, provisorio: limiteAtivo, finalistas: variarLojas(ranking, ranking.length, cfg.mineracao.pontuacao_oportunidade.max_por_loja) };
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
