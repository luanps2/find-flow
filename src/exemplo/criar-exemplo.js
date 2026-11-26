// Cria produtos de exemplo em saida/<hoje>/ com imagens PLACEHOLDER neutras
// (fundo claro + forma simples + rótulo "IMAGEM DE TESTE") geradas pelo ffmpeg,
// para validar a esteira sem material real.
//   node src/exemplo/criar-exemplo.js [--dia AAAA-MM-DD]
import { mkdirSync, writeFileSync, existsSync, readdirSync, copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RAIZ } from '../config.js';
import { ffmpeg } from '../exec.js';
import { dataLocal } from '../log.js';

const args = process.argv.slice(2);
const iDia = args.indexOf('--dia');
const dia = iDia >= 0 ? args[iDia + 1] : dataLocal();
const pastaDia = path.join(RAIZ, 'saida', dia);

const json = (arq, obj) => writeFileSync(arq, JSON.stringify(obj, null, 2) + '\n', 'utf8');

// O drawtext precisa de um arquivo de fonte. Para evitar escapes de "C:\" no
// filtro, a fonte é copiada para uma pasta temporária usada como cwd do ffmpeg.
const tmp = mkdtempSync(path.join(os.tmpdir(), 'exemplo-'));
const FONTE_SISTEMA = 'C:/Windows/Fonts/arialbd.ttf';
const temFonte = existsSync(FONTE_SISTEMA);
if (temFonte) copyFileSync(FONTE_SISTEMA, path.join(tmp, 'fonte.ttf'));

function texto(t, tamanho, y, cor = '0x5A5A5A') {
  return temFonte
    ? `,drawtext=fontfile=fonte.ttf:text='${t}':fontsize=${tamanho}:fontcolor=${cor}:x=(w-text_w)/2:y=${y}`
    : '';
}

/** "Produto" desenhado: caixa principal + tampa + sombra, centralizado. */
function formaProduto(w, h, cor, escala = 0.42) {
  const bw = Math.round(Math.min(w, h) * escala);
  const bh = Math.round(bw * 1.25);
  const x = Math.round((w - bw) / 2);
  const y = Math.round((h - bh) / 2);
  return [
    `drawbox=x=${x + 18}:y=${y + 22}:w=${bw}:h=${bh}:color=black@0.12:t=fill`, // sombra
    `drawbox=x=${x}:y=${y}:w=${bw}:h=${bh}:color=${cor}:t=fill`,
    `drawbox=x=${x + Math.round(bw * 0.2)}:y=${y - Math.round(bh * 0.12)}:w=${Math.round(bw * 0.6)}:h=${Math.round(bh * 0.14)}:color=${cor}@0.8:t=fill`,
    `drawbox=x=${x + Math.round(bw * 0.15)}:y=${y + Math.round(bh * 0.4)}:w=${Math.round(bw * 0.7)}:h=${Math.round(bh * 0.08)}:color=white@0.7:t=fill`,
  ].join(',');
}

async function placeholder({ w, h, fundo, cor, rotulo, saida, extra = [] }) {
  const f = Math.round(Math.min(w, h) * 0.055);
  const filtro =
    `color=c=${fundo}:s=${w}x${h},format=rgb24,${formaProduto(w, h, cor)}` +
    texto('IMAGEM DE TESTE', f, Math.round(h * 0.08), '0x8A8A8A') +
    texto(rotulo, f, Math.round(h * 0.86));
  await ffmpeg(['-f', 'lavfi', '-i', filtro, '-frames:v', '1', ...extra, saida], { cwd: tmp });
}

async function clipePlaceholder(saida) {
  // clipe de teste 16:9 (1920x1080), 6 s, padrão "testsrc" do ffmpeg:
  // serve para conferir que a cena "clipe" ocupa a tela inteira em 9:16
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc=s=1920x1080:r=30:d=6', '-c:v', 'libx264', '-preset', 'veryfast',
    '-pix_fmt', 'yuv420p', saida], { cwd: tmp });
}

async function produto1() {
  // Produto completo: clipe + fotos (3 proporções) + modelo
  const p = path.join(pastaDia, '001_fone-bluetooth-teste');
  for (const sub of ['fotos', 'clipes', 'modelo']) mkdirSync(path.join(p, sub), { recursive: true });

  await placeholder({ w: 1080, h: 1080, fundo: '0xF1ECE4', cor: '0x2F6B8A', rotulo: 'FOTO 1 - QUADRADA', saida: path.join(p, 'fotos', 'foto_1.jpg'), extra: ['-q:v', '2'] });
  await placeholder({ w: 1600, h: 900, fundo: '0xE6EEF2', cor: '0xD9643A', rotulo: 'FOTO 2 - HORIZONTAL', saida: path.join(p, 'fotos', 'foto_2.png') });
  await placeholder({ w: 1080, h: 1920, fundo: '0xF4F1EA', cor: '0x3E8E6A', rotulo: 'FOTO 3 - VERTICAL', saida: path.join(p, 'fotos', 'foto_3.webp'), extra: ['-c:v', 'libwebp'] });
  await placeholder({ w: 900, h: 1200, fundo: '0xEFE7EE', cor: '0x8A4F7D', rotulo: 'MODELO - 3x4', saida: path.join(p, 'modelo', 'modelo.jpg'), extra: ['-q:v', '2'] });
  await clipePlaceholder(path.join(p, 'clipes', 'gancho.mp4'));

  json(path.join(p, 'produto.json'), {
    nome: 'Fone Bluetooth Teste X1',
    preco: 'R$ 49,90',
    link_afiliado: 'https://s.shopee.com.br/exemplo123',
  });
  // Sem preço no roteiro (nem no vídeo): valores variam de anúncio para anúncio.
  const hashtags = ['#achadinhos', '#shopee', '#fonebluetooth', 'achadosdashopee'];
  json(path.join(p, 'roteiro.json'), {
    versoes: [
      {
        id: 'v1',
        voz: 'pt-BR-FranciscaNeural',
        cenas: [
          { tipo: 'clipe', texto_tela: 'Achado do dia!', narracao: 'Para tudo! Achei o fone que todo mundo está procurando.' },
          { tipo: 'foto', arquivo: 'foto_1.jpg', texto_tela: 'Bateria de 30 horas', narracao: 'Ele tem bateria de trinta horas e carrega rapidinho.' },
          { tipo: 'foto', arquivo: 'foto_2.png', texto_tela: 'Som potente', narracao: 'O grave é forte, e o cancelamento de ruído funciona de verdade.' },
          { tipo: 'modelo', texto_tela: 'Leve e confortável', narracao: 'É levinho, não aperta a orelha, dá pra usar o dia inteiro.' },
          { tipo: 'foto', arquivo: 'foto_3.webp', texto_tela: 'Link na descrição', narracao: 'O link está na descrição, corre que acaba!' },
        ],
        legenda_post: 'Achei o fone bluetooth com melhor custo-benefício da Shopee! 🎧 Bateria de 30h e som potente.',
        hashtags,
      },
      {
        id: 'v2',
        voz: 'pt-BR-AntonioNeural',
        cenas: [
          { tipo: 'clipe', texto_tela: 'Fone barato demais', narracao: 'Esse fone custa pouco e entrega muito, olha só.' },
          { tipo: 'modelo', texto_tela: 'Nem sente na orelha', narracao: 'É tão leve que você esquece que está usando.' },
          { tipo: 'foto', arquivo: 'foto_2.png', texto_tela: 'Cancela o barulho', narracao: 'Cancela o barulho da rua e o grave é forte.' },
          { tipo: 'foto', arquivo: 'foto_1.jpg', texto_tela: '30 horas de bateria', narracao: 'São trinta horas de bateria numa carga só.' },
          { tipo: 'foto', arquivo: 'foto_3.webp', texto_tela: 'Link na descrição', narracao: 'Garante o seu pelo link da descrição.' },
        ],
        legenda_post: 'Fone leve, com cancelamento de ruído e 30h de bateria 🎧 Achado da Shopee!',
        hashtags,
      },
    ],
  });
}

async function produto2() {
  // Nome com espaços e acentos; SEM clipe e SEM modelo → testa o "modo sem clipe"
  // (o gancho vira a melhor foto com zoom rápido; a cena de modelo usa outra foto)
  const p = path.join(pastaDia, '002_garrafa térmica ação');
  mkdirSync(path.join(p, 'fotos'), { recursive: true });
  await placeholder({ w: 1200, h: 800, fundo: '0xE8F0EE', cor: '0x2C7A7B', rotulo: 'GARRAFA - FRENTE', saida: path.join(p, 'fotos', 'garrafa frente.png') });
  await placeholder({ w: 1080, h: 1350, fundo: '0xF3EEE6', cor: '0xB5523B', rotulo: 'GARRAFA - LADO', saida: path.join(p, 'fotos', 'garrafa_lado.jpg'), extra: ['-q:v', '2'] });

  json(path.join(p, 'produto.json'), {
    nome: 'Garrafa Térmica Ação 1L',
    preco: 'R$ 39,90',
    link_afiliado: 'https://s.shopee.com.br/exemplo456',
  });
  json(path.join(p, 'roteiro.json'), {
    cenas: [
      { tipo: 'clipe', texto_tela: 'Gelada o dia todo', narracao: 'Sua água gelada o dia inteiro, sem gelo nenhum!' },
      { tipo: 'foto', texto_tela: 'Gelada por 24h', narracao: 'Essa garrafa térmica mantém a água gelada por vinte e quatro horas.' },
      { tipo: 'modelo', texto_tela: 'Cabe na mochila', narracao: 'É leve e cabe certinho na mochila ou na bolsa.' },
      { tipo: 'foto', texto_tela: 'Não vaza!', narracao: 'E não vaza mesmo. O link está na descrição!' },
    ],
    legenda_post: 'Garrafa térmica que não vaza e mantém gelado o dia todo ❄️',
    hashtags: '#achadinhos #shopee #garrafatermica',
  });
}

async function musicaTeste() {
  const pasta = path.join(RAIZ, 'assets', 'musicas');
  mkdirSync(pasta, { recursive: true });
  if (readdirSync(pasta).length > 0) return;
  // acorde simples com pulsação — só para testar volume e ducking
  const expr =
    '0.18*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*2*t))+0.12*sin(2*PI*277.18*t)+0.1*sin(2*PI*329.63*t)*(0.5+0.5*sin(2*PI*0.5*t))';
  await ffmpeg(['-f', 'lavfi', '-i', `aevalsrc='${expr}|${expr}':s=44100:d=40`, '-c:a', 'aac', '-b:a', '128k',
    path.join(pasta, 'musica-teste.m4a')]);
}

try {
  console.log(`Criando exemplos em ${pastaDia}`);
  await produto1();
  await produto2();
  await musicaTeste();
  console.log(`Pronto. Agora rode:\n  node src/montar.js --dia ${dia}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
