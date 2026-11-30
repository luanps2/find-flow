// VOZ da narração: edge-tts (Microsoft, pt-BR) — a única aprovada pelo usuário em 2026-11-30.
// (Qwen3-TTS e Kokoro foram testados em 2026-11-29 e reprovados: soam como português de Portugal.)
//   - Com pessoa no vídeo: a voz da folha de modelo (modelos.json → "voz_edge"), a mesma nas versões.
//   - Sem pessoa: Francisca (config voz.padrao).
// A narração INTEIRA de cada versão sai numa única passada (tom mais natural) e os tempos de cada palavra vêm do
// faster-whisper (legenda karaokê + corte das cenas no ponto certo da fala), no C:\FindFlow\ia-venv.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { RAIZ } from './config.js';
import { executar, ffmpeg, duracaoMidia } from './exec.js';
import { acharFolha } from './modelos.js';

const SCRIPT_TEMPOS = path.join(RAIZ, 'scripts', 'voz', 'tempos.py');
export const VOZES_EDGE = ['pt-BR-FranciscaNeural', 'pt-BR-AntonioNeural', 'pt-BR-ThalitaMultilingualNeural'];

const pythonIa = (cfg) => cfg.voz?.python ?? 'C:/FindFlow/ia-venv/Scripts/python.exe';
const modelosIa = (cfg) => cfg.voz?.modelos ?? 'C:/FindFlow/ia-modelos';
export const temIaLocal = (cfg) => existsSync(pythonIa(cfg));

/** "pt-BR-FranciscaNeural" → "Francisca" (nome curto para a tela). */
export const nomeEdge = (v) => String(v).replace(/^pt-BR-/, '').replace(/(Multilingual)?Neural$/, '');

/**
 * Voz da versão: a da folha de modelo (pessoa no vídeo) ou a padrão (Francisca). A mesma em todas as versões,
 * porque é a mesma pessoa. Retorna { voz, folha, rotulo }.
 */
export function escolherVoz(roteiro, _indiceVersao, cfg) {
  const folha = roteiro?.formato !== 'produto' && roteiro?.folha ? acharFolha(cfg, roteiro.folha) : null;
  const padrao = cfg.voz?.padrao ?? 'pt-BR-FranciscaNeural';
  const daFolha = folha?.voz_edge || (folha?.genero === 'homem' ? cfg.voz?.masculina ?? 'pt-BR-AntonioNeural' : null);
  const voz = VOZES_EDGE.includes(daFolha) ? daFolha : padrao;
  return { voz, folha: folha?.nome ?? null, rotulo: `Microsoft · ${nomeEdge(voz)}` };
}

/** Narração pelo edge-tts (texto inteiro de uma vez) → wav 48 kHz mono. */
export async function narrarEdge({ texto, voz, saida, cfg }) {
  const mp3 = saida.replace(/\.wav$/i, '.edge.mp3');
  const args = ['-m', 'edge_tts', `--voice=${voz}`, `--text=${texto}`, '--write-media', mp3];
  if (cfg.velocidade_fala) args.push(`--rate=${cfg.velocidade_fala}`);
  let erro;
  for (let t = 1; t <= 3; t++) {
    try {
      await executar(cfg.python, args);
      erro = null;
      break;
    } catch (e) {
      erro = e;
      await new Promise((r) => setTimeout(r, 1500 * t));
    }
  }
  if (erro) throw new Error(`edge-tts: ${erro.message.split('\n').pop()}`);
  await ffmpeg(['-i', mp3, '-ar', '48000', '-ac', '1', saida]);
  return saida;
}

const textoNarracao = (versao) => (versao.cenas ?? []).map((c) => String(c.narracao ?? '').trim()).filter(Boolean).join(' ');

/**
 * Gera as narrações de TODAS as versões de um produto. itens: [{ versao, indice, saida }].
 * Retorna { [id]: { wav, escolha } }.
 */
export async function narrarVersoes({ roteiro, itens, cfg }) {
  const out = {};
  for (const it of itens) {
    const escolha = escolherVoz(roteiro, it.indice, cfg);
    await narrarEdge({ texto: textoNarracao(it.versao) || '...', voz: escolha.voz, saida: it.saida, cfg });
    out[it.versao.id] = { wav: it.saida, escolha };
  }
  return out;
}

/**
 * Tempos de cada palavra (faster-whisper). Sem o ambiente local: divide o tempo da fala pelo nº de letras.
 * Retorna { palavras: [{ ini, fim, texto }], duracao, fonte: 'whisper'|'proporcional' }.
 */
export async function temposDaFala({ wav, texto, cfg, log }) {
  const json = wav.replace(/\.wav$/i, '.tempos.json');
  if (temIaLocal(cfg) && cfg.voz?.whisper !== false) {
    const esperado = wav.replace(/\.wav$/i, '.texto.txt');
    writeFileSync(esperado, texto, 'utf8');
    try {
      const env = { HF_HOME: path.join(modelosIa(cfg), 'hf'), FINDFLOW_MODELOS: modelosIa(cfg), HF_HUB_OFFLINE: '1' };
      await executar(pythonIa(cfg), [SCRIPT_TEMPOS, wav, json, esperado], { env });
      const d = JSON.parse(readFileSync(json, 'utf8'));
      if (d.palavras?.length) return { ...d, fonte: 'whisper' };
    } catch (e) {
      log?.aviso(`Tempos da fala (faster-whisper): ${e.message.split('\n').pop()} — usando a divisão proporcional`);
    }
  }
  const duracao = await duracaoMidia(wav);
  return { palavras: temposProporcionais(texto, 0.1, Math.max(0.5, duracao - 0.25)), duracao, fonte: 'proporcional' };
}

/** Tempos estimados pelo nº de letras de cada palavra (reserva sem Whisper). */
export function temposProporcionais(texto, ini, fim) {
  const ws = String(texto).split(/\s+/).filter(Boolean);
  const pesos = ws.map((w) => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, '').length) + (/[.,!?;:]$/.test(w) ? 3 : 0));
  const total = pesos.reduce((s, p) => s + p, 0) || 1;
  let t = ini;
  return ws.map((w, i) => {
    const d = ((fim - ini) * pesos[i]) / total;
    const p = { ini: t, fim: t + d * 0.92, texto: w };
    t += d;
    return p;
  });
}
