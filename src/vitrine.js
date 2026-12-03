// VITRINE (tela Início): lançamentos de lojas oficiais com poucas vendas, vindos da ÚLTIMA busca de novidades
// (dados/finalistas.json, gerado por minerarFinalistas) + os produtos que você adicionou por link.
// Cada produto mostra o SEU link de afiliado curto (generateShortLink, guardado em dados/links_vitrine.json).
// A busca de novidades só roda quando você pede (botão) ou se você ligar o agendamento nas Configurações.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { carregarConfig, pastaDoDia } from './config.js';
import { dataLocal, criarLog } from './log.js';
import { lerDados, gravarDados, lerJson, esperar } from './dados.js';
import { temShopee, carregarEnv } from './env.js';
import { gerarLinkCurto } from './shopee.js';
import { ARQ_FINALISTAS, minerarFinalistas, ignorados } from './oportunidades.js';
import { nichoDaCategoria } from './link/nicho.js';
import { NOME_NICHO } from './videos.js';
import { extrairLinks } from './link/links.js';
import { adicionarLink } from './link/adicionar.js';

const log = criarLog('vitrine');
const ARQ_LINKS = 'links_vitrine.json';
const ARQ_MANUAL = 'vitrine_manual.json';
export const POUCAS_VENDAS = 30; // selo "Poucas vendas"

const numero = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);

/** Produto da mineração → card da vitrine. */
export function cardDoFinalista(o, links = {}) {
  const nicho = nichoDaCategoria([o.categoria, ...(o.categorias ?? [])].filter(Boolean).map(String));
  return {
    id: String(o.item_id),
    origem: 'mineracao',
    nome: o.nome,
    loja: o.loja_info?.nome ?? o.loja ?? '',
    oficial: o.loja_tipo === 'oficial',
    preco: numero(o.preco),
    comissao_pct: numero(o.comissao_pct),
    comissao_rs: Math.round(numero(o.comissao_rs) * 100) / 100,
    vendas: numero(o.vendas),
    nota: numero(o.nota),
    potencial: Math.round(numero(o.pontuacao)), // 0–100 (pontuação da mineração, já com o potencial do Claude)
    motivo_potencial: o.potencial_motivo ?? null,
    novo_dias: o.novo_dias ?? null,
    nicho,
    nicho_nome: NOME_NICHO[nicho] ?? nicho,
    foto: o.imagem ?? null,
    link_produto: o.link_produto ?? null,
    link: links[String(o.item_id)]?.link ?? null,
  };
}

/** Produto adicionado por link (item <dia>/_link/NNN) → card. */
function cardManual(m) {
  const p = lerJson(path.join(m.pasta, 'produto.json'));
  if (!p) return null;
  const nicho = p.nicho ?? nichoDaCategoria([p.categoria].filter(Boolean).map(String));
  return {
    id: String(p.itemId), origem: 'link', nome: p.nome, loja: p.loja ?? '', oficial: p.loja_tipo === 'oficial',
    preco: numero(p.preco), comissao_pct: numero(p.comissao_pct), comissao_rs: numero(p.comissao_rs),
    vendas: numero(p.vendas), nota: numero(p.nota), potencial: null, motivo_potencial: null, novo_dias: null,
    nicho, nicho_nome: NOME_NICHO[nicho] ?? nicho, foto: p.fotos?.[0] ? `local:${m.item_id}` : null,
    link_produto: p.shopId ? `https://shopee.com.br/product/${p.shopId}/${p.itemId}` : null, link: p.link ?? null,
    adicionado_em: m.em, pasta: m.pasta,
  };
}

/** Foto local de um produto adicionado por link (para a rota de imagem). */
export function fotoManual(itemId) {
  const m = lerDados(ARQ_MANUAL, { itens: [] }).itens.find((x) => x.item_id === String(itemId));
  const foto = m ? lerJson(path.join(m.pasta, 'produto.json'))?.fotos?.[0] : null;
  return foto && existsSync(foto) ? foto : null;
}

/**
 * Vitrine completa: { produtos (sem os ignorados), destaque, nichos [{ id, nome, n }], busca: { em, resumo, total } }.
 * Os adicionados por link vêm primeiro; depois os da mineração pela nota de potencial.
 */
export function lerVitrine() {
  const fin = lerDados(ARQ_FINALISTAS, { itens: [], gerado_em: null, resumo: null });
  const links = lerDados(ARQ_LINKS, {});
  const fora = ignorados();
  const manuais = lerDados(ARQ_MANUAL, { itens: [] }).itens.map(cardManual).filter(Boolean).filter((c) => !fora.has(c.id));
  const minerados = (fin.itens ?? []).map((o) => cardDoFinalista(o, links)).filter((c) => !fora.has(c.id) && !manuais.some((m) => m.id === c.id));
  const produtos = [...manuais.reverse(), ...minerados];
  const novos = minerados.filter((c) => c.novo_dias != null);
  const destaque = [...(novos.length ? novos : minerados)].sort((a, b) => b.potencial - a.potencial)[0] ?? null;
  const contagem = {};
  for (const c of produtos) if (c.nicho) contagem[c.nicho] = (contagem[c.nicho] ?? 0) + 1;
  const nichos = Object.entries(contagem).sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ id, nome: NOME_NICHO[id] ?? id, n }));
  return { produtos, destaque, nichos, busca: { em: fin.gerado_em, resumo: fin.resumo, total: (fin.itens ?? []).length } };
}

/** Um produto da vitrine pelo id (ou null). */
export const produtoDaVitrine = (id) => lerVitrine().produtos.find((p) => p.id === String(id)) ?? null;

/** Dados crus do finalista (para criar o produto na esteira). */
export const finalistaCru = (id) => (lerDados(ARQ_FINALISTAS, { itens: [] }).itens ?? []).find((o) => String(o.item_id) === String(id)) ?? null;

/** "Ignorar": o produto some da vitrine e não volta nas próximas buscas. */
export function ignorarProduto(id) {
  const d = lerDados('ignorados.json', { itens: [] });
  if (!d.itens.some((x) => String(x.item_id ?? x) === String(id))) {
    const p = produtoDaVitrine(id);
    d.itens.push({ item_id: String(id), nome: p?.nome?.slice(0, 80) ?? null, em: new Date().toISOString() });
    gravarDados('ignorados.json', d);
  }
  return { ok: true };
}

/** Produtos ignorados (mais recentes primeiro): [{ item_id, nome, em }]. */
export const listarIgnorados = () => [...lerDados('ignorados.json', { itens: [] }).itens].map((x) => (typeof x === 'object' ? x : { item_id: String(x) })).reverse();

/** Desfaz o "Ignorar". */
export function voltarProduto(id) {
  const d = lerDados('ignorados.json', { itens: [] });
  d.itens = d.itens.filter((x) => String(x.item_id ?? x) !== String(id));
  gravarDados('ignorados.json', d);
  return { ok: true };
}

// ------------------------------------------------------------------ links curtos (seu link de afiliado)
let gerandoLinks = false;
/**
 * Gera em segundo plano o link curto de afiliado dos produtos da vitrine que ainda não têm (um por vez, com pausa,
 * para não martelar a API). Chama aoMudar() a cada link novo.
 */
export async function garantirLinks({ aoMudar = () => {}, gerar = gerarLinkCurto } = {}) {
  if (gerandoLinks || !temShopee()) return { gerados: 0 };
  gerandoLinks = true;
  let gerados = 0;
  try {
    const faltam = lerVitrine().produtos.filter((p) => !p.link && p.link_produto);
    for (const p of faltam) {
      try {
        const link = await gerar(p.link_produto, ['findflow', 'vitrine']);
        const links = lerDados(ARQ_LINKS, {});
        links[p.id] = { link, em: new Date().toISOString() };
        gravarDados(ARQ_LINKS, links);
        gerados++;
        aoMudar();
      } catch (e) {
        log.aviso(`link curto de ${p.id}: ${e.message.split(/\r?\n/)[0]}`);
      }
      await esperar(400);
    }
  } finally {
    gerandoLinks = false;
  }
  return { gerados };
}

// ------------------------------------------------------------------ adicionar por link
/** Cola um ou mais links → produtos na vitrine (lidos pela API; o link de afiliado é gerado no seu nome). */
export async function adicionarPorLink(texto, { cfg = carregarConfig(), dia = dataLocal() } = {}) {
  const links = extrairLinks(texto);
  if (!links.length) throw new Error('Não achei um link da Shopee. Na Shopee, abra o produto, toque em Compartilhar › Copiar link e cole aqui.');
  const d = lerDados(ARQ_MANUAL, { itens: [] });
  const erros = [];
  let adicionados = 0;
  for (const link of links) {
    const r = await adicionarLink(link, { pastaDia: pastaDoDia(dia, cfg), cfg });
    if (!r.ok) { erros.push(r.erro); continue; }
    const id = String(r.produto.itemId);
    d.itens = d.itens.filter((x) => x.item_id !== id);
    d.itens.push({ item_id: id, pasta: r.pasta, em: new Date().toISOString() });
    voltarProduto(id);
    adicionados++;
  }
  gravarDados(ARQ_MANUAL, d);
  return { adicionados, erros };
}

// ------------------------------------------------------------------ buscar novidades (mineração sob demanda)
const busca = { rodando: false, inicio: null, prazo: null, texto: '', erro: null, fim: null, resumo: null };
export const estadoBusca = () => {
  const b = { ...busca };
  if (b.rodando) b.progresso = Math.min(0.95, (Date.now() - b.inicio) / Math.max(1, b.prazo - b.inicio));
  return b;
};

/** Texto humano a partir das linhas da mineração. */
export function textoDaBusca(linha) {
  const s = String(linha);
  if (/feed/i.test(s)) return 'Lendo as novidades do dia da Shopee';
  if (/loja|catálogo|catalogo|rodízio|rodizio/i.test(s)) return 'Conferindo os catálogos das lojas oficiais';
  if (/potencial|claude|nota/i.test(s)) return 'Dando nota de potencial aos produtos';
  return null;
}

/**
 * Roda a busca em segundo plano (até `minutos`). Uma por vez. Ao terminar, a vitrine passa a mostrar a lista nova.
 * aoMudar(estado) é chamado a cada mudança de texto e no fim.
 */
export function buscarNovidades({ cfg = carregarConfig(), minutos = cfg.mineracao.catalogo.minutos_sem_noite ?? 30, aoMudar = () => {}, minerar = minerarFinalistas } = {}) {
  if (busca.rodando) throw new Error('A busca de novidades já está rodando.');
  carregarEnv({ recarregar: true });
  if (!temShopee()) throw new Error('Falta a chave da Shopee Afiliados no arquivo .env (SHOPEE_APP_ID e SHOPEE_APP_SECRET).');
  Object.assign(busca, { rodando: true, inicio: Date.now(), prazo: Date.now() + minutos * 60000, texto: 'Começando a busca', erro: null, fim: null, resumo: null });
  aoMudar(estadoBusca());
  (async () => {
    try {
      const r = await minerar({
        cfg, dia: dataLocal(), prazo: busca.prazo,
        aoLinha: (l) => {
          log.info(l);
          const t = textoDaBusca(l);
          if (t && t !== busca.texto) { busca.texto = t; aoMudar(estadoBusca()); }
        },
      });
      busca.resumo = { novos: (r.resumo?.novos_feed ?? 0) + (r.resumo?.novos_releitura ?? 0), produtos: r.finalistas?.length ?? 0 };
    } catch (e) {
      busca.erro = `A busca parou: ${e.message.split(/\r?\n/)[0]}`;
      log.erro(busca.erro);
    } finally {
      Object.assign(busca, { rodando: false, fim: Date.now() });
      aoMudar(estadoBusca());
      garantirLinks({ aoMudar: () => aoMudar(estadoBusca()) }).catch(() => {});
    }
  })();
  return estadoBusca();
}
