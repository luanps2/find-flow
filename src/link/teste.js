// MODO TESTE do modo "Por link": produto de exemplo e clipes falsos (mp4 de verdade, feitos pelo ffmpeg), sem rede
// e sem GPU — para as fases seguintes (montagem, análise, lote, painel) testarem o fluxo inteiro em segundos.
// Os clipes variam de propósito: origens diferentes, vertical e horizontal, durações de 2 a 6 s e um com
// "marca d'água" de terceiros (para conferir que o automático o deixa de fora).
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { ffmpeg } from '../exec.js';
import { criarProduto, criarClipe } from './tipos.js';

const NOMES_TESTE = [
  ['Mini Processador de Alimentos Elétrico Recarregável USB 250ml', 'casa'],
  ['Organizador de Gaveta Ajustável Kit 8 Peças', 'organizacao'],
  ['Fone de Ouvido Bluetooth 5.3 com Cancelamento de Ruído', 'tech'],
  ['Escova Removedora de Pelos para Pet Autolimpante', 'pet'],
];

const hash = (s) => createHash('sha1').update(String(s)).digest('hex');

/** Produto de exemplo, determinístico pelo link (o mesmo link → o mesmo produto). */
export function produtoTeste(link = 'https://s.shopee.com.br/teste') {
  const h = hash(link);
  const [nome, nicho] = NOMES_TESTE[parseInt(h.slice(0, 2), 16) % NOMES_TESTE.length];
  return criarProduto({ itemId: `9${parseInt(h.slice(2, 10), 16)}`, shopId: `8${parseInt(h.slice(10, 16), 16)}`, nome, nicho, link, desconto: 0, teste: true });
}

/** Clipes do teste: [origem, largura, altura, segundos, marcaDagua]. */
const MOLDES = [
  ['anuncio', 540, 960, 6, false],
  ['anuncio', 540, 960, 4, false],
  ['avaliacao', 540, 960, 3, false],
  ['avaliacao', 960, 540, 3, false],
  ['youtube', 540, 960, 5, true],
  ['youtube', 960, 540, 4, false],
  ['enviado', 540, 960, 2, false],
];
// uma cor por origem (hue do testsrc2), para reconhecer de onde veio na folha de contato
const MATIZ = { anuncio: 0, avaliacao: 120, youtube: 240, enviado: 60 };

/**
 * Gera `quantidade` clipes falsos em `pasta` (mp4 H.264, 30 fps, sem áudio) e a foto principal (foto1.jpg).
 * Retorna { fotos: [arquivo], clipes: [Clipe] }.
 */
export async function gerarClipesTeste(produto, { pasta, quantidade = MOLDES.length } = {}) {
  mkdirSync(pasta, { recursive: true });
  const foto = path.join(pasta, 'foto1.jpg');
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=800x800:d=1', '-vf', 'hue=h=30', '-frames:v', '1', foto]);
  const clipes = [];
  for (let i = 0; i < quantidade; i++) {
    const [origem, largura, altura, seg, marca] = MOLDES[i % MOLDES.length];
    const id = `teste_${String(i + 1).padStart(2, '0')}_${origem}`;
    const arquivo = path.join(pasta, `${id}.mp4`);
    await ffmpeg(['-f', 'lavfi', '-i', `testsrc2=s=${largura}x${altura}:r=30:d=${seg}`,
      '-vf', `hue=h=${MATIZ[origem]}`, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-an', arquivo]);
    clipes.push(criarClipe({ id, origem, arquivo, inicio: 0, fim: seg, largura, altura, nota: null, marcaDagua: marca }));
  }
  return { fotos: [foto], clipes, produto: { ...produto, fotos: [foto] } };
}
