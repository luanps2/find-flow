#!/usr/bin/env node
// CALIBRAÇÃO da mineração (v2, Fase 2): tira uma amostra de produtos reais da Shopee
// Affiliate API, espalhada pelo itemId (IDs maiores ≈ anúncios mais novos), para o
// usuário conferir na Shopee se o itemId serve como indicador de anúncio novo,
// junto com as vendas e a nota — antes de construir a pontuação "oportunidade".
//
//   node src/calibracao.js [--quantidade 20] [--palavras "cozinha,pet"]
//   → grava docs/calibracao-fase2.md (tabela com os links para conferir)
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarConfig, RAIZ } from './config.js';
import { consultar } from './shopee.js';
import { esperar } from './dados.js';
import { dataLocal, criarLog } from './log.js';

const log = criarLog('calibracao');
const CAMPOS = [
  'itemId', 'productName', 'sales', 'ratingStar', 'shopType', 'shopId', 'shopName',
  'commissionRate', 'commission', 'sellerCommissionRate', 'shopeeCommissionRate', 'productLink',
];

/** shopType da API: [1] = Mall (loja oficial), [2] = Indicada (Preferred), [] = comum. */
export function tipoDeLoja(shopType) {
  const t = Array.isArray(shopType) ? shopType.map(Number) : [];
  if (t.includes(1)) return 'Loja oficial (Mall)';
  if (t.includes(2)) return 'Indicada';
  return 'Comum';
}

const pct = (v) => Math.round((Number(v) || 0) * 10000) / 100;

function normalizar(n) {
  return {
    item_id: String(n.itemId),
    nome: String(n.productName ?? '').replace(/\s+/g, ' ').trim(),
    vendas: parseInt(n.sales, 10) || 0,
    nota: Number(n.ratingStar) || 0,
    loja_tipo: tipoDeLoja(n.shopType),
    loja: String(n.shopName ?? ''),
    comissao_pct: pct(n.commissionRate),
    comissao_vendedor_pct: pct(n.sellerCommissionRate),
    comissao_rs: Math.round((Number(n.commission) || 0) * 100) / 100,
    link: n.productLink ?? '',
  };
}

/**
 * Busca as palavras-chave (ordem de relevância, 2 páginas de 50) e escolhe `quantidade`
 * produtos espalhados do menor ao maior itemId. Retorna { amostra, total_lidos, palavras, falhas }.
 */
export async function amostraCalibracao({ palavras, quantidade = 20, paginas = 2, aoLinha = () => {} }) {
  const porId = new Map();
  const falhas = [];
  for (const palavra of palavras) {
    for (let page = 1; page <= paginas; page++) {
      aoLinha(`Buscando "${palavra}" (página ${page})…`);
      const q = `{ productOfferV2(keyword: ${JSON.stringify(palavra)}, sortType: 1, page: ${page}, limit: 50) { nodes { ${CAMPOS.join(' ')} } pageInfo { hasNextPage } } }`;
      let r;
      try {
        r = (await consultar(q, { tentativas: 4 }))?.productOfferV2 ?? {};
      } catch (e) {
        // a API às vezes devolve "System Error (10000)" de forma intermitente: pula a página
        falhas.push(`"${palavra}" página ${page}: ${e.message}`);
        aoLinha(`  falhou (${e.message}) — seguindo`);
        await esperar(3000);
        continue;
      }
      for (const n of r.nodes ?? []) {
        const o = normalizar(n);
        if (o.nome && !porId.has(o.item_id)) porId.set(o.item_id, { ...o, busca: palavra });
      }
      await esperar(1500); // não martelar a API (o limite dela não é documentado)
      if (!r.pageInfo?.hasNextPage) break;
    }
  }
  if (!porId.size) throw new Error(`Nenhum produto lido da Shopee (${falhas.length} busca(s) falharam: ${falhas[0] ?? ''})`);
  const todos = [...porId.values()].sort((a, b) => (BigInt(a.item_id) < BigInt(b.item_id) ? -1 : 1));
  // espalhado pelo itemId: do mais antigo ao mais novo, em passos iguais
  const n = Math.min(quantidade, todos.length);
  const idx = new Set(Array.from({ length: n }, (_, i) => Math.round((i * (todos.length - 1)) / Math.max(n - 1, 1))));
  return { amostra: [...idx].map((i) => todos[i]), total_lidos: todos.length, palavras, falhas };
}

/** Tabela em Markdown para o usuário conferir na Shopee. */
export function tabelaCalibracao({ amostra, total_lidos, palavras, falhas = [] }, dia = dataLocal()) {
  const linhas = [
    '# Calibração da mineração (v2, Fase 2)',
    '',
    `Amostra de ${amostra.length} produtos reais da Shopee Affiliate API, gerada em ${dia}, a partir de`,
    `${total_lidos} produtos das buscas: ${palavras.join(', ')} (ordem de relevância, 2 páginas cada).`,
    falhas.length ? `(${falhas.length} página(s) não vieram: a API devolveu erro intermitente.)` : null,
    'Os produtos estão em ordem de **itemId crescente**: a hipótese é que IDs maiores = anúncios mais novos.',
    '',
    '**Como conferir:** abra alguns links (principalmente os do começo, do meio e do fim) e anote na última coluna',
    'o que a página mostra: quantas avaliações, há quanto tempo a loja/anúncio existe (se aparecer) e se parece um anúncio novo.',
    '',
    '| # | itemId | Produto | Vendas | Nota | Tipo de loja | Comissão | Comissão extra do vendedor | Comissão R$ | Link | Sua conferência |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...amostra.map((o, i) => [
      i + 1, o.item_id, o.nome.slice(0, 60).replace(/\|/g, '/') + (o.nome.length > 60 ? '…' : ''),
      o.vendas, o.nota || '—', o.loja_tipo, `${o.comissao_pct}%`, o.comissao_vendedor_pct ? `${o.comissao_vendedor_pct}%` : '—',
      o.comissao_rs.toFixed(2).replace('.', ','), `[abrir](${o.link})`, '',
    ].join(' | ').replace(/^/, '| ').replace(/$/, ' |')),
    '',
    '_A comissão em R$ é só para a pontuação da mineração — nunca aparece nos vídeos._',
    '',
  ];
  return linhas.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const valor = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
  const cfg = carregarConfig();
  const palavras = valor('--palavras')?.split(',').map((s) => s.trim()).filter(Boolean) ?? cfg.mineracao.palavras_chave;
  const quantidade = parseInt(valor('--quantidade') ?? '20', 10);
  const r = await amostraCalibracao({ palavras, quantidade, aoLinha: (t) => log.info(t) });
  const arq = path.join(RAIZ, 'docs', 'calibracao-fase2.md');
  writeFileSync(arq, tabelaCalibracao(r), 'utf8');
  console.log(`\n${r.amostra.length} produtos (de ${r.total_lidos} lidos) → ${path.relative(RAIZ, arq)}`);
  for (const o of r.amostra) {
    console.log(`${o.item_id.padStart(12)}  ${String(o.vendas).padStart(6)} vend · nota ${String(o.nota || '—').padEnd(3)} · ${o.loja_tipo.padEnd(19)} · ${o.comissao_pct}%${o.comissao_vendedor_pct ? ` (+${o.comissao_vendedor_pct}% vendedor)` : ''} · R$ ${o.comissao_rs.toFixed(2)} · ${o.nome.slice(0, 45)}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    log.erro(e.stack ?? e.message);
    process.exit(1);
  });
}
