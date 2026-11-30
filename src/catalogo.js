// CATÁLOGO COMPLETO POR LOJA (v2, Fase 2): detecção de produtos NOVOS.
//   - dados/catalogo/<shopId>.json guarda os itemIds conhecidos da loja (com a data em que foram vistos);
//   - a 1ª leitura COMPLETA (todas as páginas) é a BASE; ela pode ser dividida em várias noites
//     (a leitura continua da página em que parou);
//   - nas leituras completas seguintes, todo itemId que não estava na base = NOVO (com a data da detecção).
//     Proteção (config mineracao.catalogo.novo_exige_id_maior): só conta como NOVO se o itemId for maior que o
//     maior itemId da base — itemIds são sequenciais, então um item "faltando" com id antigo é página que a
//     leitura anterior não pegou (a API ordena por relevância e às vezes falha), não um anúncio novo.
//   - rodízio: a cada rodada, as lojas lidas há mais tempo primeiro, até o limite de lojas e de minutos.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { PASTA_DADOS, esperar } from './dados.js';
import { buscarOfertas } from './shopee.js';
import { dataLocal } from './log.js';

export const PASTA_CATALOGO = path.join(PASTA_DADOS, 'catalogo');

const arqLoja = (lojaId) => path.join(PASTA_CATALOGO, `${String(lojaId).replace(/\D/g, '')}.json`);
const maiorId = (ids) => ids.reduce((m, id) => (BigInt(id) > m ? BigInt(id) : m), 0n);

/** Catálogo vazio de uma loja. */
export const catalogoVazio = (lojaId, nome = '') => ({
  loja_id: String(lojaId), nome,
  base_completa: false, // a 1ª leitura completa já terminou?
  maior_id_base: '0', // maior itemId conhecido antes da leitura atual (proteção do NOVO)
  leituras_completas: 0,
  ultima_leitura: null, // ISO da última vez que a loja foi lida (completa ou parcial)
  ultima_completa: null,
  retomar_pagina: 1, // leitura em andamento (base dividida em várias noites)
  paginas_ultima: 0, // páginas da última leitura completa (para estimar o rodízio)
  segundos_ultima: 0,
  itens: {}, // itemId → { visto: 'AAAA-MM-DD', novo?: 'AAAA-MM-DD' }
  novos: {}, // itemId → oferta (snapshot do produto no dia em que foi detectado NOVO)
});

export function lerCatalogo(lojaId, nome = '') {
  const arq = arqLoja(lojaId);
  if (!existsSync(arq)) return catalogoVazio(lojaId, nome);
  try {
    return { ...catalogoVazio(lojaId, nome), ...JSON.parse(readFileSync(arq, 'utf8')) };
  } catch {
    return catalogoVazio(lojaId, nome);
  }
}

export function gravarCatalogo(cat) {
  mkdirSync(PASTA_CATALOGO, { recursive: true });
  const arq = arqLoja(cat.loja_id);
  const tmp = `${arq}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(cat), 'utf8'); // compacto: lojas grandes têm milhares de itens
  renameSync(tmp, arq);
}

/** Resumo de todos os catálogos (para o painel e para o rodízio). */
export function resumoCatalogos() {
  if (!existsSync(PASTA_CATALOGO)) return {};
  const out = {};
  for (const f of readdirSync(PASTA_CATALOGO).filter((x) => x.endsWith('.json'))) {
    try {
      const c = JSON.parse(readFileSync(path.join(PASTA_CATALOGO, f), 'utf8'));
      out[c.loja_id] = {
        base_completa: c.base_completa, ultima_leitura: c.ultima_leitura, retomar_pagina: c.retomar_pagina,
        itens: Object.keys(c.itens ?? {}).length, novos: Object.keys(c.novos ?? {}).length,
        paginas_ultima: c.paginas_ultima, segundos_ultima: c.segundos_ultima,
      };
    } catch { /* arquivo corrompido: a loja volta a ser lida do zero */ }
  }
  return out;
}

/**
 * Junta os produtos de uma leitura ao catálogo. Regras:
 *   - base ainda não completa → tudo vira base (nada é NOVO);
 *   - base completa → itemId desconhecido = NOVO (com a proteção do id maior, se ligada).
 * Retorna { cat, novos: [oferta], faltavam: n (desconhecidos com id antigo, não contados como NOVO) }.
 */
export function registrarLeitura(cat, produtos, { dia = dataLocal(), exigirIdMaior = true } = {}) {
  const limite = BigInt(cat.maior_id_base || '0');
  const novos = [];
  let faltavam = 0;
  for (const o of produtos) {
    const id = String(o.item_id);
    if (cat.itens[id]) continue;
    if (cat.base_completa && (!exigirIdMaior || BigInt(id) > limite)) {
      cat.itens[id] = { visto: dia, novo: dia, origem: 'releitura' };
      cat.novos[id] = { ...o, novo_em: dia, novo_origem: 'releitura' };
      novos.push(cat.novos[id]);
    } else {
      if (cat.base_completa) faltavam++;
      cat.itens[id] = { visto: dia };
    }
  }
  return { cat, novos, faltavam };
}

/** Dias desde a detecção ("NOVO há X dias"); null se o item não é NOVO. */
export function diasDeNovo(cat, itemId, hoje = dataLocal()) {
  const d = cat.itens?.[String(itemId)]?.novo;
  if (!d) return null;
  return Math.max(0, Math.round((new Date(hoje) - new Date(d)) / 86400000));
}

export const textoNovo = (dias) => (dias == null ? null : dias === 0 ? 'NOVO hoje' : dias === 1 ? 'NOVO há 1 dia' : `NOVO há ${dias} dias`);
/** "NOVO · feed" / "NOVO · releitura" (de onde veio a detecção). */
export const origemNovo = (origem) => (origem ? `NOVO · ${origem}` : null);

/**
 * Lê a loja página a página (todas as páginas, até `maxPaginas`), continuando de `cat.retomar_pagina`.
 * Para quando acabar o catálogo (hasNextPage = false), ou quando `prazo` (timestamp ms) passar — nesse
 * caso guarda a página para continuar na próxima rodada. Páginas com "System Error" são puladas.
 * Retorna { produtos, paginas, completa, falhas, segundos }.
 */
export async function lerLojaCompleta({ cat, intervaloMs = 1500, maxPaginas = 400, prazo = Infinity, aoLinha = () => {} }) {
  const t0 = Date.now();
  const porId = new Map();
  const falhas = [];
  const paginasFalhas = []; // lidas de novo 1 vez no fim da rodada (B5)
  let pagina = Math.max(1, cat.retomar_pagina || 1);
  let paginas = 0;
  let completa = false;
  let seguidasSemNada = 0;
  while (pagina <= maxPaginas) {
    if (Date.now() > prazo) break;
    try {
      const r = await buscarOfertas({ lojaId: cat.loja_id, ordenar: 'relevancia', pagina, limite: 50, tentativas: 4 });
      paginas++;
      const antes = porId.size;
      for (const o of r.ofertas) if (!o.loja_id || o.loja_id === cat.loja_id) porId.set(o.item_id, o);
      seguidasSemNada = porId.size === antes ? seguidasSemNada + 1 : 0;
      if (!r.temMais || seguidasSemNada >= 3) {
        completa = true;
        break;
      }
    } catch (e) {
      falhas.push(`loja ${cat.loja_id} página ${pagina}: ${e.message}`);
      paginasFalhas.push(pagina);
      aoLinha(`  ${cat.nome || cat.loja_id}: página ${pagina} falhou (${e.message}) — tento de novo no fim da rodada`);
      await esperar(intervaloMs);
    }
    pagina++;
    await esperar(intervaloMs);
  }
  if (pagina > maxPaginas) completa = true; // limite de segurança: considera lida
  cat.retomar_pagina = completa ? 1 : pagina;
  return { produtos: [...porId.values()], paginas, completa, falhas, paginasFalhas, segundos: Math.round((Date.now() - t0) / 1000) };
}

/**
 * Ordem do rodízio: lojas nunca lidas e com leitura em andamento primeiro, depois as lidas há mais tempo.
 * `lojas` = lista de lojas oficiais (dados/lojas_oficiais.json), na ordem de comissão.
 */
export function ordemRodizio(lojas, resumo = resumoCatalogos()) {
  const chave = (l) => {
    const r = resumo[l.loja_id];
    if (!r || !r.ultima_leitura) return [0, 0];
    if (!r.base_completa || r.retomar_pagina > 1) return [1, new Date(r.ultima_leitura).getTime()];
    return [2, new Date(r.ultima_leitura).getTime()];
  };
  return lojas
    .map((l, i) => ({ l, i, k: chave(l) }))
    .sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.i - b.i)
    .map((x) => x.l);
}

/**
 * Rodada do catálogo: percorre as lojas em rodízio até `por_rodada` lojas ou `minutos` de leitura.
 * Retorna { lojas: [{ loja, completa, paginas, segundos, lidos, novos, faltavam }], produtos (com loja_info e
 * campos novo_em/novo_dias), novos, falhas, minutos }.
 */
export async function rodadaCatalogo({ cfg, lojas, dia = dataLocal(), aoLinha = () => {} }) {
  const c = cfg.mineracao.catalogo;
  const prazo = Date.now() + c.minutos * 60000;
  const t0 = Date.now();
  const resultado = { lojas: [], produtos: [], novos: [], falhas: [] };
  const fila = ordemRodizio(lojas).slice(0, c.por_rodada);
  const pendentes = []; // { loja, paginas } — páginas com "System Error", lidas de novo no fim da rodada
  for (const [i, loja] of fila.entries()) {
    if (Date.now() > prazo) {
      aoLinha(`Tempo da rodada esgotado (${c.minutos} min) — as outras lojas ficam para a próxima.`);
      break;
    }
    const cat = lerCatalogo(loja.loja_id, loja.nome);
    cat.nome = loja.nome;
    const continuando = cat.retomar_pagina > 1;
    aoLinha(`Loja ${i + 1}/${fila.length}: ${loja.nome} — ${cat.base_completa ? 'leitura completa' : 'base'}${continuando ? ` (continuando da página ${cat.retomar_pagina})` : ''}`);
    const r = await lerLojaCompleta({ cat, intervaloMs: c.intervalo_ms, maxPaginas: c.max_paginas, prazo, aoLinha });
    const { novos, faltavam } = registrarLeitura(cat, r.produtos, { dia, exigirIdMaior: c.novo_exige_id_maior });
    cat.ultima_leitura = new Date().toISOString();
    if (r.completa) {
      cat.base_completa = true;
      cat.leituras_completas++;
      cat.ultima_completa = cat.ultima_leitura;
      cat.maior_id_base = String(maiorId(Object.keys(cat.itens)));
      if (!continuando) {
        cat.paginas_ultima = r.paginas;
        cat.segundos_ultima = r.segundos;
      }
    }
    gravarCatalogo(cat);
    if (r.paginasFalhas?.length) pendentes.push({ loja, paginas: r.paginasFalhas });
    resultado.falhas.push(...r.falhas);
    resultado.novos.push(...novos);
    resultado.lojas.push({ loja: loja.nome, loja_id: loja.loja_id, completa: r.completa, paginas: r.paginas, segundos: r.segundos, lidos: r.produtos.length, novos: novos.length, faltavam, itens: Object.keys(cat.itens).length });
    aoLinha(`  ${r.produtos.length} produtos em ${r.paginas} páginas (${r.segundos}s)${r.completa ? '' : ' — continua na próxima rodada'} · ${novos.length} NOVO(S)${faltavam ? ` · ${faltavam} com id antigo (não contados)` : ''}`);
    for (const o of r.produtos) {
      const d = diasDeNovo(cat, o.item_id, dia);
      resultado.produtos.push({ ...o, loja_info: loja, novo_em: cat.itens[o.item_id]?.novo ?? null, novo_dias: d, novo_origem: d == null ? null : cat.itens[o.item_id]?.origem ?? 'releitura' });
    }
  }
  // páginas que deram "System Error": 1 nova tentativa no fim da rodada (a API costuma voltar depois de um tempo)
  if (pendentes.length) {
    const total = pendentes.reduce((n, p) => n + p.paginas.length, 0);
    aoLinha(`Tentando de novo ${total} página(s) que falharam…`);
    let recuperadas = 0;
    for (const { loja, paginas } of pendentes) {
      const cat = lerCatalogo(loja.loja_id, loja.nome);
      const produtos = [];
      for (const pagina of paginas) {
        await esperar(c.intervalo_ms);
        try {
          const r = await buscarOfertas({ lojaId: loja.loja_id, ordenar: 'relevancia', pagina, limite: 50, tentativas: 2 });
          produtos.push(...r.ofertas.filter((o) => !o.loja_id || o.loja_id === loja.loja_id));
          recuperadas++;
          resultado.falhas = resultado.falhas.filter((x) => x !== resultado.falhas.find((y) => y.startsWith(`loja ${loja.loja_id} página ${pagina}:`)));
        } catch (e) {
          aoLinha(`  ${loja.nome}: página ${pagina} falhou de novo (${e.message}) — pulada`);
        }
      }
      if (!produtos.length) continue;
      const jaLidos = new Set(resultado.produtos.map((o) => o.item_id));
      const { novos } = registrarLeitura(cat, produtos, { dia, exigirIdMaior: c.novo_exige_id_maior !== false });
      gravarCatalogo(cat);
      resultado.novos.push(...novos);
      for (const o of produtos) {
        if (jaLidos.has(o.item_id)) continue;
        const d = diasDeNovo(cat, o.item_id, dia);
        resultado.produtos.push({ ...o, loja_info: loja, novo_em: cat.itens[o.item_id]?.novo ?? null, novo_dias: d, novo_origem: d == null ? null : cat.itens[o.item_id]?.origem ?? 'releitura' });
      }
    }
    aoLinha(`  ${recuperadas} de ${total} página(s) recuperada(s) na 2ª tentativa`);
  }
  resultado.minutos = Math.round((Date.now() - t0) / 6000) / 10;
  return resultado;
}

/** Todos os produtos NOVOS guardados nos catálogos (snapshot do dia da detecção), com novo_dias. */
export function novosGuardados(hoje = dataLocal(), maxDias = 30) {
  if (!existsSync(PASTA_CATALOGO)) return [];
  const out = [];
  for (const f of readdirSync(PASTA_CATALOGO).filter((x) => x.endsWith('.json'))) {
    let c;
    try { c = JSON.parse(readFileSync(path.join(PASTA_CATALOGO, f), 'utf8')); } catch { continue; }
    for (const [id, o] of Object.entries(c.novos ?? {})) {
      const d = diasDeNovo(c, id, hoje);
      if (d != null && d <= maxDias) out.push({ ...o, novo_dias: d, novo_origem: c.itens[id]?.origem ?? o.novo_origem ?? 'releitura' });
    }
  }
  return out;
}
