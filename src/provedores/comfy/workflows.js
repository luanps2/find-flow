// Monta os workflows do ComfyUI a partir de comfy/mapa.json (qual nó/campo recebe
// prompt, imagem, tamanho, seed…). Para trocar de workflow, basta atualizar o mapa.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { RAIZ } from '../../config.js';

const ARQ_MAPA = path.join(RAIZ, 'comfy', 'mapa.json');

export function carregarMapa() {
  try {
    return JSON.parse(readFileSync(ARQ_MAPA, 'utf8'));
  } catch (e) {
    throw new Error(`comfy/mapa.json inválido ou ausente: ${e.message}`);
  }
}

function carregarWorkflow(def) {
  try {
    return JSON.parse(readFileSync(path.join(RAIZ, def.arquivo), 'utf8'));
  } catch (e) {
    throw new Error(`Workflow ${def.arquivo} inválido ou ausente: ${e.message}`);
  }
}

/** Seed aleatória dentro do limite seguro do ComfyUI. */
export const novaSeed = () => randomInt(1, 2 ** 47);

function definir(wf, alvo, valor) {
  for (const a of [].concat(alvo ?? [])) {
    const no = wf[a.no];
    if (!no) throw new Error(`mapa.json: o nó ${a.no} não existe no workflow`);
    no.inputs[a.campo] = valor;
  }
}

/** Acrescenta termos ao prompt negativo do workflow (mapa.json → negativo: { no, campo, acrescentar }). */
function acrescentarNegativo(wf, neg) {
  if (!neg?.no || !wf[neg.no]) return;
  const campo = neg.campo ?? 'text';
  const atual = String(wf[neg.no].inputs?.[campo] ?? '');
  const extra = neg.acrescentar ?? '';
  if (extra && !atual.includes(extra)) wf[neg.no].inputs[campo] = atual ? `${atual}, ${extra}` : extra;
}

function base(def) {
  const wf = carregarWorkflow(def);
  for (const id of def.remover_nos ?? []) delete wf[id];
  // remove ligações que apontem para nós removidos (evita "nó não encontrado")
  for (const no of Object.values(wf)) {
    for (const [k, v] of Object.entries(no.inputs ?? {})) {
      if (Array.isArray(v) && typeof v[0] === 'string' && !wf[v[0]]) delete no.inputs[k];
    }
  }
  return wf;
}

/**
 * Workflow de IMAGEM (storyboard).
 * fotos: valores de LoadImage já enviados ("findflow/x.png"); a 1ª é a principal (image_1).
 */
export function workflowImagem({ fotos, prompt, largura, altura, seed = novaSeed(), refine = null, negativoExtra = null }) {
  const mapa = carregarMapa();
  const def = mapa.imagem;
  const wf = base(def);
  if (!fotos?.length) throw new Error('nenhuma foto de referência');
  definir(wf, def.imagem_principal, fotos[0]);
  // fotos extras: um LoadImage novo para cada, ligado nos campos image_{n}
  fotos.slice(1).forEach((foto, i) => {
    const n = i + 2;
    const id = `findflow_foto_${n}`;
    wf[id] = { class_type: 'LoadImage', inputs: { image: foto }, _meta: { title: `Foto ${n} (FindFlow)` } };
    for (const l of def.imagens_extras?.ligar_em ?? []) {
      const campo = l.campo.replace('{n-1}', String(n - 1)).replace('{n}', String(n));
      if (wf[l.no]) wf[l.no].inputs[campo] = [id, 0];
    }
  });
  definir(wf, def.prompt, prompt);
  acrescentarNegativo(wf, def.negativo);
  if (negativoExtra) acrescentarNegativo(wf, { ...def.negativo, acrescentar: negativoExtra });
  definir(wf, def.refine, refine ?? def.refine?.padrao ?? false);
  if (def.tamanho_personalizado) definir(wf, def.tamanho_personalizado, def.tamanho_personalizado.valor ?? true);
  definir(wf, def.largura, largura);
  definir(wf, def.altura, altura);
  definir(wf, def.seed, seed);
  return { workflow: wf, seed, no_saida: def.saida?.no };
}

/**
 * Workflow de VÍDEO (image-to-video). imagem: valor de LoadImage já enviado.
 * modelo: 'wan' (Wan 2.2 + Lightning, padrão desde o A/B de 2026-11-30) | 'ltx' (LTX-2.3).
 */
export function workflowVideo({ imagem, prompt, largura, altura, duracao, fps, seed = novaSeed(), modelo = 'ltx' }) {
  const mapa = carregarMapa();
  const def = modelo === 'wan' ? mapa.video_wan : mapa.video;
  if (!def) throw new Error(`mapa.json sem o workflow de vídeo "${modelo}"`);
  const wf = base(def);
  definir(wf, def.imagem_principal, imagem);
  definir(wf, def.prompt, prompt);
  definir(wf, def.largura, largura);
  definir(wf, def.altura, altura);
  // LTX: segundos inteiros; Wan: segundos com casas (quadros = segundos × fps + 1)
  definir(wf, def.duracao_seg, modelo === 'wan' ? Math.max(1, Math.round(duracao * 10) / 10) : Math.max(1, Math.round(duracao)));
  if (def.lightning) definir(wf, def.lightning, def.lightning.padrao ?? true);
  definir(wf, def.fps, fps);
  if (def.melhorar_prompt) definir(wf, def.melhorar_prompt, def.melhorar_prompt.padrao ?? false);
  // prompt negativo: acrescenta "sem texto" ao que o workflow já tem (o LTX às vezes escreve legendas na tela)
  acrescentarNegativo(wf, def.negativo);
  definir(wf, def.seed, seed);
  return { workflow: wf, seed, no_saida: def.saida?.no };
}

/**
 * Workflow de VÍDEO first/last frame (Parte C1, LTX-2.3 FLF2V): o clipe começa em `imagem` e termina em `imagemFinal`
 * (valores de LoadImage já enviados). forca: peso das duas guias (0–1; padrão do template 0,7).
 */
export function workflowVideoFLF({ imagem, imagemFinal, prompt, largura, altura, duracao, fps, forca = null, seed = novaSeed(), modelo = 'ltx' }) {
  const def = modelo === 'wan' ? carregarMapa().video_flf_wan : carregarMapa().video_flf;
  if (!def) throw new Error(`mapa.json sem o workflow first/last frame (${modelo})`);
  const wf = base(def);
  definir(wf, def.imagem_principal, imagem);
  definir(wf, def.imagem_final, imagemFinal);
  definir(wf, def.prompt, prompt);
  definir(wf, def.largura, largura);
  definir(wf, def.altura, altura);
  if (def.quadros) definir(wf, def.quadros, Math.round(duracao * fps) + 1);
  else definir(wf, def.duracao_seg, Math.max(1, Math.round(duracao)));
  definir(wf, def.fps, fps);
  if (forca != null) definir(wf, def.forca_guias, forca);
  acrescentarNegativo(wf, def.negativo);
  definir(wf, def.seed, seed);
  return { workflow: wf, seed, no_saida: def.saida?.no };
}

/**
 * Workflow de FALA NA CÂMERA (C2, LTX-2.3 IA2V): imagem da cena + áudio (valores já enviados) → a pessoa fala com
 * a boca sincronizada. duracao em segundos (com casas), igual à duração da cena.
 */
export function workflowFala({ imagem, audio, prompt, largura, altura, duracao, fps = 25, seed = novaSeed() }) {
  const def = carregarMapa().fala;
  if (!def) throw new Error('mapa.json sem o workflow de fala (fala)');
  const wf = base(def);
  definir(wf, def.imagem_principal, imagem);
  definir(wf, def.audio, audio);
  definir(wf, def.prompt, prompt);
  if (def.melhorar_prompt) definir(wf, def.melhorar_prompt, def.melhorar_prompt.padrao ?? false);
  definir(wf, def.largura, largura);
  definir(wf, def.altura, altura);
  definir(wf, def.duracao_seg, Math.round(duracao * 100) / 100);
  definir(wf, def.fps, fps);
  acrescentarNegativo(wf, def.negativo);
  definir(wf, def.seed, seed);
  return { workflow: wf, seed, no_saida: def.saida?.no };
}

/** Workflow de MÚSICA (ACE-Step 1.5): trilha instrumental no estilo pedido, na duração do vídeo. */
export function workflowMusica({ tags, bpm, tom = 'C major', duracao, seed = novaSeed() }) {
  const mapa = carregarMapa();
  const def = mapa.musica;
  if (!def) throw new Error('mapa.json sem o workflow de música');
  const wf = base(def);
  definir(wf, def.tags, tags);
  definir(wf, def.letra, def.letra?.valor ?? '[Instrumental]');
  definir(wf, def.bpm, bpm);
  definir(wf, def.tom, tom);
  definir(wf, def.duracao_seg, Math.round(duracao * 10) / 10);
  definir(wf, def.seed, seed);
  return { workflow: wf, seed, no_saida: def.saida?.no };
}
