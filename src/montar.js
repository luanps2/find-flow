#!/usr/bin/env node
// CLI da montagem.
//   node src/montar.js <pasta-do-produto> [--refazer]
//   node src/montar.js --dia AAAA-MM-DD [--workers N] [--refazer]
// Retomada automática: versões que já têm final_vN.mp4 são puladas.
import path from 'node:path';
import { existsSync } from 'node:fs';
import { carregarConfig, RAIZ, pastaDoDia, pastaSaida } from './config.js';
import { executarMontagem } from './montagem.js';
import { log } from './log.js';

const USO = `Uso:
  node src/montar.js <pasta-do-produto> [--refazer]
  node src/montar.js --dia AAAA-MM-DD [--workers N] [--refazer]

  --workers N  quantos produtos montar ao mesmo tempo (padrão: config.json → workers)
  --refazer    gera de novo mesmo as versões que já têm final_vN.mp4`;

const ehData = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '');

function valorDe(args, flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

function tempo(ms) {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}min ${s % 60}s` : `${s}s`;
}

function imprimirResumo(resultados, postagem, inicio) {
  const aguardando = resultados.filter((r) => r.aguardando);
  const processados = resultados.filter((r) => !r.aguardando);
  const versoes = processados.flatMap((r) => r.versoes.map((v) => ({ ...v, pasta: r.pasta })));
  const gerados = versoes.filter((v) => v.ok && !v.pulada);
  const pulados = versoes.filter((v) => v.pulada);
  const falhasVersao = versoes.filter((v) => !v.ok);
  const falhasProduto = processados.filter((r) => !r.ok && r.versoes.length === 0);

  console.log('\n==================== RESUMO ====================');
  console.log(`Produtos: ${resultados.length}  (ok: ${processados.filter((r) => r.ok).length} | aguardando: ${aguardando.length} | com falha: ${processados.filter((r) => !r.ok).length})`);
  console.log(`Vídeos gerados agora: ${gerados.length}   já prontos (pulados): ${pulados.length}   falhas: ${falhasVersao.length + falhasProduto.length}`);
  for (const r of processados) {
    const partes = r.versoes.map((v) => (v.pulada ? `${v.id} já pronto` : v.ok ? `${v.id} ${v.duracao}s` : `${v.id} ERRO`));
    console.log(`  ${r.ok ? '✔' : '✘'} ${r.pasta}${partes.length ? ` — ${partes.join(', ')}` : ''}`);
  }
  if (falhasVersao.length || falhasProduto.length) {
    console.log('Falhas:');
    for (const f of falhasProduto) console.log(`  ✘ ${f.pasta} — ${f.erro.split('\n')[0]}`);
    for (const f of falhasVersao) console.log(`  ✘ ${f.pasta} [${f.id}] — ${f.erro.split('\n')[0]}`);
  }
  if (aguardando.length) {
    console.log('Aguardando (não são falhas):');
    for (const a of aguardando) console.log(`  … ${a.pasta} — ${a.aguardando}`);
  }
  if (postagem) console.log(`Para postar: ${postagem.videos} vídeo(s) em ${postagem.pasta}`);
  console.log(`Tempo total: ${tempo(Date.now() - inicio)}`);
  console.log('================================================');
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
    console.log(USO);
    process.exit(args.length === 0 ? 1 : 0);
  }

  const cfg = carregarConfig();
  const inicio = Date.now();
  const refazer = args.includes('--refazer');
  const workers = parseInt(valorDe(args, '--workers'), 10) || cfg.workers;
  let pastaDia = null;
  let pastas = null;

  if (args.includes('--dia')) {
    const dia = valorDe(args, '--dia');
    if (!ehData(dia)) {
      console.error(`Data inválida: "${dia ?? ''}". Use AAAA-MM-DD.\n\n${USO}`);
      process.exit(1);
    }
    pastaDia = pastaDoDia(dia);
  } else {
    const pasta = path.resolve(args.find((a) => !a.startsWith('--')) ?? '');
    if (!existsSync(pasta)) {
      console.error(`Pasta não encontrada: ${pasta}`);
      process.exit(1);
    }
    pastas = [pasta];
    if (ehData(path.basename(path.dirname(pasta)))) pastaDia = path.dirname(pasta);
  }

  let r;
  try {
    r = await executarMontagem({ cfg, pastaDia, pastas, workers, refazer, origem: 'terminal' });
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  const { resultados, postagem } = r;

  imprimirResumo(resultados, postagem, inicio);
  process.exit(resultados.every((r) => r.ok || r.aguardando) ? 0 : 1);
}

main().catch((e) => {
  log.erro(`Erro inesperado: ${e.stack ?? e.message}`);
  process.exit(1);
});
