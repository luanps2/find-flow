#!/usr/bin/env node
// CALIBRAÇÃO da mineração (v2, Fase 2): amostra de produtos que já passam nos filtros de
// oportunidade (lojas oficiais → produtos por loja → posição do itemId na loja → filtros),
// para o usuário conferir na Shopee ANTES de construir a pontuação.
//
//   node src/calibracao.js [--quantidade 20] [--lojas 40] [--atualizar-lojas]
//   → grava docs/calibracao-fase2.md
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarConfig, RAIZ } from './config.js';
import { coletarOportunidades } from './oportunidades.js';
import { ROTULO_LOJA } from './shopee.js';
import { dataLocal, criarLog } from './log.js';

const log = criarLog('calibracao');

/**
 * Escolhe `quantidade` produtos aprovados: lançamentos primeiro, depois os mais recentes
 * da loja (menor topo_pct); no máximo `porLoja` por loja, para a amostra variar.
 */
export function escolherAmostra(aprovados, quantidade = 20, porLoja = 2) {
  const ordem = [...aprovados].sort((a, b) => (b.lancamento - a.lancamento) || (a.topo_pct - b.topo_pct) || (b.comissao_pct - a.comissao_pct));
  const usados = {};
  const amostra = [];
  for (const o of ordem) {
    if (amostra.length >= quantidade) break;
    if ((usados[o.loja_id] ?? 0) >= porLoja) continue;
    usados[o.loja_id] = (usados[o.loja_id] ?? 0) + 1;
    amostra.push(o);
  }
  return amostra;
}

const num = (v) => String(v).replace('.', ',');

/** Documento em Markdown para o usuário conferir na Shopee. */
export function tabelaCalibracao({ amostra, coleta, cfg, dia = dataLocal() }) {
  const l = cfg.mineracao.lojas;
  const op = cfg.mineracao.oportunidade;
  const motivos = Object.entries(coleta.motivos).sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m}: ${n}`).join(' · ') || 'nenhum';
  return [
    '# Calibração da mineração (v2, Fase 2) — por lojas oficiais',
    '',
    `Gerada em ${dia}. Estratégia: lista de lojas oficiais (\`shopOfferV2\`, \`shopType: [1]\`, \`sortType: 2\` = maior comissão;`,
    `${coleta.lista.total} lojas em \`dados/lojas_oficiais.json\`, ${coleta.lista.do_cache ? 'do cache' : 'atualizada agora'} em ${coleta.lista.atualizado_em.slice(0, 10)})`,
    `→ produtos das ${coleta.lojas_lidas} lojas de maior comissão (\`productOfferV2\` com \`shopId\`, primeiro \`isAMSOffer: true\`,`,
    `até ${l.paginas_por_loja} páginas de 50 por loja) → posição do itemId dentro da loja → filtros.`,
    '',
    `- Produtos lidos: **${coleta.lidos}** · passaram nos filtros: **${coleta.aprovados.length}** · lançamentos entre eles: **${coleta.aprovados.filter((o) => o.lancamento).length}**`,
    `- Filtros: loja oficial · vendas ≤ ${op.vendas_maximas} (0 permitido) · comissão total ≥ ${op.comissao_minima_total_pct}% · nota ≥ ${num(op.nota_minima)} ou sem nota · sem título curto/repetitivo · fora do histórico`,
    `- Recusados por motivo: ${motivos}`,
    `- "Lançamento" = itemId no **top ${op.lancamento_top_pct}% mais recentes da loja** e ≤ ${op.vendas_maximas} vendas.`,
    `  A posição é entre os produtos **lidos** da loja (até ${l.paginas_por_loja * 50} por loja, dos dois modos de busca), não do catálogo inteiro.`,
    coleta.falhas.length ? `- ${coleta.falhas.length} página(s) não vieram (a API devolveu "System Error" intermitente) e foram puladas.` : null,
    '- O **bônus para comissão extra do vendedor** entra na pontuação (próximo passo); aqui ela só aparece na tabela.',
    '',
    '**Como conferir:** abra os links e anote na última coluna: quantas avaliações/vendas a página mostra, se parece',
    'lançamento recente da loja, se a página tem vídeos do produto e se é mesmo a loja oficial.',
    '',
    '| # | Loja | itemId | Posição na loja | Lanç. | Vendas | Nota | Comissão total | Extra do vendedor | Produto | Link | Sua conferência |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...amostra.map((o, i) => `| ${[
      i + 1,
      `${o.loja.replace(/\|/g, '/')} (${ROTULO_LOJA[o.loja_tipo] ?? o.loja_tipo})`,
      o.item_id,
      `top ${o.topo_pct}% mais recentes (${o.posicao_loja}º de ${o.total_loja})`,
      o.lancamento ? 'sim' : '—',
      o.vendas,
      o.nota ? num(o.nota) : 'sem nota',
      `${num(o.comissao_pct)}%`,
      o.comissao_vendedor_pct ? `${num(o.comissao_vendedor_pct)}%` : '—',
      o.nome.slice(0, 60).replace(/\|/g, '/') + (o.nome.length > 60 ? '…' : ''),
      `[abrir](${o.link_produto})`,
      '',
    ].join(' | ')}|`),
    '',
    '## Exemplos de títulos recusados (para conferir o filtro)',
    '',
    ...Object.entries(coleta.exemplos ?? {}).flatMap(([m, lista]) => [`**${m}:**`, ...lista.map((t) => `- ${t.slice(0, 120).replace(/\|/g, '/')}`), '']),
    '_A comissão é só para a pontuação da mineração — nunca aparece nos vídeos._',
    '',
  ].filter((x) => x !== null).join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const valor = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
  const cfg = carregarConfig();
  if (valor('--lojas')) cfg.mineracao.lojas.por_rodada = parseInt(valor('--lojas'), 10);
  const quantidade = parseInt(valor('--quantidade') ?? '20', 10);
  const coleta = await coletarOportunidades({ cfg, forcarLojas: args.includes('--atualizar-lojas'), aoLinha: (t) => log.info(t) });
  const amostra = escolherAmostra(coleta.aprovados, quantidade);
  const arq = path.join(RAIZ, 'docs', 'calibracao-fase2.md');
  writeFileSync(arq, tabelaCalibracao({ amostra, coleta, cfg }), 'utf8');
  console.log(`\n${coleta.lojas_lidas} lojas · ${coleta.lidos} produtos lidos · ${coleta.aprovados.length} aprovados · ${coleta.falhas.length} página(s) com falha`);
  console.log('Recusados:', JSON.stringify(coleta.motivos));
  console.log(`Amostra de ${amostra.length} → ${path.relative(RAIZ, arq)}`);
  for (const o of amostra) {
    console.log(`${o.item_id.padStart(12)} top ${String(o.topo_pct).padStart(3)}% (${o.posicao_loja}/${o.total_loja}) ${o.lancamento ? 'LANÇ' : '    '} · ${String(o.vendas).padStart(3)} vend · nota ${String(o.nota || '—').padEnd(3)} · ${o.comissao_pct}% (+${o.comissao_vendedor_pct}%) · ${o.loja.slice(0, 18)} · ${o.nome.slice(0, 40)}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    log.erro(e.stack ?? e.message);
    process.exit(1);
  });
}
