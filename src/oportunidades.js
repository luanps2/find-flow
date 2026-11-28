// OPORTUNIDADES (v2, Fase 2): produtos das lojas oficiais com pouca concorrência.
//   - posição do itemId DENTRO da loja: os itemIds mais altos da loja são os anúncios mais
//     recentes dela → "lançamento" = topo X% da loja + poucas vendas;
//   - filtros: tipo de loja, vendas ≤ N (0 permitido), comissão total ≥ X%, nota ≥ 4,5 ou sem nota,
//     título repetitivo/curto ("lixo") e produtos já divulgados (histórico).
// A PONTUAÇÃO ainda não existe aqui: ela só é construída depois da calibração conferida.
import { listarLojasOficiais, produtosDaLoja } from './lojas.js';
import { itensRecentes } from './minerar.js';
import { dataLocal } from './log.js';

const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Motivo para descartar o título ("título curto" / "título repetitivo") ou null se está ok. */
export function motivoTituloLixo(nome) {
  const t = String(nome ?? '').trim();
  const palavras = semAcento(t).match(/[a-z0-9]+/g) ?? [];
  const significativas = palavras.filter((p) => p.length >= 3);
  if (t.length < 15 || significativas.length < 3) return 'título curto';
  const contagem = {};
  for (const p of significativas) contagem[p] = (contagem[p] ?? 0) + 1;
  if (Object.entries(contagem).some(([p, n]) => p.length >= 4 && n >= 3)) return 'título repetitivo';
  if (significativas.length >= 6 && Object.keys(contagem).length / significativas.length < 0.6) return 'título repetitivo';
  return null;
}

/**
 * Posição de cada produto pelo itemId dentro da própria loja (1 = o mais recente da loja).
 * Acrescenta: posicao_loja, total_loja, topo_pct (ex.: 4 = "top 4% mais recentes"), lancamento.
 */
export function marcarPosicoes(produtos, cfg) {
  const op = cfg.mineracao.oportunidade;
  const ordenados = [...produtos].sort((a, b) => (BigInt(b.item_id) > BigInt(a.item_id) ? 1 : -1));
  const total = ordenados.length;
  return ordenados.map((o, i) => {
    const topo = Math.max(1, Math.ceil(((i + 1) / total) * 100));
    return {
      ...o,
      posicao_loja: i + 1,
      total_loja: total,
      topo_pct: topo,
      lancamento: topo <= op.lancamento_top_pct && o.vendas <= op.vendas_maximas,
    };
  });
}

/** Aplica os filtros. Retorna { aprovados, motivos: { motivo: quantidade }, exemplos: { motivo: [título] } }. */
export function filtrarOportunidades(produtos, cfg, jaDivulgados = new Set()) {
  const op = cfg.mineracao.oportunidade;
  const tipos = (cfg.mineracao.lojas.tipos ?? [1]).map(Number);
  const tipoOk = (t) => (t === 'oficial' && tipos.includes(1)) || (t === 'indicada' && tipos.includes(2)) || (t === 'comum' && tipos.includes(0));
  const motivos = {};
  const exemplos = {};
  const aprovados = [];
  for (const o of produtos) {
    let motivo = null;
    if (!tipoOk(o.loja_tipo)) motivo = 'tipo de loja';
    else if (jaDivulgados.has(o.item_id)) motivo = 'já divulgado';
    else if (o.vendas > op.vendas_maximas) motivo = `mais de ${op.vendas_maximas} vendas`;
    else if (o.comissao_pct < op.comissao_minima_total_pct) motivo = `comissão abaixo de ${op.comissao_minima_total_pct}%`;
    else if (o.nota > 0 && o.nota < op.nota_minima) motivo = `nota abaixo de ${op.nota_minima}`;
    else motivo = motivoTituloLixo(o.nome);
    if (motivo) {
      motivos[motivo] = (motivos[motivo] ?? 0) + 1;
      if ((exemplos[motivo] ??= []).length < 5) exemplos[motivo].push(o.nome);
    } else aprovados.push(o);
  }
  return { aprovados, motivos, exemplos };
}

/**
 * Rodada completa: lista de lojas → produtos de cada loja (as `por_rodada` de maior comissão)
 * → posição na loja → filtros. Retorna { lojas, lojas_lidas, lidos, aprovados, motivos, falhas, lista }.
 */
export async function coletarOportunidades({ cfg, dia = dataLocal(), forcarLojas = false, aoLinha = () => {} }) {
  const l = cfg.mineracao.lojas;
  const lista = await listarLojasOficiais({ cfg, forcar: forcarLojas, aoLinha });
  const falhas = [...lista.falhas];
  const lojas = lista.lojas.slice(0, l.por_rodada);
  const jaDivulgados = itensRecentes(dia, 3650); // "nunca repetir": todo o histórico guardado
  let lidos = 0;
  const todos = [];
  for (const [i, loja] of lojas.entries()) {
    aoLinha(`Loja ${i + 1}/${lojas.length}: ${loja.nome} (comissão até ${loja.comissao_pct}%)`);
    const r = await produtosDaLoja({ lojaId: loja.loja_id, paginas: l.paginas_por_loja, intervaloMs: l.intervalo_ms, aoLinha });
    falhas.push(...r.falhas);
    lidos += r.produtos.length;
    todos.push(...marcarPosicoes(r.produtos, cfg).map((o) => ({ ...o, loja_info: loja })));
  }
  const { aprovados, motivos, exemplos } = filtrarOportunidades(todos, cfg, jaDivulgados);
  return {
    lista: { atualizado_em: lista.atualizado_em, total: lista.lojas.length, do_cache: lista.do_cache },
    lojas_lidas: lojas.length, lidos, aprovados, motivos, exemplos, falhas,
  };
}
