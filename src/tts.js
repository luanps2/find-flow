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

  const duracao = await duracaoMidia(mp3);
  let cues = existsSync(srt) ? lerSrt(readFileSync(srt, 'utf8')) : [];
  if (cues.length === 0) cues = [{ ini: 0, fim: duracao, texto: limpo }];
  return { audio: mp3, duracao, cues };
}
