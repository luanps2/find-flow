// Utilitários de imagem com ffmpeg: foto de referência reduzida, prancha do storyboard
// e as imagens/clipes de mentira do Modo teste (sem GPU).
import { mkdtempSync, copyFileSync, existsSync, writeFileSync, rmSync, renameSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ffmpeg } from './exec.js';

// drawtext precisa de um arquivo de fonte. Para evitar escapes de "C:\" no filtro,
// a fonte é copiada para uma pasta temporária usada como cwd do ffmpeg, e os
// textos vão em arquivos (textfile=) — assim acentos e aspas não precisam de escape.
const FONTES_SISTEMA = ['C:/Windows/Fonts/arialbd.ttf', 'C:/Windows/Fonts/arial.ttf'];

function pastaTemporaria() {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'findflow-'));
  const fonte = FONTES_SISTEMA.find((f) => existsSync(f));
  if (fonte) copyFileSync(fonte, path.join(tmp, 'fonte.ttf'));
  return { tmp, temFonte: !!fonte, limpar: () => rmSync(tmp, { recursive: true, force: true }) };
}

function texto(tmp, temFonte, id, conteudo, { tamanho, y, cor = 'white', borda = 0 }) {
  if (!temFonte || !conteudo) return '';
  writeFileSync(path.join(tmp, `t${id}.txt`), String(conteudo), 'utf8');
  const b = borda ? `:borderw=${borda}:bordercolor=black@0.8` : '';
  return `,drawtext=fontfile=fonte.ttf:textfile=t${id}.txt:fontsize=${tamanho}:fontcolor=${cor}${b}:x=(w-text_w)/2:y=${y}`;
}

/** Grava em arquivo temporário e renomeia no fim (nunca deixa imagem pela metade). */
async function gravarAtomico(saida, fn) {
  const ext = path.extname(saida);
  const tmp = `${saida.slice(0, -ext.length)}.tmp${ext}`;
  await fn(tmp);
  renameSync(tmp, saida);
}

/** Reduz a foto do produto (lado maior ≤ max) em JPG — referência leve para o ComfyUI. */
export async function prepararReferencia(arquivo, saida, max = 1024) {
  await gravarAtomico(saida, (tmp) => ffmpeg(['-i', arquivo, '-vf',
    `scale='if(gt(iw,ih),min(${max},iw),-2)':'if(gt(iw,ih),-2,min(${max},ih))',format=yuvj420p`,
    '-frames:v', '1', '-q:v', '3', tmp]));
}

const CORES = [['0xF1ECE4', '0x2F6B8A'], ['0xE6EEF2', '0xD9643A'], ['0xF4F1EA', '0x3E8E6A'], ['0xEFE7EE', '0x8A4F7D'], ['0xF3EFE0', '0xB08A2E'], ['0xE8F0EC', '0x4A6FA5']];

/** "Foto" de produto do Modo teste: fundo claro + caixa colorida + rótulo. */
export async function desenharFotoTeste(saida, { rotulo = '', indice = 0, w = 1080, h = 1080 } = {}) {
  saida = path.resolve(saida); // o ffmpeg roda numa pasta temporária: caminhos absolutos
  const { tmp, temFonte, limpar } = pastaTemporaria();
  try {
    const [fundo, cor] = CORES[indice % CORES.length];
    const bw = Math.round(Math.min(w, h) * 0.42);
    const bh = Math.round(bw * 1.25);
    const x = Math.round((w - bw) / 2);
    const y = Math.round((h - bh) / 2);
    const filtro = `color=c=${fundo}:s=${w}x${h},format=rgb24,` +
      `drawbox=x=${x + 18}:y=${y + 22}:w=${bw}:h=${bh}:color=black@0.12:t=fill,` +
      `drawbox=x=${x}:y=${y}:w=${bw}:h=${bh}:color=${cor}:t=fill,` +
      `drawbox=x=${x + Math.round(bw * 0.15)}:y=${y + Math.round(bh * 0.4)}:w=${Math.round(bw * 0.7)}:h=${Math.round(bh * 0.08)}:color=white@0.7:t=fill` +
      texto(tmp, temFonte, 1, 'FOTO DE TESTE', { tamanho: Math.round(w * 0.05), y: Math.round(h * 0.07), cor: '0x8A8A8A' }) +
      texto(tmp, temFonte, 2, rotulo.slice(0, 32).toUpperCase(), { tamanho: Math.round(w * 0.04), y: Math.round(h * 0.88), cor: '0x5A5A5A' });
    await gravarAtomico(saida, (t) => ffmpeg(['-f', 'lavfi', '-i', filtro, '-frames:v', '1', '-q:v', '2', t], { cwd: tmp }));
  } finally {
    limpar();
  }
}

/**
 * Imagem de storyboard do Modo teste (9:16): a foto do produto sobre um fundo
 * colorido, com "CENA N" — testa a esteira inteira sem a GPU.
 */
export async function desenharCenaTeste(saida, { foto, numero, w = 768, h = 1376 }) {
  saida = path.resolve(saida);
  foto = path.resolve(foto);
  const { tmp, temFonte, limpar } = pastaTemporaria();
  try {
    const [fundo] = CORES[(numero - 1) % CORES.length];
    const filtro =
      `color=c=${fundo}:s=${w}x${h}[bg];` +
      `[0:v]scale=${Math.round(w * 0.8)}:${Math.round(h * 0.5)}:force_original_aspect_ratio=decrease[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2,format=rgb24` +
      texto(tmp, temFonte, 1, `CENA ${numero} (TESTE)`, { tamanho: Math.round(w * 0.06), y: Math.round(h * 0.1), cor: '0x333333' });
    await gravarAtomico(saida, (t) => ffmpeg(['-i', foto, '-filter_complex', filtro, '-frames:v', '1', t], { cwd: tmp }));
  } finally {
    limpar();
  }
}

/** Clipe do Modo teste: zoom lento sobre a imagem (no lugar do clipe do ComfyUI). */
export async function desenharClipeTeste(saida, { imagem, segundos = 4, fps = 24 }) {
  const quadros = Math.round(segundos * fps);
  await gravarAtomico(saida, (t) => ffmpeg(['-i', imagem, '-filter_complex',
    `[0:v]scale=1440:2560:force_original_aspect_ratio=increase,crop=1440:2560,` +
    `zoompan=z='1+0.12*on/${quadros}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=${quadros}:s=720x1280:fps=${fps},format=yuv420p[v]`,
    '-map', '[v]', '-frames:v', String(quadros), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', t]));
}

/**
 * Prancha: as N imagens lado a lado (miniaturas 9:16), com número e o texto
 * da tela embaixo de cada uma → storyboard.jpg para revisar de uma vez.
 */
/** Quebra o texto em até `max` linhas de `largura` caracteres (corta com "…" se sobrar). */
export function quebrarLinhas(textoLivre, largura = 26, max = 3) {
  const linhas = [];
  let atual = '';
  for (const p of String(textoLivre ?? '').split(/\s+/).filter(Boolean)) {
    if (atual && `${atual} ${p}`.length > largura) {
      linhas.push(atual);
      atual = p;
    } else atual = atual ? `${atual} ${p}` : p;
  }
  if (atual) linhas.push(atual);
  if (linhas.length > max) {
    linhas.length = max;
    linhas[max - 1] = `${linhas[max - 1].slice(0, largura - 1)}…`;
  }
  return linhas;
}

/**
 * Prancha do storyboard: as imagens lado a lado, cada uma com o número da cena e a legenda (até 3 linhas)
 * numa faixa embaixo. A legenda NUNCA vai dentro da imagem.
 */
export async function gerarPrancha(saida, imagens, rotulos = [], numeros = null) {
  saida = path.resolve(saida); // o ffmpeg roda numa pasta temporária: caminhos absolutos
  imagens = imagens.map((i) => path.resolve(i));
  const { tmp, temFonte, limpar } = pastaTemporaria();
  try {
    const L = 360;
    const A = 640;
    const faixa = 150;
    const entradas = imagens.flatMap((img) => ['-i', img]);
    const partes = imagens.map((_, i) =>
      `[${i}:v]scale=${L}:${A}:force_original_aspect_ratio=increase,crop=${L}:${A},` +
      `pad=${L}:${A + faixa}:0:0:color=0x161A22,format=rgb24` +
      texto(tmp, temFonte, `n${i}`, `${numeros?.[i] ?? i + 1}`, { tamanho: 36, y: A + 8, cor: '0xFF5A36' }) +
      quebrarLinhas(rotulos[i]).map((l, k) => texto(tmp, temFonte, `r${i}_${k}`, l, { tamanho: 22, y: A + 54 + k * 30, cor: 'white' })).join('') +
      `,pad=${L + 8}:${A + faixa}:4:0:color=0x0E1117[p${i}]`);
    const pilha = imagens.length > 1
      ? `${imagens.map((_, i) => `[p${i}]`).join('')}hstack=inputs=${imagens.length}[v]`
      : '[p0]null[v]';
    await gravarAtomico(saida, (t) => ffmpeg([...entradas, '-filter_complex', [...partes, pilha].join(';'),
      '-map', '[v]', '-frames:v', '1', '-q:v', '3', t], { cwd: tmp }));
  } finally {
    limpar();
  }
}
