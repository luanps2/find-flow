// FALA NA CÂMERA (Parte C2): nas cenas de gancho, prova e CTA dos formatos com pessoa, a modelo FALA a narração
// olhando para a câmera, com a boca sincronizada (LTX-2.3 IA2V: imagem da cena + o NOSSO áudio edge-tts).
// O trecho de áudio de cada cena é tirado do MESMO plano da montagem (de/ate da narração, atempo, duração da cena),
// então a boca bate com o que toca no vídeo final. Cache: clipes/fala/<versao>_cena<N>.mp4 + .json (a chave muda se
// a imagem, o trecho ou a duração mudarem). Sem ComfyUI ou com falha: a cena fica com o clipe normal (nunca trava).
// O ID-LoRA (fala gerada pelo próprio LTX imitando uma voz) foi avaliado e descartado: perderíamos o texto exato,
// a voz do edge-tts e os tempos das legendas.
import { existsSync, mkdirSync, statSync, writeFileSync, unlinkSync, renameSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { RAIZ } from './config.js';
import { executar, ffmpeg } from './exec.js';
import { lerJson } from './dados.js';
import { estadoComfy, enviarImagem, executarWorkflow, baixarSaida, apagarDoComfy, SUBPASTA_UPLOAD } from './provedores/comfy/cliente.js';
import { workflowFala } from './provedores/comfy/workflows.js';
import { registrarTempo } from './tempos.js';

export const PAPEIS_FALA = ['gancho', 'prova', 'cta'];
const FORMATOS_COM_PESSOA = ['pessoa', 'ugc_pov'];

/** A fala na câmera está ligada para este roteiro? (config comfy.video.fala.ativa + formato com pessoa) */
export function falaAtiva(roteiro, cfg) {
  const f = cfg.comfy?.video?.fala;
  return !!f?.ativa && FORMATOS_COM_PESSOA.includes(roteiro?.formato);
}

/** Papéis em que a pessoa fala (config comfy.video.fala.papeis; padrão gancho, prova e CTA). */
export const papeisFala = (cfg) => (Array.isArray(cfg.comfy?.video?.fala?.papeis) ? cfg.comfy.video.fala.papeis : PAPEIS_FALA);

/**
 * Rosto grande o bastante para a boca aparecer? (YuNet na imagem da cena; altura do rosto ≥ minimo da imagem)
 * Devolve { ok, altura } — altura relativa do maior rosto (0–1).
 */
export async function rostoParaFala(imagem, cfg, minimo = Number(cfg.comfy?.video?.fala?.rosto_minimo) || 0.14) {
  const modelo = path.join(RAIZ, 'assets', 'modelos-visao', 'face_detection_yunet_2023mar.onnx');
  if (!existsSync(modelo) || !existsSync(imagem)) return { ok: false, altura: 0 };
  const pedido = path.join(path.dirname(imagem), `_rosto_${path.basename(imagem)}.json`);
  writeFileSync(pedido, JSON.stringify({ modelo, cenas: [{ video: imagem, duracao: 1 }] }), 'utf8');
  try {
    const { stdout } = await executar(cfg.python, [path.join(RAIZ, 'scripts', 'edicao', 'rostos.py'), pedido]);
    const caixas = JSON.parse(stdout.trim().split(/\r?\n/).pop())[0] ?? [];
    const { stdout: dim } = await executar('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=height', '-of', 'csv=p=0', imagem]);
    const h = Number(dim.trim()) || 1792;
    // a caixa do rostos.py foi ampliada (testa/queixo: 1,5× a altura do rosto) → volta à altura do rosto
    const altura = Math.max(0, ...caixas.map((c) => (c[3] - c[1]) / 1.5 / h));
    return { ok: altura >= minimo, altura: Math.round(altura * 1000) / 1000 };
  } catch {
    return { ok: false, altura: 0 };
  } finally {
    try { unlinkSync(pedido); } catch { /* já apagado */ }
  }
}

/**
 * Gancho do formato "pessoa" com fala ligada e rosto pequeno demais para a boca sincronizar → refazer com close
 * forte (até `maxTentativas`; depois o gancho fica sem fala). Retorna o número da imagem do gancho ou null.
 */
export function ganchoPrecisaClose({ roteiro, cfg, rosto, tentativa = 1, maxTentativas = 2 }) {
  if (roteiro?.formato !== 'pessoa' || !falaAtiva(roteiro, cfg) || !papeisFala(cfg).includes('gancho')) return null;
  if (rosto?.ok || tentativa > maxTentativas) return null;
  const n = (roteiro.storyboard ?? []).findIndex((s) => s.papel === 'gancho') + 1;
  return n || null;
}

/** Prompt do IA2V: a pessoa fala com a câmera, natural, câmera de celular. */
export function promptFala(item = {}, roteiro = {}) {
  const pessoa = String(roteiro.perfil_en ?? '').trim() || 'the person';
  const cena = String(item.prompt_imagem ?? '').trim();
  return [
    `Handheld smartphone video. ${pessoa.replace(/\.?$/, '')} looks into the camera and talks naturally and warmly,`,
    'lips moving in sync with the speech, natural blinking, small head movements and hand gestures, relaxed breathing.',
    cena ? `Scene: ${cena.replace(/\.?$/, '.')}` : null,
    'The clothes and the product keep exactly the same shape and colors. Realistic skin, real physics, continuous motion;',
    'no text, no captions, no music.',
  ].filter(Boolean).join(' ');
}

/** Trecho da narração de UMA cena, igual ao da mixagem: [de, ate] com atempo, completado com silêncio até a duração. */
export async function cortarTrechoFala({ wav, cenaPlano, atempo, saida }) {
  const { de, ate } = cenaPlano.audio;
  await ffmpeg(['-ss', (de).toFixed(3), '-to', (ate).toFixed(3), '-i', wav,
    '-af', `aresample=48000,aformat=channel_layouts=mono${atempo !== 1 ? `,atempo=${atempo}` : ''},apad=whole_dur=${cenaPlano.duracao.toFixed(3)}`,
    '-t', cenaPlano.duracao.toFixed(3), '-c:a', 'pcm_s16le', saida]);
  return saida;
}

const chaveFala = ({ imagem, wav, cenaPlano, atempo }) => createHash('sha1').update(JSON.stringify([
  path.basename(imagem), Math.round(statSync(imagem).mtimeMs), statSync(wav).size,
  cenaPlano.audio.de, cenaPlano.audio.ate, atempo, cenaPlano.duracao,
])).digest('hex').slice(0, 16);

/**
 * Garante o clipe falado de UMA cena de UMA versão. Devolve o caminho do mp4 (sem áudio — a voz é a da mixagem)
 * ou null (sem ComfyUI, falhou ou fala desligada).
 */
export async function garantirClipeFala({ pasta, versaoId, numeroImagem, imagem, item, roteiro, wav, cenaPlano, atempo, cfg, log }) {
  const dir = path.join(pasta, 'clipes', 'fala');
  mkdirSync(dir, { recursive: true });
  const base = path.join(dir, `${versaoId}_cena${numeroImagem}`);
  const chave = chaveFala({ imagem, wav, cenaPlano, atempo });
  const meta = lerJson(`${base}.json`);
  if (meta?.chave === chave && existsSync(`${base}.mp4`)) return `${base}.mp4`;
  const st = await estadoComfy(cfg);
  if (!st.online) return null;
  const audio = `${base}.wav`;
  const nomeImg = `${path.basename(pasta)}_${versaoId}_fala${numeroImagem}${path.extname(imagem)}`;
  const nomeAud = `${path.basename(pasta)}_${versaoId}_fala${numeroImagem}.wav`;
  const bruto = `${base}.bruto.mp4`;
  try {
    await cortarTrechoFala({ wav, cenaPlano, atempo, saida: audio });
    const img = await enviarImagem(cfg, imagem, nomeImg);
    const aud = await enviarImagem(cfg, audio, nomeAud);
    const [largura, altura] = cfg.comfy.video.fala?.resolucao ?? [576, 1024];
    const { workflow, no_saida, seed } = workflowFala({ imagem: img, audio: aud, prompt: promptFala(item, roteiro), largura, altura, duracao: cenaPlano.duracao, fps: 25 });
    const r = await executarWorkflow(cfg, workflow, { tipo: 'video' });
    const s = r.saidas.find((x) => x.no === no_saida) ?? r.saidas.at(-1);
    await baixarSaida(cfg, s, bruto);
    apagarDoComfy(cfg, s);
    await ffmpeg(['-i', bruto, '-an', '-c:v', 'copy', '-movflags', '+faststart', `${base}.tmp.mp4`]);
    renameSync(`${base}.tmp.mp4`, `${base}.mp4`);
    unlinkSync(bruto);
    writeFileSync(`${base}.json`, JSON.stringify({ chave, seed, segundos: r.segundos, duracao: cenaPlano.duracao, quando: new Date().toISOString() }, null, 2), 'utf8');
    registrarTempo('fala', r.segundos, { largura, altura, duracao: cenaPlano.duracao });
    log?.info(`[${versaoId}] Fala na câmera: cena da imagem ${numeroImagem} (${r.segundos}s, seed ${seed})`);
    return `${base}.mp4`;
  } catch (e) {
    log?.aviso(`[${versaoId}] Fala na câmera da imagem ${numeroImagem} falhou: ${e.message.split(/\r?\n/)[0]} — fica o clipe normal`);
    if (existsSync(bruto)) unlinkSync(bruto);
    return null;
  } finally {
    apagarDoComfy(cfg, { filename: nomeImg, subfolder: SUBPASTA_UPLOAD, type: 'input' });
    apagarDoComfy(cfg, { filename: nomeAud, subfolder: SUBPASTA_UPLOAD, type: 'input' });
  }
}
