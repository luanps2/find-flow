#!/usr/bin/env node
// CALIBRAÇÃO da mineração (v2, Fase 2): rodada real (lojas oficiais → catálogo completo em rodízio →
// NOVOS → filtros → pontuação "oportunidade") e os N melhores para o usuário conferir na Shopee.
//
//   node src/calibracao.js [--quantidade 20] [--lojas 60] [--minutos 180] [--sem-claude] [--reler] [--atualizar-lojas]
//   --reler = relê só as lojas que já têm base (detecta NOVOS sem esperar o rodízio)
//   --dos-dados = sem a API: reaplica as regras sobre a última leitura guardada (dados/leitura.json) e refaz o ranking
//   → grava docs/calibracao-fase2.md
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carregarConfig, RAIZ } from './config.js';
import { coletarOportunidades, coletarDaLeitura } from './oportunidades.js';
import { ranquear, CRITERIO_POTENCIAL } from './pontuacao.js';
import { resumoCatalogos, textoNovo, origemNovo } from './catalogo.js';
import { nomeCategoria } from './feeds.js';
import { dataLocal, criarLog } from './log.js';

const log = criarLog('calibracao');
const num = (v) => String(v).replace('.', ',');
const cel = (t) => String(t ?? '').replace(/\|/g, '/');

/** Documento em Markdown para o usuário conferir na Shopee. */
export function tabelaCalibracao({ ranking, finalistas = ranking, coleta, cfg, aviso = null, quantidade = 20, dia = dataLocal(), abaixoPotencial = 0, titulo = null }) {
  const c = cfg.mineracao.catalogo;
  const op = cfg.mineracao.oportunidade;
  const p = cfg.mineracao.pontuacao_oportunidade;
  const lojas = coleta.rodada.lojas;
  const completas = lojas.filter((l) => l.completa);
  const resumo = Object.values(resumoCatalogos());
  const paginas = completas.map((l) => l.paginas);
  const media = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);
  const motivos = Object.entries(coleta.motivos).sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m}: ${n}`).join(' · ') || 'nenhum';
  const top = finalistas.slice(0, quantidade);
  return [
    titulo ?? '# Calibração da mineração (v2, Fase 2) — catálogo completo + pontuação',
    '',
    `Gerada em ${dia}. Lojas oficiais (\`shopOfferV2\`, \`shopType: [1]\` obrigatório, \`sortType: 2\`): ${coleta.lista.total} na lista.`,
    `Rodada: ${lojas.length} lojas em rodízio, leitura de TODAS as páginas (\`productOfferV2\` com \`shopId\`), ${coleta.rodada.minutos} min.`,
    '',
    '## Leitura e NOVOS',
    `- Lojas lidas até o fim nesta rodada: **${completas.length}** · interrompidas (continuam na próxima): ${lojas.length - completas.length}`,
    `- Páginas por loja (leitura completa): média **${media(paginas)}**, menor ${Math.min(...paginas, 0) || 0}, maior ${paginas.length ? Math.max(...paginas) : 0} · segundos por loja: média ${media(completas.map((l) => l.segundos))}`,
    `- Catálogos guardados: ${resumo.length} lojas (${resumo.filter((r) => r.base_completa).length} com base completa), ${resumo.reduce((a, r) => a + r.itens, 0)} itemIds conhecidos`,
    `- **NOVOS detectados nesta rodada: ${coleta.rodada.novos}** · itens desconhecidos com itemId antigo (não contados como NOVO): ${lojas.reduce((a, l) => a + (l.faltavam ?? 0), 0)}`,
    coleta.feed ? `- Feed DELTA: ${coleta.feed.linhas} linhas lidas (${coleta.feed.feeds.map((f) => `${f.nome}${f.completo ? '' : ' — incompleto'}`).join(', ') || 'já lido hoje'}) · ${coleta.feed.candidatos} candidato(s) nas lojas da lista com itemId acima da base · **${coleta.feed.novos} NOVO(S) · feed** · ${coleta.feed.categorias_novas} categoria(s) nova(s) com nome` : '- Feed DELTA: desligado',
    `- Produtos lidos: **${coleta.lidos}** · passaram nos filtros: **${coleta.aprovados.length}**`,
    `- Filtros: loja oficial · vendas ≤ ${op.vendas_maximas} · comissão total ≥ ${op.comissao_minima_total_pct}% · nota ≥ ${num(op.nota_minima)} ou sem nota · título quebrado · categorias bloqueadas · histórico · ignorados${op.novidade_obrigatoria !== false ? ` · **novidade obrigatória** (NOVO ou top ${op.novidade_max_pct}% mais recentes da loja)` : ''} · **bloqueios no título** (licenciados, infantis, saúde/estética)`,
    p.potencial.minimo ? `- **Potencial mínimo ${p.potencial.minimo}/10** para o ranking final${abaixoPotencial ? `: ${abaixoPotencial} produto(s) ficaram de fora (abaixo do mínimo ou não avaliados)` : ''}` : null,
    `- Recusados por motivo: ${motivos}`,
    coleta.falhas.length ? `- ${coleta.falhas.length} página(s) com "System Error" foram puladas.` : null,
    '',
    '## Pontuação (0–100)',
    `Comissão em R$ ${p.pesos.comissao_rs} (R$ ${p.comissao_rs_cheia} = cheio) · extra do vendedor ${p.pesos.extra_vendedor} (${p.extra_pct_cheio}% = cheio) · NOVO ${p.pesos.novo} · top ${op.topo_pct}% da loja ${p.pesos.topo_loja} · vendas ${p.pesos.vendas} (0 = cheio) · potencial ${p.pesos.potencial}.`,
    `Preço fora de R$ ${p.faixa_preco.min}–${p.faixa_preco.max} ×${num(p.faixa_preco.fora)} · nota da loja < ${num(p.nota_loja.minima)} ×${num(p.nota_loja.fator)}.`,
    `Potencial (Claude, ${p.potencial.quantidade} melhores, média de 0–10): ${CRITERIO_POTENCIAL.join('; ')}.`,
    aviso ? `> ⚠ ${aviso}` : null,
    '',
    `## Os ${top.length} melhores (no máximo ${p.max_por_loja} por loja)`,
    '',
    '| # | Pontos | Novidade | Origem | Produto | Loja | Categoria | Motivo | Potencial (por quê) | Link | Sua conferência |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...top.map((o, i) => `| ${[
      i + 1,
      o.pontuacao,
      textoNovo(o.novo_dias) ?? `top ${o.topo_pct}% da loja (${o.posicao_loja}º de ${o.total_loja})`,
      origemNovo(o.novo_dias != null ? o.novo_origem : null) ?? '—',
      cel(o.nome.slice(0, 60)) + (o.nome.length > 60 ? '…' : ''),
      cel(o.loja),
      cel(nomeCategoria((o.categorias ?? []).filter((c) => c && c !== '0').at(-1) ?? o.categoria)),
      cel(o.motivo),
      o.potencial != null ? `${num(o.potencial)} — ${cel(o.potencial_motivo)}` : '—',
      `[abrir](${o.link_produto})`,
      '',
    ].join(' | ')}|`),
    '',
    '## Lojas desta rodada',
    '',
    '| Loja | Leitura | Páginas | Segundos | Produtos | Conhecidos | NOVOS |',
    '|---|---|---|---|---|---|---|',
    ...lojas.map((l) => `| ${cel(l.loja)} | ${l.completa ? 'completa' : 'continua'} | ${l.paginas} | ${l.segundos} | ${l.lidos} | ${l.itens} | ${l.novos} |`),
    '',
    '_Preço e comissão servem só para escolher produtos — nunca aparecem nos vídeos._',
    '',
  ].filter((x) => x !== null).join('\n');
}

/**
 * Ranking a partir da última leitura guardada (sem a API; o Claude só dá o potencial) → docs/calibracao-fase2.md.
 * Usado pelo --dos-dados e pela agenda noturna (agenda.calibracao_apos_mineracao). Retorna { arquivo, top, aviso, aprovados }.
 */
export async function calibrarDosDados({ cfg, quantidade = 20, usarClaude = true, aoLinha = () => {}, prazo = null }) {
  const coleta = coletarDaLeitura({ cfg });
  if (!coleta) throw new Error('Não há leitura guardada (dados/leitura.json)');
  const { ranking, finalistas, aviso, abaixoPotencial } = await ranquear(coleta.aprovados, cfg, { usarClaude, aoLinha, prazo });
  const arquivo = path.join(RAIZ, 'docs', 'calibracao-fase2.md');
  writeFileSync(arquivo, tabelaCalibracao({ ranking, finalistas, coleta, cfg, aviso, quantidade, abaixoPotencial,
    titulo: `# Calibração da mineração — ranking com as regras da Parte B (leitura de ${coleta.leitura_de?.slice(0, 16).replace('T', ' ')})` }), 'utf8');
  return { arquivo, top: finalistas.slice(0, quantidade), aviso, aprovados: coleta.aprovados.length, lidos: coleta.lidos };
}

async function main() {
  const args = process.argv.slice(2);
  const valor = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
  const cfg = carregarConfig();
  if (valor('--lojas')) cfg.mineracao.catalogo.por_rodada = parseInt(valor('--lojas'), 10);
  if (valor('--minutos')) cfg.mineracao.catalogo.minutos = parseFloat(valor('--minutos'));
  const quantidade = parseInt(valor('--quantidade') ?? '20', 10);
  const coleta = args.includes('--dos-dados')
    ? coletarDaLeitura({ cfg })
    : await coletarOportunidades({ cfg, forcarLojas: args.includes('--atualizar-lojas'), soComBase: args.includes('--reler'), aoLinha: (t) => log.info(t) });
  if (!coleta) throw new Error('Não há leitura guardada (dados/leitura.json): rode uma leitura antes (sem --dos-dados).');
  if (coleta.leitura_de) log.info(`Usando a leitura guardada de ${coleta.leitura_de} (sem a API)`);
  const { ranking, finalistas, aviso, abaixoPotencial } = await ranquear(coleta.aprovados, cfg, { usarClaude: !args.includes('--sem-claude'), aoLinha: (t) => log.info(t) });
  const arq = path.join(RAIZ, 'docs', 'calibracao-fase2.md');
  writeFileSync(arq, tabelaCalibracao({ ranking, finalistas, coleta, cfg, aviso, quantidade, abaixoPotencial }), 'utf8');
  console.log(`\n${coleta.rodada.lojas.length} lojas · ${coleta.lidos} lidos · ${coleta.rodada.novos} NOVOS · ${coleta.aprovados.length} aprovados · ${coleta.rodada.minutos} min`);
  console.log('Recusados:', JSON.stringify(coleta.motivos));
  console.log(`Ranking → ${path.relative(RAIZ, arq)}`);
  for (const o of finalistas.slice(0, quantidade)) console.log(`${String(o.pontuacao).padStart(3)} · ${o.item_id} · ${o.motivo} · ${o.nome.slice(0, 40)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    log.erro(e.stack ?? e.message);
    process.exit(1);
  });
}
