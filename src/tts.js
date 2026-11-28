// Narração com edge-tts (python -m edge_tts) + leitura do SRT de tempos.
import { readFileSync, existsSync } from 'node:fs';
import { executar, ffmpeg, duracaoMidia } from './exec.js';

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function paraSegundos(t) {
  const m = t.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!m) return 0;
  return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 10 ** m[4].length;
}

/** Lê um SRT e devolve [{ini, fim, texto}] em segundos. */
export function lerSrt(conteudo) {
  const blocos = conteudo.replace(/^﻿/, '').replace(/\r/g, '').split(/\n\s*\n/);
  const cues = [];
  for (const b of blocos) {
    const linhas = b.split('\n').filter((l) => l.trim() !== '');
    const iTempo = linhas.findIndex((l) => l.includes('-->'));
    if (iTempo < 0) continue;
    const [a, z] = linhas[iTempo].split('-->');
    const texto = linhas.slice(iTempo + 1).join(' ').trim();
    if (texto) cues.push({ ini: paraSegundos(a), fim: paraSegundos(z), texto });
  }
  return cues;
}

/**
 * Gera a narração de uma cena.
 * Retorna { audio, duracao, cues } – cues com tempos relativos ao início do áudio.
 */
export async function gerarNarracao({ texto, voz, velocidade, mp3, srt, wavSilencio, duracaoSilencio, config, log }) {
  const limpo = (texto ?? '').replace(/\s+/g, ' ').trim();

  if (!limpo) {
    // Cena sem narração: áudio de silêncio com duração fixa.
    await ffmpeg(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', String(duracaoSilencio), wavSilencio]);
    return { audio: wavSilencio, duracao: duracaoSilencio, cues: [] };
  }

  const args = ['-m', 'edge_tts', `--voice=${voz}`, `--text=${limpo}`, '--write-media', mp3, '--write-subtitles', srt];
  if (velocidade) args.push(`--rate=${velocidade}`);

  let ultimoErro;
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    try {
      await executar(config.python, args);
      if (!existsSync(mp3)) throw new Error('edge-tts não gerou o mp3');
      ultimoErro = null;
      break;
    } catch (e) {
      ultimoErro = e;
      const linha = e.message.split('\n').map((l) => l.trim()).filter(Boolean).pop() ?? 'erro desconhecido';
      log?.aviso(`edge-tts falhou (tentativa ${tentativa}/3): ${linha}`);
      await espera(1500 * tentativa);
    }
  }
  if (ultimoErro) throw new Error(`Falha na narração: ${ultimoErro.message}`);

  const total = await duracaoMidia(mp3);
  // A voz termina com ~0,75 s de silêncio: em vídeos curtos isso deixa o ritmo lento.
  // A duração informada passa a ser o fim da fala + uma cauda curta (a junção corta o resto).
  const duracao = config.narracao?.cortar_silencio_final === false ? total : await fimDaFala(mp3, total, config.narracao?.cauda_seg ?? 0.12);
  let cues = existsSync(srt) ? lerSrt(readFileSync(srt, 'utf8')) : [];
  if (cues.length === 0) cues = [{ ini: 0, fim: duracao, texto: limpo }];
  cues = cues.map((c) => ({ ...c, fim: Math.min(c.fim, duracao) }));
  return { audio: mp3, duracao, cues };
}

/** Fim da fala (início do silêncio final) + cauda, em segundos. */
async function fimDaFala(arquivo, total, cauda) {
  try {
    const { stderr } = await executar('ffmpeg', ['-hide_banner', '-nostdin', '-i', arquivo, '-af', 'silencedetect=n=-45dB:d=0.15', '-f', 'null', '-']);
    const inicios = [...stderr.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]));
    const fins = [...stderr.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
    const ultimoInicio = inicios.at(-1);
    // silêncio final = começou e não terminou antes do fim do arquivo
    const terminaEmSilencio = ultimoInicio != null && (fins.length < inicios.length || fins.at(-1) >= total - 0.05);
    if (!terminaEmSilencio || ultimoInicio < 0.3) return total;
    return Math.min(total, ultimoInicio + cauda);
  } catch {
    return total;
  }
}
