// VOZ da narração (passo 5.8): a narração INTEIRA de cada versão numa única passada (tom natural, conversado),
// e os tempos de cada palavra pelo faster-whisper (legenda karaokê + corte das cenas no ponto certo da fala).
// Motores (config voz.motor):
//   "qwen"   Qwen3-TTS 1.7B: voz fixa por perfil (folha de modelo) criada uma vez com o VoiceDesign e salva em
//            assets/vozes/<perfil>.wav; depois sempre reutilizada por clonagem (modelo Base) → a voz é sempre a mesma.
//   "kokoro" Kokoro-82M (pf_dora / pm_alex).
//   "edge"   edge-tts (Microsoft, online) — também é a reserva se o motor local falhar.
// Roda na GPU em sequência (o ComfyUI é descarregado antes; nunca junto com o LTX).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { RAIZ } from './config.js';
import { executar, ffmpeg, duracaoMidia } from './exec.js';
import { acharFolha } from './modelos.js';
import { liberarVram } from './provedores/comfy/cliente.js';

const SCRIPT_VOZ = path.join(RAIZ, 'scripts', 'voz', 'voz.py');
const SCRIPT_TEMPOS = path.join(RAIZ, 'scripts', 'voz', 'tempos.py');
/** Frase gravada em cada voz de referência (a clonagem precisa do texto exato do áudio). */
export const TEXTO_REFERENCIA = 'Oi, tudo bem? Hoje vou te mostrar um achadinho muito prático, que facilita demais o dia a dia, sem complicação nenhuma.';
/** Vozes padrão (sem pessoa visível): uma feminina e uma masculina. */
export const VOZES_PADRAO = {
  'padrao-feminina': { genero: 'mulher', voz_en: 'A Brazilian Portuguese woman around thirty, warm friendly mid voice, natural relaxed conversational UGC tone, clear diction, native Brazilian accent from São Paulo' },
  'padrao-masculina': { genero: 'homem', voz_en: 'A Brazilian Portuguese man around thirty, warm friendly mid-low voice, natural relaxed conversational UGC tone, clear diction, native Brazilian accent from São Paulo' },
};
const TOM = 'Speaks naturally and casually, like showing something useful to a friend in a phone video; relaxed conversational tone, not like a radio ad, short natural pauses between sentences.';

export const pastaVozes = (cfg) => path.resolve(RAIZ, cfg.voz?.pasta_vozes ?? 'assets/vozes');
const pythonIa = (cfg) => cfg.voz?.python ?? 'C:/FindFlow/ia-venv/Scripts/python.exe';
const modelosIa = (cfg) => cfg.voz?.modelos ?? 'C:/FindFlow/ia-modelos';
export const temIaLocal = (cfg) => existsSync(pythonIa(cfg));

/**
 * Qual voz cada versão usa. Com pessoa (folha): a voz do perfil em todas as versões (é a mesma pessoa).
 * Sem pessoa: v1 feminina, v2 masculina (alterna).
 * Retorna { motor, perfil, genero, rotulo, edge, kokoro }.
 */
export function escolherVoz(roteiro, indiceVersao, cfg) {
  const motor = ['qwen', 'kokoro', 'edge'].includes(cfg.voz?.motor) ? cfg.voz.motor : 'edge';
  const folha = roteiro.formato !== 'produto' && roteiro.folha ? acharFolha(cfg, roteiro.folha) : null;
  let perfil;
  let genero;
  if (folha) {
    perfil = folha.nome;
    genero = folha.genero ?? 'mulher';
  } else {
    genero = indiceVersao % 2 === 0 ? 'mulher' : 'homem';
    perfil = genero === 'mulher' ? 'padrao-feminina' : 'padrao-masculina';
  }
  const fem = genero !== 'homem';
  const edge = fem ? (cfg.voz?.edge?.feminina ?? 'pt-BR-FranciscaNeural') : (cfg.voz?.edge?.masculina ?? 'pt-BR-AntonioNeural');
  const kokoro = fem ? (cfg.voz?.kokoro?.feminina ?? 'pf_dora') : (cfg.voz?.kokoro?.masculina ?? 'pm_alex');
  const rotulo = motor === 'qwen' ? `Voz própria · ${perfil}` : motor === 'kokoro' ? `Kokoro · ${nomeKokoro(kokoro)}` : `Microsoft · ${nomeEdge(edge)}`;
  return { motor, perfil, genero, edge, kokoro, folha: folha?.nome ?? null, rotulo };
}

/** "pt-BR-FranciscaNeural" → "Francisca"; "pf_dora" → "Dora" (nomes curtos para a tela). */
export const nomeEdge = (v) => String(v).replace(/^pt-BR-/, '').replace(/(Multilingual)?Neural$/, '');
export const nomeKokoro = (v) => { const n = String(v).split('_').pop(); return n.charAt(0).toUpperCase() + n.slice(1); };

/** Descrição da voz de um perfil (modelos.json → voz_en; perfis padrão no código). */
function descricaoVoz(cfg, perfil) {
  if (VOZES_PADRAO[perfil]) return VOZES_PADRAO[perfil].voz_en;
  const f = acharFolha(cfg, perfil);
  return f?.voz_en || (f?.genero === 'homem' ? VOZES_PADRAO['padrao-masculina'].voz_en : VOZES_PADRAO['padrao-feminina'].voz_en);
}

/** Arquivo da voz de referência de um perfil (assets/vozes/<perfil>.wav). */
export const arquivoVoz = (cfg, perfil) => path.join(pastaVozes(cfg), `${perfil}.wav`);

const textoNarracao = (versao) => (versao.cenas ?? []).map((c) => String(c.narracao ?? '').trim()).filter(Boolean).join(' ');

async function rodarPython(cfg, script, args) {
  const env = { HF_HOME: path.join(modelosIa(cfg), 'hf'), FINDFLOW_MODELOS: modelosIa(cfg), HF_HUB_OFFLINE: '1' };
  return executar(pythonIa(cfg), [script, ...args], { env });
}

/** Narração pelo edge-tts (texto inteiro de uma vez) → wav. */
async function narrarEdge({ texto, voz, saida, cfg }) {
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

/**
 * Gera as narrações de TODAS as versões de um produto (1 processo Python para o motor local).
 * itens: [{ versao, indice, saida }]. Cria as vozes de referência que faltarem (VoiceDesign, uma vez por perfil).
 * Retorna { [id]: { wav, escolha (voz usada), reserva (true se caiu no edge) } }.
 */
export async function narrarVersoes({ roteiro, itens, cfg, log }) {
  const out = {};
  const escolhas = itens.map((it) => ({ ...it, texto: textoNarracao(it.versao), escolha: escolherVoz(roteiro, it.indice, cfg) }));
  const locais = escolhas.filter((e) => e.escolha.motor !== 'edge' && e.texto);
  if (locais.length && temIaLocal(cfg)) {
    await liberarVram(cfg); // a voz usa a GPU: o ComfyUI (imagens/clipes) já terminou e é descarregado
    const tarefas = [];
    const pasta = pastaVozes(cfg);
    mkdirSync(pasta, { recursive: true });
    for (const e of locais.filter((x) => x.escolha.motor === 'qwen')) {
      const ref = arquivoVoz(cfg, e.escolha.perfil);
      if (!existsSync(ref) && !tarefas.some((t) => t.saida === ref)) {
        log?.info(`Voz: criando a voz fixa "${e.escolha.perfil}" (VoiceDesign, uma vez)`);
        tarefas.push({ motor: 'qwen-design', texto: TEXTO_REFERENCIA, instrucao: `${descricaoVoz(cfg, e.escolha.perfil)}. ${TOM}`, saida: ref });
      }
    }
    for (const e of locais) {
      if (e.escolha.motor === 'qwen') {
        tarefas.push({ motor: 'qwen-clone', texto: e.texto, ref_audio: arquivoVoz(cfg, e.escolha.perfil), ref_texto: TEXTO_REFERENCIA, saida: e.saida });
      } else {
        tarefas.push({ motor: 'kokoro', texto: e.texto, voz: e.escolha.kokoro, velocidade: cfg.voz?.kokoro?.velocidade ?? 1.0, saida: e.saida });
      }
    }
    const arqPedido = path.join(path.dirname(locais[0].saida), 'voz_pedido.json');
    writeFileSync(arqPedido, JSON.stringify({ modelos: modelosIa(cfg), tarefas }, null, 2), 'utf8');
    try {
      const { stdout } = await rodarPython(cfg, SCRIPT_VOZ, [arqPedido]);
      for (const l of stdout.split(/\r?\n/).filter((x) => x.trim().startsWith('{'))) {
        const r = JSON.parse(l);
        if (!r.ok) log?.aviso(`Voz: ${path.basename(r.saida)} — ${r.erro}`);
      }
    } catch (e) {
      log?.aviso(`Voz local falhou: ${e.message.split('\n').slice(-2).join(' ')} — usando o edge-tts`);
    }
  } else if (locais.length) {
    log?.aviso(`Voz local indisponível (${pythonIa(cfg)} não existe) — usando o edge-tts`);
  }
  for (const e of escolhas) {
    let reserva = false;
    if (!existsSync(e.saida) || e.escolha.motor === 'edge') {
      reserva = e.escolha.motor !== 'edge';
      await narrarEdge({ texto: e.texto || '...', voz: e.escolha.edge, saida: e.saida, cfg });
    }
    const usada = reserva ? { ...e.escolha, motor: 'edge', rotulo: `Microsoft · ${nomeEdge(e.escolha.edge)} (reserva)` } : e.escolha;
    out[e.versao.id] = { wav: e.saida, escolha: usada, reserva };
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
      await rodarPython(cfg, SCRIPT_TEMPOS, [wav, json, esperado]);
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
