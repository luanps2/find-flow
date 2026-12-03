// Renderiza cada cena como um mp4 MUDO em 1080x1920 @ 30fps, com
// número exato de quadros (para a soma das cenas bater com a narração).
//  - clipe: corta / congela o último quadro até a duração
//  - foto (imagem do storyboard ou foto do produto): Ken Burns (zoompan) com fundo desfocado
import { ffmpeg, duracaoMidia } from './exec.js';

/** Fundo desfocado (cover) + imagem inteira por cima (contain), em LxA. */
/**
 * Imagem em TELA CHEIA: amplia até cobrir 9:16 e corta o excesso (centro). Pedido do usuário (2026-12-01): nunca a
 * foto "em quadro", pequena com fundo desfocado — parecia colagem.
 */
function filtroComposicao(L, A) {
  return [`scale=${L}:${A}:force_original_aspect_ratio=increase:flags=lanczos,crop=${L}:${A}`];
}

/**
 * Gancho sem clipe: zoom RÁPIDO no primeiro instante (ease-out) até ~80% do
 * zoom final, depois continua devagar até o zoom final.
 */
function movimentoGancho(quadros, cfg) {
  const g = cfg.gancho_sem_clipe;
  const N = Math.max(quadros - 1, 1);
  const F1 = Math.max(1, Math.round(g.duracao_zoom_seg * cfg.video.fps));
  const Zf = g.zoom_final;
  const Z1 = (1 + (Zf - 1) * 0.8).toFixed(4);
  return {
    z: `if(lt(on,${F1}),1+(${Z1}-1)*(1-pow(1-on/${F1},3)),${Z1}+(${Zf}-${Z1})*(on-${F1})/max(${N}-${F1},1))`,
    x: '(iw-iw/zoom)/2',
    y: '(ih-ih/zoom)/2',
  };
}

/** Expressões do zoompan; alterna 4 movimentos conforme o índice da cena. */
function movimentoKenBurns(indice, quadros, zoomMax) {
  const N = Math.max(quadros - 1, 1);
  const p = `(on/${N})`;
  const e = `(${p}*${p}*(3-2*${p}))`; // suavização (ease in-out)
  const Z = zoomMax.toFixed(4);
  const cx = `(iw-iw/zoom)/2`;
  const cy = `(ih-ih/zoom)/2`;
  switch (indice % 4) {
    case 0: return { z: `1+(${Z}-1)*${e}`, x: cx, y: cy };               // aproxima no centro
    case 1: return { z: `${Z}-(${Z}-1)*${e}`, x: cx, y: cy };             // afasta do centro
    case 2: return { z: `${Z}`, x: `(iw-iw/zoom)*${e}`, y: cy };          // pan esquerda → direita
    default: return { z: `1+(${Z}-1)*${e}`, x: cx, y: `(ih-ih/zoom)*0.25*(1-${e})` }; // aproxima subindo
  }
}

function argsCodificacaoIntermediaria(cfg) {
  return ['-an', '-c:v', 'libx264', '-preset', cfg.video.preset, '-crf', '17', '-pix_fmt', 'yuv420p', '-r', String(cfg.video.fps)];
}

/**
 * "Zoom punch": nos primeiros instantes da cena a imagem entra ampliada
 * e volta rapidamente ao normal (efeito de corte seco usado no TikTok).
 * Retorna '' quando não se aplica.
 */
function filtroZoomPunch(cfg, aplicar, abertura = false) {
  const t = cfg.transicao;
  const g = cfg.gancho ?? {};
  // abertura do vídeo: punch próprio do gancho (vale com qualquer tipo de transição)
  const doGancho = abertura && g.zoom_punch;
  if (!doGancho && (!aplicar || t.tipo !== 'zoom_punch')) return '';
  const { largura: L, altura: A } = cfg.video;
  const d = doGancho ? g.punch_duracao_seg : t.duracao_seg;
  const z = doGancho ? g.punch_intensidade : t.zoom_punch_intensidade;
  // fator: (1+z) no início → 1 em "d" segundos, com desaceleração
  const f = `(1+${z}*pow(max(0,1-t/${d}),2))`; // vírgulas ok: a expressão vai entre aspas simples
  return `,scale=w='trunc(${L}*${f}/2)*2':h='trunc(${A}*${f}/2)*2':eval=frame,crop=${L}:${A}`;
}

/** Cena final (CTA) com imagem: afasta devagar de 108% para 100% — termina mostrando o look/produto inteiro. */
function movimentoFinal(quadros, zoom = 1.08) {
  const N = Math.max(quadros - 1, 1);
  const p = `(on/${N})`;
  return { z: `${zoom}-(${zoom}-1)*(${p}*${p}*(3-2*${p}))`, x: '(iw-iw/zoom)/2', y: '(ih-ih/zoom)/2' };
}

async function cenaImagem({ arquivo, indice, quadros, saida, cfg, punch, gancho, final = false, look = '' }) {
  const { largura: L, altura: A, fps } = cfg.video;
  // Trabalha em 2x a resolução final para o zoompan não "tremer".
  const L2 = L * 2;
  const A2 = A * 2;
  const m = gancho ? movimentoGancho(quadros, cfg) : final ? movimentoFinal(quadros) : movimentoKenBurns(indice, quadros, cfg.ken_burns.zoom_maximo);
  const comp = filtroComposicao(L2, A2);
  comp[0] = `[0:v]format=rgba,${comp[0]}`;
  const filtro = [
    ...comp.slice(0, -1),
    `${comp.at(-1)},format=yuv420p,` +
      `zoompan=z='${m.z}':x='${m.x}':y='${m.y}':d=${quadros}:s=${L}x${A}:fps=${fps}` +
      `${filtroZoomPunch(cfg, punch)}${look ? `,${look}` : ''},setsar=1,format=yuv420p[v]`,
  ].join(';');

  await ffmpeg(['-i', arquivo, '-filter_complex', filtro, '-map', '[v]', '-frames:v', String(quadros),
    ...argsCodificacaoIntermediaria(cfg), saida]);
}

/** Clipe em TELA CHEIA: scale + crop para 1080x1920 (sem fundo desfocado). */
async function cenaClipe({ arquivo, quadros, duracao, saida, cfg, punch, abertura = false, look = '' }) {
  const { largura: L, altura: A, fps } = cfg.video;
  // clipe mais curto que a cena: desacelera até 1,3× (nunca quadro congelado, regra do editor); só passa disso congela
  let lento = 1;
  let sobra = 0;
  try {
    const d = await duracaoMidia(arquivo);
    if (d > 0 && d < duracao) lento = Math.min(1.3, duracao / d);
    sobra = d > 0 ? duracao - d * lento : 0;
  } catch { /* sem duração: segue sem desacelerar */ }
  // cena mais longa que o clipe (ex.: herdou a fala de uma cena removida): o trecho além do clipe ganha um push-in
  // lento sobre o último quadro (Ken Burns), em vez de ficar congelado — "nada parado por mais de 3 s"
  const T0 = Math.max(0, duracao - sobra);
  const empurra = sobra > 0.15
    ? `,zoompan=z='if(lt(ot,${T0.toFixed(3)}),1,1+0.06*(ot-${T0.toFixed(3)})/${sobra.toFixed(3)})':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${L}x${A}:fps=${fps}`
    : '';
  const filtro =
    `[0:v]${lento > 1.001 ? `setpts=${lento.toFixed(4)}*PTS,` : ''}fps=${fps},scale=${L}:${A}:force_original_aspect_ratio=increase:flags=lanczos,crop=${L}:${A},` +
    // tpad estende o último quadro caso o clipe seja mais curto que a narração (com o push-in acima, não fica parado)
    `tpad=stop_mode=clone:stop_duration=${(duracao + 1).toFixed(3)}${empurra}` +
    `${filtroZoomPunch(cfg, punch, abertura)}${look ? `,${look}` : ''},setsar=1,format=yuv420p[v]`;

  await ffmpeg(['-i', arquivo, '-filter_complex', filtro, '-map', '[v]', '-frames:v', String(quadros),
    ...argsCodificacaoIntermediaria(cfg), saida]);
}

/**
 * punch: zoom punch no início (todas as cenas menos a primeira, quando a transição é "zoom_punch").
 * A abertura (cena 1) com clipe ganha o punch do gancho (cfg.gancho); com foto, o zoom rápido do gancho.
 */
export async function renderizarCena({ cena, indice, quadros, duracao, saida, cfg, look = '' }) {
  const punch = indice > 0;
  if (cena.tipo === 'clipe') {
    await cenaClipe({ arquivo: cena.caminho, quadros, duracao, saida, cfg, punch, abertura: indice === 0, look });
  } else {
    await cenaImagem({ arquivo: cena.caminho, indice, quadros, saida, cfg, punch, gancho: !!cena.gancho, final: !!cena.final, look });
  }
}
