// DOWNLOADS do modo por link: fotos e vídeos. Vídeo em streaming (.m3u8 / HLS) é baixado pelo ffmpeg; todo vídeo
// baixado é conferido no ffprobe (abre? tem vídeo? duração parecida com a esperada?) antes de virar clipe.
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ffmpeg, infoVideo } from '../exec.js';

const ehHls = (url) => /\.m3u8(\?|$)/i.test(String(url)) || /mpegurl/i.test(String(url));

/** Baixa um arquivo (gravação atômica). */
export async function baixarArquivo(url, destino, { buscar = fetch, tempoMs = 120000 } = {}) {
  mkdirSync(path.dirname(destino), { recursive: true });
  const r = await buscar(url, { signal: AbortSignal.timeout(tempoMs), headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) throw new Error(`download falhou (HTTP ${r.status})`);
  const tmp = `${destino}.baixando`;
  await pipeline(Readable.fromWeb(r.body), createWriteStream(tmp));
  renameSync(tmp, destino);
  return destino;
}

/**
 * Confere um vídeo baixado: abre no ffprobe, tem faixa de vídeo e, se `duracaoEsperada` vier, a duração bate
 * (±1 s ou ±10 %). Retorna { duracao, largura, altura } ou lança erro claro.
 */
export async function conferirVideo(arquivo, { duracaoEsperada = null } = {}) {
  if (!existsSync(arquivo) || statSync(arquivo).size < 1024) throw new Error('vídeo baixado vazio');
  let info;
  try { info = await infoVideo(arquivo); } catch (e) { throw new Error(`vídeo baixado não abre (${e.message.split(/\r?\n/)[0]})`); }
  const v = info.streams.find((s) => s.codec_type === 'video');
  if (!v) throw new Error('arquivo baixado não tem vídeo');
  const duracao = Number(info.format?.duration ?? v.duration ?? 0);
  if (!(duracao > 0.3)) throw new Error('vídeo baixado sem duração');
  if (duracaoEsperada && Math.abs(duracao - duracaoEsperada) > Math.max(1, duracaoEsperada * 0.1)) {
    throw new Error(`vídeo baixado com ${duracao.toFixed(1)} s (esperado ~${duracaoEsperada} s): incompleto`);
  }
  const rot = Math.abs(Number(v.tags?.rotate ?? v.side_data_list?.find((d) => d.rotation != null)?.rotation ?? 0)) % 180 === 90;
  return { duracao: Math.round(duracao * 100) / 100, largura: rot ? v.height : v.width, altura: rot ? v.width : v.height };
}

/** Baixa um vídeo (comum ou HLS) para `destino` (.mp4) e confere. Retorna { arquivo, duracao, largura, altura }. */
export async function baixarVideo(url, destino, { duracaoEsperada = null, buscar = fetch } = {}) {
  mkdirSync(path.dirname(destino), { recursive: true });
  const tmp = `${destino}.baixando.mp4`;
  try {
    if (ehHls(url)) {
      // HLS: o ffmpeg junta os pedaços sem recomprimir
      await ffmpeg([...(/^https?:/i.test(url) ? ['-user_agent', 'Mozilla/5.0'] : []), '-i', url, '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-movflags', '+faststart', tmp]);
    } else {
      await baixarArquivo(url, tmp, { buscar });
    }
    const info = await conferirVideo(tmp, { duracaoEsperada });
    renameSync(tmp, destino);
    return { arquivo: destino, ...info };
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}
