// OPORTUNIDADES (v2, Fase 2): produtos das lojas oficiais com pouca concorrência.
//   - loja oficial OBRIGATÓRIA (regra fixa);
//   - NOVO = itemId que apareceu no catálogo da loja depois da base (src/catalogo.js) — sinal principal;
//   - topo X% da faixa de itemId da própria loja (catálogo inteiro) — sinal secundário;
//   - filtros: vendas ≤ N (0 permitido), comissão total ≥ X%, nota ≥ 4,5 ou sem nota, categoria bloqueada,
//     título QUEBRADO (só a mesma palavra repetida / vazio — SEO repetido e nome curto de marca passam),
//     produtos já divulgados (histórico) e ignorados no painel.
import { listarLojasOficiais } from './lojas.js';
import { rodadaCatalogo, lerCatalogo, resumoCatalogos, novosGuardados } from './catalogo.js';
import { lerDeltaDoDia, categoriasGuardadas } from './feeds.js';
import { itensRecentes } from './minerar.js';
import { lerDados, gravarDados } from './dados.js';
import { ranquear } from './pontuacao.js';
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

const TIPOS_BLOQUEIO = {
  licenciados: 'personagem/marca licenciada',
  infantis: 'produto infantil (exigiria criança no vídeo)',
  saude_estetica: 'promessa de saúde/estética',
  veiculos: 'peças/acessórios de veículos',
};
const normal = (t) => ` ${semAcento(t).replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** Bloqueio pelo TÍTULO (B3): "promessa de saúde/estética (creatina)" ou null. Listas em cfg.mineracao.bloqueios. */
export function motivoBloqueio(nome, cfg) {
  const t = normal(nome);
  for (const [tipo, termos] of Object.entries(cfg.mineracao.bloqueios ?? {})) {
    const achado = (termos ?? []).find((x) => normal(x).trim() && t.includes(normal(x)));
    if (achado) return `${TIPOS_BLOQUEIO[tipo] ?? tipo} (${achado})`;
  }
  return null;
}

/**
 * Bloqueio pela CATEGORIA: o nome de qualquer nível da cadeia (ex.: Health › Food Supplement › Weight Management)
 * bate com cfg.mineracao.bloqueios_categorias. Retorna "promessa de saúde/estética (categoria Food Supplement)" ou null.
 */
export function motivoBloqueioCategoria(o, cfg, mapa = categoriasGuardadas().categorias) {
  const listas = Object.entries(cfg.mineracao.bloqueios_categorias ?? {});
  if (!listas.length) return null;
  const nomes = new Set();
  for (const id of [o.categoria, ...(o.categorias ?? [])].filter((c) => c && c !== '0')) {
    let atual = mapa[String(id)];
    for (let n = 0; atual && n < 4; n++) {
      nomes.add(semAcento(atual.nome));
      atual = atual.pai ? mapa[atual.pai] : null;
    }
  }
  for (const [tipo, termos] of listas) {
    const achado = (termos ?? []).find((t) => nomes.has(semAcento(t)));
    if (achado) return `${TIPOS_BLOQUEIO[tipo] ?? tipo} (categoria ${achado})`;
  }
  return null;
}

/** Itens ignorados no painel ("Ignorar" = nunca mais aparece). */
export const ignorados = () => new Set(lerDados('ignorados.json', { itens: [] }).itens.map((x) => String(x.item_id ?? x)));

/** Aplica os filtros. Retorna { aprovados, motivos: { motivo: quantidade }, exemplos: { motivo: [título] } }. */
export function filtrarOportunidades(produtos, cfg, { jaDivulgados = new Set(), ignorar = new Set() } = {}) {
  const op = cfg.mineracao.oportunidade;
  const bloqueadas = new Set((op.categorias_bloqueadas ?? []).map(String));
  const mapaCategorias = categoriasGuardadas().categorias;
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
    else if ([o.categoria, ...(o.categorias ?? [])].some((c) => bloqueadas.has(String(c)))) motivo = 'categoria bloqueada';
    else if (op.novidade_obrigatoria !== false && o.novo_dias == null && !(o.topo_pct <= (op.novidade_max_pct ?? 20))) {
      motivo = `sem novidade (fora do top ${op.novidade_max_pct ?? 20}% mais recentes da loja)`;
    } else motivo = motivoTituloQuebrado(o.nome) ?? motivoBloqueio(o.nome, cfg) ?? motivoBloqueioCategoria(o, cfg, mapaCategorias);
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
export async function coletarOportunidades({ cfg, dia = dataLocal(), forcarLojas = false, soComBase = false, prazo = null, aoLinha = () => {} }) {
  const lista = await listarLojasOficiais({ cfg, forcar: forcarLojas, aoLinha });
  // 1) feed DELTA (fonte extra de NOVOS) — antes da releitura, com parte do tempo
  let feed = null;
  if (cfg.mineracao.feeds.ativo) {
    const limiteFeed = Date.now() + cfg.mineracao.feeds.minutos * 60000;
    feed = await lerDeltaDoDia({ cfg, lojas: lista.lojas, dia, prazo: prazo ? Math.min(prazo, limiteFeed) : limiteFeed, aoLinha });
    aoLinha(`Feed: ${feed.linhas} linhas lidas, ${feed.novos.length} NOVO(S) · feed`);
  }
  // 2) releitura em rodízio, no tempo que sobrar (deixa ~5 min para a pontuação)
  if (prazo) {
    cfg = structuredClone(cfg);
    cfg.mineracao.catalogo.minutos = Math.max(1, Math.min(cfg.mineracao.catalogo.minutos, (prazo - Date.now()) / 60000 - 5));
  }
  // soComBase: relê só as lojas que já têm base completa (para detectar NOVOS logo, sem esperar o rodízio)
  const resumo = soComBase ? resumoCatalogos() : null;
  const lojasRodada = soComBase ? lista.lojas.filter((l) => resumo[l.loja_id]?.base_completa) : lista.lojas;
  const rodada = await rodadaCatalogo({ cfg, lojas: lojasRodada, dia, aoLinha });
  const maxDias = cfg.mineracao.catalogo.novo_max_dias;
  // NOVOS já detectados (feed de hoje e noites anteriores) cujas lojas não foram lidas agora: entram com o
  // retrato do dia da detecção
  const lidosAgora = new Set(rodada.produtos.map((o) => o.item_id));
  const lojaPorId = new Map(lista.lojas.map((l) => [l.loja_id, l]));
  for (const o of novosGuardados(dia, maxDias)) {
    if (lidosAgora.has(o.item_id) || !lojaPorId.has(o.loja_id)) continue;
    lidosAgora.add(o.item_id);
    rodada.produtos.push({ ...o, loja_info: lojaPorId.get(o.loja_id), novo_em: o.novo_em });
  }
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
  // guarda a leitura inteira (já com a posição na loja e o NOVO): as regras e a calibração podem ser refeitas
  // depois sem ler a API de novo (node src/calibracao.js --dos-dados)
  const meta = {
    lista: { atualizado_em: lista.atualizado_em, total: lista.lojas.length },
    rodada: { lojas: rodada.lojas, minutos: rodada.minutos, novos: rodada.novos.length },
    feed: feed && { linhas: feed.linhas, novos: feed.novos.length, candidatos: feed.candidatos, categorias_novas: feed.categorias, feeds: feed.feeds },
    falhas: rodada.falhas.length,
  };
  gravarDados(ARQ_LEITURA, { dia, gerado_em: new Date().toISOString(), meta, produtos: marcados.map(compactar) });
  return {
    lista: { atualizado_em: lista.atualizado_em, total: lista.lojas.length, do_cache: lista.do_cache },
    rodada: { lojas: rodada.lojas, minutos: rodada.minutos, novos: rodada.novos.length },
    feed: feed && { linhas: feed.linhas, novos: feed.novos.length, candidatos: feed.candidatos, categorias_novas: feed.categorias, feeds: feed.feeds },
    lidos: rodada.produtos.length, aprovados, motivos, exemplos,
    falhas: [...lista.falhas, ...(feed?.falhas ?? []), ...rodada.falhas],
  };
}

export const ARQ_FINALISTAS = 'finalistas.json';
export const ARQ_LEITURA = 'leitura.json';

/** Campos de um produto lido que a filtragem, a pontuação e a calibração usam (o arquivo fica menor). */
function compactar(o) {
  const { item_id, nome, preco, preco_max, comissao_pct, comissao_rs, comissao_vendedor_pct, vendas, nota, imagem, link_produto, link_oferta,
    categoria, categorias, loja, loja_id, loja_tipo, novo_dias, novo_em, novo_origem, posicao_loja, total_loja, topo_pct, topo } = o;
  return { item_id, nome, preco, preco_max, comissao_pct, comissao_rs, comissao_vendedor_pct, vendas, nota, imagem, link_produto, link_oferta,
    categoria, categorias, loja, loja_id, loja_tipo, novo_dias, novo_em, novo_origem, posicao_loja, total_loja, topo_pct, topo,
    loja_info: o.loja_info ? { loja_id: o.loja_info.loja_id, nome: o.loja_info.nome, nota: o.loja_info.nota } : null };
}

/**
 * Refaz os filtros a partir da ÚLTIMA leitura guardada (dados/leitura.json), sem a API. Retorna o mesmo formato de
 * coletarOportunidades (lista, rodada, feed, lidos, aprovados, motivos, exemplos, falhas) ou null se não há leitura.
 */
export function coletarDaLeitura({ cfg, dia = dataLocal() }) {
  const l = lerDados(ARQ_LEITURA, null);
  if (!l?.produtos?.length) return null;
  const { aprovados, motivos, exemplos } = filtrarOportunidades(l.produtos, cfg, { jaDivulgados: itensRecentes(dia, 3650), ignorar: ignorados() });
  return {
    lista: { ...l.meta.lista, do_cache: true }, rodada: l.meta.rodada, feed: l.meta.feed, leitura_de: l.gerado_em,
    lidos: l.produtos.length, aprovados, motivos, exemplos, falhas: Array(l.meta.falhas ?? 0).fill('página pulada'),
  };
}

/**
 * Mineração completa da noite: feed DELTA + releitura em rodízio (até `prazo`) → filtros → pontuação
 * (+ potencial do Claude) → dados/finalistas.json { dia, gerado_em, itens, resumo }. A produção usa essa lista.
 */
export async function minerarFinalistas({ cfg, dia = dataLocal(), prazo = null, aoLinha = () => {} }) {
  const coleta = await coletarOportunidades({ cfg, dia, prazo, aoLinha });
  const { finalistas, aviso } = await ranquear(coleta.aprovados, cfg, { aoLinha, prazo });
  const resumo = {
    lojas: coleta.rodada.lojas.length, lojas_completas: coleta.rodada.lojas.filter((l) => l.completa).length,
    lidos: coleta.lidos, aprovados: coleta.aprovados.length, novos_releitura: coleta.rodada.novos,
    novos_feed: coleta.feed?.novos ?? 0, linhas_feed: coleta.feed?.linhas ?? 0, falhas: coleta.falhas.length,
    minutos: coleta.rodada.minutos, aviso,
  };
  gravarDados(ARQ_FINALISTAS, { dia, gerado_em: new Date().toISOString(), resumo, itens: finalistas.slice(0, 200) });
  return { coleta, finalistas, aviso, resumo };
}
