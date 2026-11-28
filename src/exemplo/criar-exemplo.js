// Cria 2 produtos de exemplo no dia (fotos de teste + roteiro storyboard de teste),
// para conferir a MONTAGEM sem GPU e sem Claude. As cenas sem imagem do storyboard
// usam as fotos do produto (Ken Burns) — é o mesmo fallback de quando o ComfyUI falha.
// Também cria uma música de teste se assets/musicas estiver vazia.
//   node src/exemplo/criar-exemplo.js [--dia AAAA-MM-DD]
// Para a esteira inteira sem GPU, use o Modo teste: node src/produzir.js --teste
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { RAIZ, pastaDoDia } from '../config.js';
import { ffmpeg } from '../exec.js';
import { dataLocal } from '../log.js';
import { criarProdutos } from '../novo.js';
import { desenharFotoTeste } from '../imagens.js';
import { roteiroTeste } from '../roteiro_teste.js';
import { atualizarMaterial } from '../status.js';

const args = process.argv.slice(2);
const iDia = args.indexOf('--dia');
const dia = iDia >= 0 ? args[iDia + 1] : dataLocal();
const pastaDia = pastaDoDia(dia);

const EXEMPLOS = [
  {
    nome: 'Fone Bluetooth Teste X1',
    link_afiliado: 'https://s.shopee.com.br/exemplo123',
    observacoes: 'bateria de 30 horas, cancelamento de ruído, mais de 5 mil vendidos',
    fotos: [{ w: 1080, h: 1080 }, { w: 1600, h: 900 }, { w: 1080, h: 1920 }],
  },
  {
    // nome com espaços e acentos: testa caminhos no Windows
    nome: 'Garrafa Térmica Ação 1L',
    link_afiliado: 'https://s.shopee.com.br/exemplo456',
    observacoes: 'mantém gelado por 24 horas, não vaza',
    fotos: [{ w: 1200, h: 800 }, { w: 1080, h: 1350 }],
  },
];

async function musicaTeste() {
  const pasta = path.join(RAIZ, 'assets', 'musicas');
  mkdirSync(pasta, { recursive: true });
  if (readdirSync(pasta).some((n) => !n.startsWith('.'))) return;
  // acorde simples com pulsação — só para testar volume e ducking
  const expr =
    '0.18*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*2*t))+0.12*sin(2*PI*277.18*t)+0.1*sin(2*PI*329.63*t)*(0.5+0.5*sin(2*PI*0.5*t))';
  await ffmpeg(['-f', 'lavfi', '-i', `aevalsrc='${expr}|${expr}':s=44100:d=40`, '-c:a', 'aac', '-b:a', '128k',
    path.join(pasta, 'musica-teste.m4a')]);
}

console.log(`Criando exemplos em ${pastaDia}`);
const { criados, repetidos } = criarProdutos(
  EXEMPLOS.map((e) => ({ nome: e.nome, preco: '', link_afiliado: e.link_afiliado, observacoes: e.observacoes, extras: { teste: true } })),
  pastaDia,
);
for (const pasta of criados) {
  const ex = EXEMPLOS.find((e) => path.basename(pasta).includes(e.nome.split(' ')[0].toLowerCase())) ?? EXEMPLOS[0];
  for (const [i, f] of ex.fotos.entries()) {
    await desenharFotoTeste(path.join(pasta, 'fotos', `foto${i + 1}.jpg`), { rotulo: ex.nome, indice: i, w: f.w, h: f.h });
  }
  writeFileSync(path.join(pasta, 'roteiro.json'), JSON.stringify(roteiroTeste({ nome: ex.nome, observacoes: ex.observacoes }, 2), null, 2) + '\n', 'utf8');
  atualizarMaterial(pasta);
  console.log(`  ${path.basename(pasta)}`);
}
for (const r of repetidos) console.log(`  já existia: ${r}`);
await musicaTeste();
console.log(`Pronto. Agora rode:\n  node src/montar.js --dia ${dia}`);
