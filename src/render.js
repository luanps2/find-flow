// Junta tudo: concatena as cenas, monta a trilha de narração, mistura a
// música com ducking e queima as legendas ASS → final.mp4
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ffmpeg, executar, infoVideo } from './exec.js';

const EXT_MUSICA = new Set(['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.flac', '.opus']);

/** Músicas da pasta, em ordem embaralhada (cada versão pega uma diferente). */
export function listarMusicas(cfg) {
  if (!cfg.musica.ativa || !existsSync(cfg.musica.pasta)) return [];
  const arqs = readdirSync(cfg.musica.pasta)
    .filter((n) => EXT_MUSICA.has(path.extname(n).toLowerCase()))
    .map((n) => path.join(cfg.musica.pasta, n));
  for (let i = arqs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arqs[i], arqs[j]] = [arqs[j], arqs[i]];
  }
  return arqs;
}

export function sortearMusica(cfg) {
  return listarMusicas(cfg)[0] ?? null;
}

/** Uma trilha única de narração: cada áudio completado com silêncio até a duração da cena. */
export async function montarNarracao({ audios, duracoes, saida, cwd }) {
  const entradas = audios.flatMap((a) => ['-i', a]);
  const partes = audios.map((_, i) =>
    `[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${duracoes[i].toFixed(4)},asetpts=N/SR/TB[a${i}]`);
  const concat = audios.map((_, i) => `[a${i}]`).join('') + `concat=n=${audios.length}:v=0:a=1[a]`;
  await ffmpeg([...entradas, '-filter_complex', [...partes, concat].join(';'), '-map', '[a]', '-c:a', 'pcm_s16le', saida], { cwd });
}

/**
 * Render final. Roda com cwd = pasta de trabalho para que o filtro "ass"
 * receba só nomes relativos (evita problemas de C:\, espaços e acentos
 * dentro do filtergraph no Windows).
 */
const FMT_A = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';

/**
 * Mixagem de áudio em etapa SEPARADA do vídeo (só áudio → wav).
 * Motivo: com vídeo concatenado + amix/sidechaincompress no mesmo comando,
 * o ffmpeg perdia trechos de áudio nas trocas de cena.
 *   1) narração + música com ducking → mix_bruto.wav
 *   2) loudness em duas passadas (mede → aplica ganho linear) → mix.wav
 */
export async function mixarAudio({ trabalho, narracao, musica, duracaoTotal, cfg }) {
  const T = duracaoTotal.toFixed(3);
  const bruto = path.join(trabalho, 'mix_bruto.wav');
  const final = path.join(trabalho, 'mix.wav');

  const args = ['-i', narracao];
  let filtro;
  if (musica) {
    const m = cfg.musica;
    const d = m.ducking;
    const fade = Math.min(m.fade_saida_seg, duracaoTotal / 2);
    args.push('-stream_loop', '-1', '-i', musica);
    filtro = [
      `[0:a]${FMT_A},volume=${cfg.volume_narracao},asplit=2[voz][sc]`,
      `[1:a]${FMT_A},atrim=0:${T},asetpts=N/SR/TB,volume=${m.volume},` +
        `afade=t=in:st=0:d=0.5,afade=t=out:st=${(duracaoTotal - fade).toFixed(3)}:d=${fade.toFixed(3)}[mus]`,
      `[mus][sc]sidechaincompress=threshold=${d.limiar}:ratio=${d.razao}:attack=${d.ataque_ms}:release=${d.liberacao_ms}[musd]`,
      `[voz][musd]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`,
    ].join(';');
  } else {
    filtro = `[0:a]${FMT_A},volume=${cfg.volume_narracao}[a]`;
  }
  await ffmpeg([...args, '-filter_complex', filtro, '-map', '[a]', '-t', T, '-c:a', 'pcm_s16le', bruto]);

  if (!cfg.loudness_lufs) {
    await ffmpeg(['-i', bruto, '-af', 'alimiter=limit=0.95', '-c:a', 'pcm_s16le', final]);
    return final;
  }

  // 1ª passada: medição
  const alvo = `I=${cfg.loudness_lufs}:TP=-1.5:LRA=11`;
  const { stderr } = await executar('ffmpeg', ['-hide_banner', '-nostdin', '-i', bruto,
    '-af', `loudnorm=${alvo}:print_format=json`, '-f', 'null', '-']);
  const json = stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1);
  const med = JSON.parse(json);

  // 2ª passada: ganho linear (sem "bombear" o volume)
  await ffmpeg(['-i', bruto, '-af',
    `loudnorm=${alvo}:measured_I=${med.input_i}:measured_TP=${med.input_tp}:measured_LRA=${med.input_lra}` +
      `:measured_thresh=${med.input_thresh}:offset=${med.target_offset}:linear=true,aresample=48000`,
    '-c:a', 'pcm_s16le', final]);
  return final;
}

/** A transição xfade está ativa? (precisa de 2+ cenas) */
export function usaXfade(cfg, totalCenas) {
  return cfg.transicao.tipo === 'xfade' && totalCenas > 1 && cfg.transicao.duracao_seg > 0;
}

/**
 * Render final: vídeo (cenas + transições + legendas) + áudio já mixado.
 * @param inicios início de cada cena (s) na linha do tempo final.
 *
 * Com xfade, cada cena (menos a última) foi renderizada com "duracao_seg" a mais
 * no fim; a transição começa exatamente no início da cena seguinte, então os
 * tempos da narração e das legendas não mudam.
 */
export async function renderizarFinal({ trabalho, arquivosCenas, inicios, audio, duracaoTotal, temFontes, saida, cfg }) {
  const filtroAss = `ass=legendas.ass${temFontes ? ':fontsdir=fontes' : ''}`;
  const nomes = arquivosCenas.map((a) => path.basename(a));
  let entradas;
  let filtro;
  let idxAudio;

  if (usaXfade(cfg, nomes.length)) {
    const { duracao_seg: d, efeito_xfade: ef } = cfg.transicao;
    entradas = nomes.flatMap((n) => ['-i', n]);
    const partes = nomes.map((_, i) => `[${i}:v]settb=AVTB,setpts=PTS-STARTPTS[s${i}]`);
    let anterior = '[s0]';
    for (let k = 1; k < nomes.length; k++) {
      partes.push(`${anterior}[s${k}]xfade=transition=${ef}:duration=${d}:offset=${inicios[k].toFixed(4)}[x${k}]`);
      anterior = `[x${k}]`;
    }
    partes.push(`${anterior}${filtroAss},format=yuv420p[v]`);
    filtro = partes.join(';');
    idxAudio = nomes.length;
  } else {
    const lista = nomes.map((n) => `file '${n.replace(/'/g, "'\\''")}'`).join('\n');
    writeFileSync(path.join(trabalho, 'cenas.txt'), lista + '\n', 'utf8');
    entradas = ['-f', 'concat', '-safe', '0', '-i', 'cenas.txt'];
    filtro = `[0:v]${filtroAss},format=yuv420p[v]`;
    idxAudio = 1;
  }

  await ffmpeg([
    ...entradas, '-i', path.basename(audio),
    '-filter_complex', filtro,
    '-map', '[v]', '-map', `${idxAudio}:a`,
    '-c:v', 'libx264', '-preset', cfg.video.preset, '-crf', String(cfg.video.crf),
    '-maxrate', cfg.video.maxrate, '-bufsize', cfg.video.bufsize,
    '-pix_fmt', 'yuv420p', '-r', String(cfg.video.fps), '-profile:v', 'high',
    '-c:a', 'aac', '-b:a', cfg.video.audio_bitrate, '-ar', '48000',
    '-t', duracaoTotal.toFixed(3), '-movflags', '+faststart',
    saida,
  ], { cwd: trabalho });
}

/**
 * Verifica o final.mp4: resolução, fps, codecs e se o áudio está contínuo
 * (sem buracos nos timestamps). Lança erro se algo estiver errado.
 */
export async function validarFinal(arquivo, duracaoEsperada, cfg) {
  const info = await infoVideo(arquivo);
  const v = info.streams.find((s) => s.codec_type === 'video');
  const a = info.streams.find((s) => s.codec_type === 'audio');
  const problemas = [];
  if (!v || v.codec_name !== 'h264') problemas.push('vídeo não é H.264');
  if (v && (v.width !== cfg.video.largura || v.height !== cfg.video.altura)) problemas.push(`resolução ${v.width}x${v.height}`);
  if (!a || a.codec_name !== 'aac') problemas.push('áudio ausente ou não é AAC');

  if (a) {
    const { stdout } = await executar('ffprobe', ['-v', 'error', '-select_streams', 'a',
      '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', arquivo]);
    const pts = stdout.trim().split(/\r?\n/).map(Number).filter(Number.isFinite);
    let maiorBuraco = 0;
    for (let i = 1; i < pts.length; i++) maiorBuraco = Math.max(maiorBuraco, pts[i] - pts[i - 1]);
    const esperado = (duracaoEsperada * 48000) / 1024;
    if (maiorBuraco > 0.05) problemas.push(`áudio com buraco de ${maiorBuraco.toFixed(2)}s`);
    if (pts.length < esperado * 0.97) problemas.push(`áudio incompleto (${pts.length} de ~${Math.round(esperado)} pacotes)`);
  }
  if (problemas.length) throw new Error(`final.mp4 reprovado na verificação: ${problemas.join('; ')}`);
}
