#!/usr/bin/env node
// MINERAÇÃO: busca produtos na Shopee Affiliate API, pontua, escolhe os melhores
// (sem repetir os últimos dias, equilibrando categorias), baixa a foto e cria os
// produtos do dia (reaproveita o criarProdutos do novo.js).
//
//   node src/minerar.js [--dia AAAA-MM-DD] [--quantidade N] [--teste] [--listar]
//
// Precisa de SHOPEE_APP_ID/SHOPEE_APP_SECRET no .env. --teste (ou "modo_teste" no config)
// usa produtos de exemplo e NÃO grava no histórico.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarConfig, RAIZ, pastaDoDia, pastaSaida } from './config.js';
import { dataLocal, criarLog } from './log.js';
import { temShopee } from './env.js';
import { buscarOfertas, gerarLinkCurto, ofertasTeste, linkCurtoTeste } from './shopee.js';
import { criarProdutos } from './novo.js';
import { listarProdutosDoDia, atualizarMaterial } from './status.js';
import { lerDados, gravarDados, lerJson, gravarJson, esperar } from './dados.js';
import { desenharFotoTeste } from './imagens.js';
import { minerarFinalistas, ARQ_FINALISTAS } from './oportunidades.js';

const log = criarLog('minerar');
const ARQ_HISTORICO = 'minerados.json';

// ------------------------------------------------------------------ pontuação
/**
 * pontos = comissão(R$)^peso × vendas^peso (ou log) × (nota/5)^peso × bônus da faixa de preço
 * Com "log", 50 mil vendas não esmagam tudo: 100 → 2, 1.000 → 3, 10.000 → 4.
 */
export function pontuar(o, cfg) {
  const m = cfg.mineracao;
  const p = m.pontuacao;
  const comissao = Math.max(o.comissao_rs, 0.01) ** p.peso_comissao;
  const vendas = (p.vendas_escala === 'linear' ? Math.max(o.vendas, 1) : Math.log10(o.vendas + 10)) ** p.peso_vendas;
  const nota = Math.max(o.nota / 5, 0.01) ** p.peso_nota;
  const naFaixa = o.preco >= m.faixa_preco.min && o.preco <= m.faixa_preco.max;
  return Math.round(comissao * vendas * nota * (naFaixa ? m.faixa_preco.bonus : 1) * 100) / 100;
}

/** Itens minerados nos últimos N dias (para não repetir). */
export function itensRecentes(dia, dias) {
  const h = lerDados(ARQ_HISTORICO, { itens: {} });
  const limite = new Date(`${dia}T12:00:00`);
  limite.setDate(limite.getDate() - dias);
  const corte = dataLocal(limite);
  return new Set(Object.entries(h.itens).filter(([, v]) => v.dia > corte && v.dia <= dia).map(([id]) => id));
}

function registrarHistorico(itens, dia) {
  const h = lerDados(ARQ_HISTORICO, { itens: {} });
  for (const o of itens) h.itens[o.item_id] = { dia, nome: o.nome.slice(0, 80) };
  // guarda TUDO: produto já divulgado nunca se repete (v2)
  gravarDados(ARQ_HISTORICO, h);
}

/**
 * Escolhe até `quantidade` ofertas: rodízio entre as palavras-chave (cada rodada
 * pega a melhor de cada uma), no máximo `max_por_categoria` por categoria.
 * Se faltar, completa com as melhores restantes (ignorando o limite de categoria).
 */
export function selecionar(candidatos, quantidade, maxPorCategoria) {
  const grupos = new Map();
  for (const c of candidatos) {
    if (!grupos.has(c.origem)) grupos.set(c.origem, []);
    grupos.get(c.origem).push(c);
  }
  for (const g of grupos.values()) g.sort((a, b) => b.pontos - a.pontos);
  const escolhidos = [];
  const usados = new Set();
  const porCategoria = {};
  let avancou = true;
  while (escolhidos.length < quantidade && avancou) {
    avancou = false;
    for (const g of grupos.values()) {
      if (escolhidos.length >= quantidade) break;
      const c = g.find((x) => !usados.has(x.item_id) && (porCategoria[x.categoria] ?? 0) < maxPorCategoria);
      if (!c) continue;
      escolhidos.push(c);
      usados.add(c.item_id);
      porCategoria[c.categoria] = (porCategoria[c.categoria] ?? 0) + 1;
      avancou = true;
    }
  }
  if (escolhidos.length < quantidade) {
    const resto = candidatos.filter((c) => !usados.has(c.item_id)).sort((a, b) => b.pontos - a.pontos);
    escolhidos.push(...resto.slice(0, quantidade - escolhidos.length));
  }
  return escolhidos;
}

// ------------------------------------------------------------------ busca
/**
 * Busca e pontua os candidatos (não cria nada).
 * Retorna { teste, candidatos (todos, ordenados), selecionados (ids), avisos }.
 */
export async function buscarCandidatos({ cfg, dia, palavras = null, quantidade = null, teste = null, aoLinha = () => {} }) {
  const m = cfg.mineracao;
  const sim = !!(teste ?? cfg.modo_teste);
  const avisos = [];
  if (!sim && !temShopee()) throw new Error('Faltam as chaves da Shopee (SHOPEE_APP_ID e SHOPEE_APP_SECRET) no arquivo .env. Sem elas, cadastre os produtos à mão ou use o Modo teste.');

  const termos = (palavras?.length ? palavras : m.palavras_chave).map((p) => String(p).trim()).filter(Boolean);
  const fontes = [
    ...termos.map((t) => ({ palavra: t, rotulo: t })),
    ...(m.categorias ?? []).map((c) => ({ categoria: c, rotulo: `categoria ${c}` })),
  ];
  if (!fontes.length) fontes.push({ rotulo: 'geral' });

  const brutos = [];
  for (const f of fontes) {
    aoLinha(`Buscando "${f.rotulo}"…`);
    if (sim) {
      brutos.push(...ofertasTeste({ palavra: f.palavra, semente: dia }).map((o) => ({ ...o, origem: f.rotulo })));
      continue;
    }
    for (let pagina = 1; pagina <= m.paginas_por_busca; pagina++) {
      try {
        const r = await buscarOfertas({ palavra: f.palavra, categoria: f.categoria, ordenar: m.ordenar_por, pagina, limite: m.itens_por_pagina });
        brutos.push(...r.ofertas.map((o) => ({ ...o, origem: f.rotulo })));
        if (!r.temMais) break;
      } catch (e) {
        avisos.push(`Busca "${f.rotulo}" página ${pagina}: ${e.message}`);
        if (/assinatura|signature|auth|credential|invalid/i.test(e.message)) throw e; // não adianta continuar
        break;
      }
      await esperar(400); // não martelar a API
    }
  }

  // filtros
  const recentes = itensRecentes(dia, m.dias_sem_repetir);
  const doDia = new Set(listarProdutosDoDia(pastaDoDia(dia, cfg))
    .map((p) => String(lerJson(path.join(p, 'produto.json'))?.item_id ?? '')).filter(Boolean));
  const vistos = new Set();
  let repetidos = 0;
  const candidatos = [];
  for (const o of brutos) {
    if (!o.item_id || vistos.has(o.item_id) || !o.nome) continue;
    vistos.add(o.item_id);
    if (recentes.has(o.item_id) || doDia.has(o.item_id)) {
      repetidos++;
      continue;
    }
    if (o.nota && o.nota < m.nota_minima) continue;
    if (o.vendas < m.vendas_minimas) continue;
    if (o.comissao_pct < m.comissao_minima_pct) continue;
    if (m.faixa_preco.filtrar_fora && (o.preco < m.faixa_preco.min || o.preco > m.faixa_preco.max)) continue;
    candidatos.push({ ...o, pontos: pontuar(o, cfg) });
  }
  candidatos.sort((a, b) => b.pontos - a.pontos);
  if (repetidos) avisos.push(`${repetidos} produto(s) ignorado(s): já usados nos últimos ${m.dias_sem_repetir} dias (ou já no dia).`);

  const qtd = quantidade ?? m.quantidade;
  const selecionados = selecionar(candidatos, qtd, m.max_por_categoria).map((c) => c.item_id);
  aoLinha(`${brutos.length} oferta(s) encontradas, ${candidatos.length} candidata(s), ${selecionados.length} escolhida(s).`);
  return { teste: sim, candidatos, selecionados, avisos };
}

// ------------------------------------------------------------------ criação
function formatarVendas(n) {
  if (n < 50) return null; // lançamento: "0 vendidos" não é prova social
  if (n >= 1000) return `mais de ${Math.floor(n / 1000)} mil vendidos`;
  if (n >= 100) return `mais de ${Math.floor(n / 100) * 100} vendidos`;
  return `${n} vendidos`;
}

/** Observações para o roteiro: prova social REAL (loja oficial, vendas, nota) — sem preço. */
function observacoesDaOferta(o) {
  return [
    o.loja_tipo === 'oficial' ? `loja oficial ${o.loja}` : null,
    o.novo_dias != null ? 'lançamento da loja' : null,
    formatarVendas(o.vendas),
    o.nota ? `nota ${String(o.nota).replace('.', ',')} de 5` : null,
    o.observacoes_teste ?? null,
  ].filter(Boolean).join(', ');
}

async function baixarFoto(o, pastaProduto, teste) {
  const pasta = path.join(pastaProduto, 'fotos');
  mkdirSync(pasta, { recursive: true });
  if (teste || !o.imagem) {
    await desenharFotoTeste(path.join(pasta, 'foto1.jpg'), { rotulo: o.nome, indice: Number(o.item_id.slice(-2)) || 0 });
    return 'foto1.jpg';
  }
  const r = await fetch(o.imagem, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`foto: HTTP ${r.status}`);
  const tipo = r.headers.get('content-type') ?? '';
  const ext = tipo.includes('png') ? '.png' : tipo.includes('webp') ? '.webp' : '.jpg';
  const nome = `foto1${ext}`;
  writeFileSync(path.join(pasta, nome), Buffer.from(await r.arrayBuffer()));
  return nome;
}

/**
 * Cria os produtos do dia a partir das ofertas escolhidas: pasta (via novo.js),
 * foto em fotos/, link de afiliado curto (um por versão, com subIds) e histórico.
 * Retorna { criados: [pasta], repetidos, falhas: [texto] }.
 */
export async function criarProdutosMinerados({ cfg, dia, ofertas, teste = false, aoLinha = () => {} }) {
  const pastaDia = pastaDoDia(dia, cfg);
  const lista = ofertas.map((o) => ({
    nome: o.nome,
    preco: o.preco ? `R$ ${o.preco.toFixed(2).replace('.', ',')}` : '', // só registro: NUNCA vai no vídeo
    link_afiliado: o.link_oferta ?? o.link_produto ?? '',
    observacoes: observacoesDaOferta(o),
    extras: {
      origem: 'mineracao',
      teste: !!(teste || o.teste),
      item_id: o.item_id,
      vendas: o.vendas,
      nota: o.nota,
      comissao_pct: o.comissao_pct,
      comissao_rs: o.comissao_rs,
      categoria: o.categoria,
      loja: o.loja,
      link_produto: o.link_produto,
      pontos: o.pontos ?? null,
      busca: o.origem ?? null,
      loja_id: o.loja_id ?? null,
      motivo: o.motivo ?? null, // ex.: "Loja oficial · NOVO há 2 dias (feed) · 0 vendas · …" (só no painel)
      novo_em: o.novo_em ?? null,
      novo_origem: o.novo_origem ?? null,
      imagens_feed: o.imagens_feed ?? null,
    },
  }));
  const { criados, repetidos } = criarProdutos(lista, pastaDia);
  const falhas = [];
  const diaCurto = dia.replace(/-/g, '');
  const nVersoes = Math.max(1, Math.min(3, cfg.produzir.versoes));

  for (const pasta of criados) {
    const arqProduto = path.join(pasta, 'produto.json');
    const produto = lerJson(arqProduto);
    const o = ofertas.find((x) => x.item_id === produto.item_id);
    const numero = path.basename(pasta).slice(0, 3);
    aoLinha(`${path.basename(pasta)}: foto e link…`);
    try {
      await baixarFoto(o, pasta, teste || o.teste);
    } catch (e) {
      falhas.push(`${path.basename(pasta)}: não baixou a foto (${e.message}) — envie pela aba Material`);
    }
    // links curtos com subIds: findflow / dia / produto / versão
    const origem = o.link_produto ?? o.link_oferta;
    if (origem) {
      try {
        const gerar = (ids) => (teste || o.teste ? linkCurtoTeste(origem, ids) : gerarLinkCurto(origem, ids));
        produto.link_afiliado = await gerar(['findflow', diaCurto, numero]);
        if (cfg.mineracao.link_por_versao) {
          produto.links_versao = {};
          for (let v = 1; v <= nVersoes; v++) produto.links_versao[`v${v}`] = await gerar(['findflow', diaCurto, numero, `v${v}`]);
        }
      } catch (e) {
        falhas.push(`${path.basename(pasta)}: link curto falhou (${e.message}) — usando o link da oferta`);
      }
    }
    gravarJson(arqProduto, produto);
    atualizarMaterial(pasta);
  }
  // o Modo teste nunca mexe no histórico (os exemplos não contam como "já divulgados")
  if (!teste) registrarHistorico(ofertas.filter((o) => !o.teste).filter((o) => criados.some((p) => lerJson(path.join(p, 'produto.json'))?.item_id === o.item_id)), dia);
  for (const f of falhas) log.aviso(f);
  return { criados, repetidos, falhas };
}

/**
 * Finalistas da mineração por lojas oficiais (dados/finalistas.json). Se a lista da noite tiver menos de
 * `horas_validade` horas, usa ela; senão faz uma rodada curta agora (mineracao.catalogo.minutos_sem_noite).
 * Tira os já divulgados e os que já estão no dia. Retorna { itens, gerada_agora, resumo }.
 */
export async function finalistasParaProduzir({ cfg, dia, aoLinha = () => {} }) {
  const guardada = lerDados(ARQ_FINALISTAS, null);
  const idade = guardada?.gerado_em ? (Date.now() - new Date(guardada.gerado_em)) / 3600000 : Infinity;
  let itens;
  let resumo = guardada?.resumo ?? null;
  let geradaAgora = false;
  if (idade <= cfg.mineracao.catalogo.horas_validade && guardada.itens?.length) {
    aoLinha(`Usando os finalistas da mineração de ${new Date(guardada.gerado_em).toLocaleString('pt-BR')} (${guardada.itens.length}).`);
    itens = guardada.itens;
  } else {
    aoLinha(`Sem mineração recente: rodada curta agora (até ${cfg.mineracao.catalogo.minutos_sem_noite} min)…`);
    const r = await minerarFinalistas({ cfg, dia, prazo: Date.now() + cfg.mineracao.catalogo.minutos_sem_noite * 60000, aoLinha });
    itens = r.finalistas;
    resumo = r.resumo;
    geradaAgora = true;
  }
  const recentes = itensRecentes(dia, 3650);
  const doDia = new Set(listarProdutosDoDia(pastaDoDia(dia, cfg)).map((p) => String(lerJson(path.join(p, 'produto.json'))?.item_id ?? '')).filter(Boolean));
  return { itens: itens.filter((o) => !recentes.has(o.item_id) && !doDia.has(o.item_id)), gerada_agora: geradaAgora, resumo };
}

/** Busca + escolhe + cria, de uma vez (usado pelo "Produzir o dia"). Modo teste: produtos de exemplo. */
export async function minerarDia({ cfg, dia, quantidade = null, teste = null, aoLinha = () => {} }) {
  const sim = !!(teste ?? cfg.modo_teste);
  if (!sim) {
    if (!temShopee()) throw new Error('Faltam as chaves da Shopee (SHOPEE_APP_ID e SHOPEE_APP_SECRET) no arquivo .env. Sem elas, cadastre os produtos à mão ou use o Modo teste.');
    const f = await finalistasParaProduzir({ cfg, dia, aoLinha });
    const ofertas = f.itens.slice(0, quantidade ?? cfg.mineracao.quantidade).map((o) => ({ ...o, pontos: o.pontuacao, origem: 'lojas oficiais' }));
    if (!ofertas.length) return { teste: false, candidatos: [], selecionados: [], avisos: [], criados: [], repetidos: [], falhas: ['nenhum produto passou nos filtros'] };
    const r = await criarProdutosMinerados({ cfg, dia, ofertas, teste: false, aoLinha });
    return { teste: false, candidatos: f.itens, selecionados: ofertas.map((o) => o.item_id), avisos: [], ...r };
  }
  const busca = await buscarCandidatos({ cfg, dia, quantidade, teste, aoLinha });
  for (const a of busca.avisos) log.aviso(a);
  const ofertas = busca.candidatos.filter((c) => busca.selecionados.includes(c.item_id));
  if (!ofertas.length) return { ...busca, criados: [], repetidos: [], falhas: ['nenhum produto passou nos filtros'] };
  const r = await criarProdutosMinerados({ cfg, dia, ofertas, teste: busca.teste, aoLinha });
  return { ...busca, ...r };
}

// ------------------------------------------------------------------ terminal
async function main() {
  const args = process.argv.slice(2);
  const valor = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
  const dia = valor('--dia') ?? dataLocal();
  const cfg = carregarConfig();
  const quantidade = valor('--quantidade') ? parseInt(valor('--quantidade'), 10) : null;
  const teste = args.includes('--teste') ? true : null;
  const aoLinha = (t) => log.info(t);

  if (args.includes('--listar')) {
    const r = await buscarCandidatos({ cfg, dia, quantidade, teste, aoLinha });
    for (const a of r.avisos) log.aviso(a);
    console.log(`\n${r.teste ? '[TESTE] ' : ''}Melhores candidatos:`);
    for (const c of r.candidatos.slice(0, 30)) {
      const marca = r.selecionados.includes(c.item_id) ? '✔' : ' ';
      console.log(`${marca} ${String(c.pontos).padStart(8)}  ${String(c.vendas).padStart(6)} vend · nota ${c.nota} · comissão R$ ${c.comissao_rs.toFixed(2)} · ${c.origem} · ${c.nome.slice(0, 60)}`);
    }
    return;
  }
  const r = await minerarDia({ cfg, dia, quantidade, teste, aoLinha });
  console.log(`\n${r.teste ? '[TESTE] ' : ''}${r.criados.length} produto(s) criado(s) em saida/${dia}/`);
  for (const c of r.criados) console.log(`  ${path.basename(c)}`);
  for (const f of r.falhas) console.log(`  aviso: ${f}`);
  console.log('\nPróximo passo: "gerar roteiros do dia" (ou node src/produzir.js para fazer tudo).');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    log.erro(e.stack ?? e.message);
    process.exit(1);
  });
}
