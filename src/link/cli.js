// Terminal do modo por link (fase L1): lê os produtos dos links e baixa fotos e vídeo do vendedor.
//   node src/link/cli.js [--dia AAAA-MM-DD] [--teste] <link> [<link> …]
//   (os links também podem vir num arquivo: --arquivo links.txt, um por linha)
import { readFileSync } from 'node:fs';
import { carregarConfig, pastaDoDia } from '../config.js';
import { dataLocal } from '../log.js';
import { extrairLinks } from './links.js';
import { adicionarLinks } from './adicionar.js';

async function main() {
  const args = process.argv.slice(2);
  const valor = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
  const dia = valor('--dia') ?? dataLocal();
  const teste = args.includes('--teste');
  const arquivo = valor('--arquivo');
  const texto = [...args.filter((a, i) => !a.startsWith('--') && !['--dia', '--arquivo'].includes(args[i - 1])), arquivo ? readFileSync(arquivo, 'utf8') : ''].join('\n');
  const links = extrairLinks(texto);
  if (!links.length) { console.log('Nenhum link da Shopee encontrado.'); return 1; }
  const cfg = carregarConfig();
  const r = await adicionarLinks(links, { pastaDia: pastaDoDia(dia, cfg), cfg, teste, aoLinha: (l) => console.log(`  ${l}`) });
  console.log('\nResultado:');
  for (const x of r) {
    if (!x.ok) { console.log(`✘ ${x.link}\n   ${x.erro}`); continue; }
    const p = x.produto;
    const v = p.video_vendedor;
    console.log(`✔ ${x.link}`);
    console.log(`   tipo: ${x.tipoLink} · itemId ${p.itemId} · dados: ${x.origem} · nicho ${p.nicho}`);
    console.log(`   ${p.nome}`);
    console.log(`   fotos: ${p.fotos.length} · vídeo do vendedor: ${v ? `sim, ${v.duracao} s, ${v.largura}x${v.altura}` : 'não'} · páginas: ${x.paginasDepois - x.paginasAntes} (hoje ${x.paginasDepois})`);
    console.log(`   meu link: ${p.link}`);
    for (const a of x.avisos ?? []) console.log(`   ! ${a}`);
    console.log(`   pasta: ${x.pasta}`);
  }
  return r.every((x) => x.ok) ? 0 : 1;
}

main().then((c) => { process.exitCode = c; }).catch((e) => { console.error(e.message); process.exitCode = 1; });
