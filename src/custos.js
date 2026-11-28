// Controle de custo das APIs pagas (imagens e vídeo).
// As APIs não devolvem o valor cobrado: o custo é CALCULADO com o que foi
// efetivamente gerado × a tabela de preços do config.json (custo.precos).
// Registro em dados/custos.json, por dia e por produto.
import { lerDados, gravarDados } from './dados.js';

const ARQ = 'custos.json';
const PRECO_IMAGEM_RESERVA = 0.05; // modelo sem preço na tabela: estimativa conservadora
const PRECO_SEG_RESERVA = 0.1;

export function precoImagem(cfg, { lote = false } = {}) {
  const p = cfg.custo.precos;
  const tabela = p.imagem?.[cfg.imagem_ia.modelo] ?? {};
  const base = tabela[cfg.imagem_ia.tamanho] ?? Object.values(tabela)[0] ?? PRECO_IMAGEM_RESERVA;
  return base * (lote ? p.fator_batch ?? 0.5 : 1);
}

export function precoClipe(cfg, segundos = cfg.video_ia.duracao_seg) {
  const tabela = cfg.custo.precos.video_por_seg?.[cfg.video_ia.modelo] ?? {};
  const porSeg = tabela[cfg.video_ia.resolucao] ?? Object.values(tabela)[0] ?? PRECO_SEG_RESERVA;
  return porSeg * segundos;
}

export const arredondar = (usd) => Math.round(usd * 10000) / 10000;

function lerTudo() {
  return lerDados(ARQ, { dias: {} });
}

/** Registra um gasto. tipo: "imagem" | "video". */
export function registrarCusto({ dia, produto, tipo, quantidade = 1, usd, simulado = false, detalhe = '' }) {
  const t = lerTudo();
  const d = (t.dias[dia] ??= { itens: [] });
  d.itens.push({ hora: new Date().toISOString(), produto, tipo, quantidade, usd: arredondar(usd), simulado: !!simulado, detalhe });
  gravarDados(ARQ, t);
}

/** Total gasto no dia (US$). Os gastos simulados contam à parte. */
export function gastoDoDia(dia, { simulado = false } = {}) {
  const itens = lerTudo().dias[dia]?.itens ?? [];
  return arredondar(itens.filter((i) => !!i.simulado === !!simulado).reduce((s, i) => s + i.usd, 0));
}

/** Resumo do dia: total real, total simulado, por produto e por tipo. */
export function resumoCustos(dia) {
  const itens = lerTudo().dias[dia]?.itens ?? [];
  const porProduto = {};
  for (const i of itens) {
    const p = (porProduto[i.produto] ??= { real: 0, simulado: 0, imagens: 0, clipes: 0 });
    p[i.simulado ? 'simulado' : 'real'] = arredondar(p[i.simulado ? 'simulado' : 'real'] + i.usd);
    if (i.tipo === 'imagem') p.imagens += i.quantidade;
    if (i.tipo === 'video') p.clipes += i.quantidade;
  }
  return {
    dia,
    total_usd: gastoDoDia(dia),
    total_simulado_usd: gastoDoDia(dia, { simulado: true }),
    por_produto: porProduto,
    itens: itens.length,
  };
}

/**
 * Orçamento do dia: antes de cada chamada paga, reserve o valor. Se não couber
 * no limite diário, a chamada NÃO é feita (o produto sai no modo econômico).
 * Em modo simulado o limite vale sobre os gastos simulados (para testar a regra).
 */
export function criarOrcamento({ cfg, dia, simulado = false }) {
  const limite = Number(cfg.custo.limite_diario_usd) || 0; // 0 = sem limite
  let reservado = 0;
  const gasto = () => gastoDoDia(dia, { simulado });
  return {
    limite,
    simulado,
    restante: () => (limite ? Math.max(0, limite - gasto() - reservado) : Infinity),
    /** true se coube (e fica reservado até confirmar/cancelar) */
    reservar(usd) {
      if (limite && gasto() + reservado + usd > limite + 1e-9) return false;
      reservado += usd;
      return true;
    },
    confirmar({ usd, produto, tipo, quantidade = 1, detalhe = '' }) {
      reservado = Math.max(0, reservado - usd);
      registrarCusto({ dia, produto, tipo, quantidade, usd, simulado, detalhe });
    },
    cancelar(usd) {
      reservado = Math.max(0, reservado - usd);
    },
  };
}
