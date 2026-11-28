// Renderiza cada cena como um mp4 MUDO em 1080x1920 @ 30fps, com
// número exato de quadros (para a soma das cenas bater com a narração).
//  - clipe: corta / congela o último quadro até a duração
//  - foto / modelo: Ken Burns (zoompan) com fundo desfocado
import { ffmpeg } from './exec.js';

/** Fundo desfocado (cover) + imagem inteira por cima (contain), em LxA. */
function filtroComposicao(L, A, cfg) {
  const { intensidade, brilho } = cfg.fundo_desfocado;
  // O desfoque é feito em 1/4 da resolução (muito mais rápido) e depois ampliado.
  const bl = Math.round(L / 4 / 2) * 2;
  const ba = Math.round(A / 4 / 2) * 2;
  return [
    `split=2[bgin][fgin]`,
    `[bgin]scale=${bl}:${ba}:force_original_aspect_ratio=increase,crop=${bl}:${ba},` +
      `gblur=sigma=${intensidade},eq=brightness=${brilho}:saturation=1.15,scale=${L}:${A}[bg]`,
    `[fgin]scale=${L}:${A}:force_original_aspect_ratio=decrease:force_divisible_by=2[fg]`,
    `[bg][fg]overlay=(W-w)/2:(H-h)/2`,
  ];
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
function filtroZoomPunch(cfg, aplicar) {
  const t = cfg.transicao;
  if (!aplicar || t.tipo !== 'zoom_punch') return '';
  const { largura: L, altura: A } = cfg.video;
  const d = t.duracao_seg;
  const z = t.zoom_punch_intensidade;
  // fator: (1+z) no início → 1 em "d" segundos, com desaceleração
  const f = `(1+${z}*pow(max(0,1-t/${d}),2))`; // vírgulas ok: a expressão vai entre aspas simples
  return `,scale=w='trunc(${L}*${f}/2)*2':h='trunc(${A}*${f}/2)*2':eval=frame,crop=${L}:${A}`;
}

async function cenaImagem({ arquivo, indice, quadros, saida, cfg, punch, gancho }) {
  const { largura: L, altura: A, fps } = cfg.video;
  // Trabalha em 2x a resolução final para o zoompan não "tremer".
  const L2 = L * 2;
  const A2 = A * 2;
  const m = gancho ? movimentoGancho(quadros, cfg) : movimentoKenBurns(indice, quadros, cfg.ken_burns.zoom_maximo);
  const comp = filtroComposicao(L2, A2, cfg);
  comp[0] = `[0:v]format=rgba,${comp[0]}`;
  const filtro = [
    ...comp.slice(0, -1),
    `${comp.at(-1)},format=yuv420p,` +
      `zoompan=z='${m.z}':x='${m.x}':y='${m.y}':d=${quadros}:s=${L}x${A}:fps=${fps}` +
      `${filtroZoomPunch(cfg, punch)},setsar=1,format=yuv420p[v]`,
  ].join(';');

  await ffmpeg(['-i', arquivo, '-filter_complex', filtro, '-map', '[v]', '-frames:v', String(quadros),
    ...argsCodificacaoIntermediaria(cfg), saida]);
}

/** Clipe em TELA CHEIA: scale + crop para 1080x1920 (sem fundo desfocado). */
async function cenaClipe({ arquivo, quadros, duracao, saida, cfg, punch, inicio = 0 }) {
  const { largura: L, altura: A, fps } = cfg.video;
  const filtro =
    `[0:v]fps=${fps},scale=${L}:${A}:force_original_aspect_ratio=increase,crop=${L}:${A},` +
    // tpad congela o último quadro caso o clipe seja mais curto que a narração
    `tpad=stop_mode=clone:stop_duration=${(duracao + 1).toFixed(3)}` +
    `${filtroZoomPunch(cfg, punch)},setsar=1,format=yuv420p[v]`;

  const entrada = inicio > 0 ? ['-ss', String(inicio)] : [];
  await ffmpeg([...entrada, '-i', arquivo, '-filter_complex', filtro, '-map', '[v]', '-frames:v', String(quadros),
    ...argsCodificacaoIntermediaria(cfg), saida]);
}

/** @param punch aplicar zoom punch no início (todas as cenas menos a primeira) */
export async function renderizarCena({ cena, indice, quadros, duracao, saida, cfg }) {
  const punch = indice > 0;
  if (cena.tipo === 'clipe') {
    // inicio_clipe = de onde começar o clipe (campo "inicio" do roteiro); NÃO é o início na linha do tempo
    await cenaClipe({ arquivo: cena.caminho, quadros, duracao, saida, cfg, punch, inicio: Number(cena.inicio_clipe) || 0 });
  } else {
    await cenaImagem({ arquivo: cena.caminho, indice, quadros, saida, cfg, punch, gancho: !!cena.gancho });
  }
}
