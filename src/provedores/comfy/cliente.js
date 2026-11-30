// Cliente do ComfyUI local (http://127.0.0.1:8188).
//  - estado (/system_stats): online, GPU, VRAM livre
//  - garantir: se não estiver rodando, abre o run_nvidia_gpu.bat (opcional) e espera ficar pronto
//  - enviar imagem (/upload/image) → executar workflow (/prompt + WebSocket /ws, com
//    reserva por /history) → baixar resultado (/view) → apagar a cópia da pasta output
//  - FILA ÚNICA: a GPU processa um job por vez (mesmo com vários produtos/pedidos ao mesmo tempo)
import { createWriteStream, existsSync, readFileSync, unlinkSync, renameSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { esperar } from '../../dados.js';

const ID_CLIENTE = `findflow-${randomUUID()}`;
export const SUBPASTA_UPLOAD = 'findflow';

const base = (cfg) => String(cfg.comfy.url).replace(/\/+$/, '');

// ------------------------------------------------------------------ estado
/** { online, versao, gpu, vram_livre_gb, vram_total_gb, ram_livre_gb } ou { online: false, erro } */
export async function estadoComfy(cfg, { timeoutMs = 3000 } = {}) {
  try {
    const r = await fetch(`${base(cfg)}/system_stats`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return { online: false, erro: `HTTP ${r.status}` };
    const s = await r.json();
    const gpu = s.devices?.find((d) => d.type === 'cuda') ?? s.devices?.[0] ?? {};
    const gb = (b) => Math.round((Number(b) || 0) / 1073741824 * 10) / 10;
    return {
      online: true,
      versao: s.system?.comfyui_version ?? '?',
      gpu: String(gpu.name ?? '').replace(/^cuda:\d+\s*/, '').replace(/\s*:\s*\w+$/, ''),
      vram_livre_gb: gb(gpu.vram_free),
      vram_total_gb: gb(gpu.vram_total),
      ram_livre_gb: gb(s.system?.ram_free),
    };
  } catch (e) {
    return { online: false, erro: e.name === 'TimeoutError' ? 'não respondeu' : 'não está rodando' };
  }
}

/** Caminho do .bat configurado (ou null se não existir). */
export function caminhoBat(cfg) {
  const p = cfg.comfy.pasta ? path.resolve(cfg.comfy.pasta, cfg.comfy.bat || 'run_nvidia_gpu.bat') : null;
  return p && existsSync(p) ? p : null;
}

let iniciando = null;
/**
 * Garante o ComfyUI no ar. Se estiver fora e auto_iniciar = true, abre o .bat numa
 * janela própria (continua rodando depois que o FindFlow termina) e espera ficar pronto.
 * Retorna o estado (online ou não).
 */
export async function garantirComfy(cfg, { aoLinha = () => {} } = {}) {
  let st = await estadoComfy(cfg);
  if (st.online || !cfg.comfy.auto_iniciar) return st;
  const bat = caminhoBat(cfg);
  if (!bat) return { online: false, erro: `não está rodando (e o .bat não foi encontrado em ${cfg.comfy.pasta})` };
  if (!iniciando) {
    iniciando = (async () => {
      aoLinha('Iniciando o ComfyUI…');
      // "start" abre uma janela separada e desacoplada; /min para não atrapalhar
      spawn('cmd.exe', ['/c', 'start', '"ComfyUI"', '/min', 'cmd', '/c', path.basename(bat)], {
        cwd: path.dirname(bat), detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true,
      }).unref();
      const limite = Date.now() + (cfg.comfy.iniciar_espera_seg ?? 240) * 1000;
      while (Date.now() < limite) {
        await esperar(3000);
        const s = await estadoComfy(cfg);
        if (s.online) {
          aoLinha(`ComfyUI pronto (${s.gpu}, ${s.vram_livre_gb} GB de VRAM livre)`);
          return s;
        }
      }
      return { online: false, erro: 'não ficou pronto a tempo' };
    })().finally(() => { iniciando = null; });
  }
  st = await iniciando;
  return st;
}

// ------------------------------------------------------------------ upload / download
/** Envia uma imagem para a pasta input/findflow do ComfyUI. Retorna o valor para o LoadImage ("findflow/x.png"). */
export async function enviarImagem(cfg, arquivo, nome = path.basename(arquivo)) {
  const form = new FormData();
  form.append('image', new Blob([readFileSync(arquivo)]), nome);
  form.append('subfolder', SUBPASTA_UPLOAD);
  form.append('type', 'input');
  form.append('overwrite', 'true');
  const r = await fetch(`${base(cfg)}/upload/image`, { method: 'POST', body: form, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`ComfyUI recusou o envio da imagem (HTTP ${r.status})`);
  const j = await r.json();
  return j.subfolder ? `${j.subfolder}/${j.name}` : j.name;
}

/** Baixa um arquivo gerado ({ filename, subfolder, type }) para `destino` (gravação atômica). */
export async function baixarSaida(cfg, saida, destino) {
  const q = new URLSearchParams({ filename: saida.filename, subfolder: saida.subfolder ?? '', type: saida.type ?? 'output' });
  const r = await fetch(`${base(cfg)}/view?${q}`, { signal: AbortSignal.timeout(300000) });
  if (!r.ok) throw new Error(`não consegui baixar ${saida.filename} do ComfyUI (HTTP ${r.status})`);
  const tmp = `${destino}.baixando`;
  await pipeline(Readable.fromWeb(r.body), createWriteStream(tmp));
  renameSync(tmp, destino);
  return destino;
}

/**
 * Apaga do disco do ComfyUI um arquivo que o FindFlow já baixou (pasta output) ou enviou (input/findflow),
 * para o C: não lotar. Só apaga dentro das pastas output/ e input/findflow/ do ComfyUI.
 */
export function apagarDoComfy(cfg, { filename, subfolder = '', type = 'output' }) {
  if (!cfg.comfy.limpar_saidas || !cfg.comfy.pasta) return false;
  const raiz = path.resolve(cfg.comfy.pasta, 'ComfyUI', type === 'input' ? 'input' : 'output');
  const alvo = path.resolve(raiz, subfolder, filename);
  if (!alvo.startsWith(raiz + path.sep)) return false;
  if (type === 'input' && !alvo.startsWith(path.join(raiz, SUBPASTA_UPLOAD) + path.sep)) return false;
  try {
    if (existsSync(alvo)) unlinkSync(alvo);
    return true;
  } catch {
    return false; // arquivo em uso: fica para a próxima limpeza
  }
}

/**
 * Descarrega os modelos do ComfyUI e libera a VRAM (antes da voz, que também usa a GPU).
 * Nunca roda durante um trabalho do ComfyUI: a esteira chama entre as etapas. Sem ComfyUI: não faz nada.
 */
export async function liberarVram(cfg) {
  try {
    const r = await fetch(`${base(cfg)}/free`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unload_models: true, free_memory: true }), signal: AbortSignal.timeout(5000),
    });
    if (r.ok) await new Promise((res) => setTimeout(res, 2500)); // o ComfyUI descarrega no próximo ciclo
    return r.ok;
  } catch {
    return false;
  }
}

export async function interromper(cfg) {
  try {
    await fetch(`${base(cfg)}/interrupt`, { method: 'POST', signal: AbortSignal.timeout(5000) });
  } catch { /* já parou */ }
}

// ------------------------------------------------------------------ execução
/** Saídas de arquivo de um item do /history (imagens, vídeos — o formato varia por nó). */
function saidasDoHistorico(item) {
  const out = [];
  for (const [no, saidas] of Object.entries(item?.outputs ?? {})) {
    for (const lista of Object.values(saidas)) {
      if (!Array.isArray(lista)) continue;
      for (const x of lista) if (x && typeof x === 'object' && x.filename) out.push({ no, filename: x.filename, subfolder: x.subfolder ?? '', type: x.type ?? 'output' });
    }
  }
  return out;
}

async function historico(cfg, idPrompt) {
  const r = await fetch(`${base(cfg)}/history/${idPrompt}`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) return null;
  return (await r.json())?.[idPrompt] ?? null;
}

/** Uma execução (sem fila, sem novas tentativas). */
async function executarUmaVez(cfg, workflow, { timeoutSeg, aoProgresso }) {
  // WebSocket primeiro (para não perder as mensagens do início); se falhar, só o polling
  let ws = null;
  const eventos = { executados: [], cache: [], progresso: null, fim: false, erro: null };
  let idPrompt = null;
  try {
    ws = new WebSocket(`${base(cfg).replace(/^http/, 'ws')}/ws?clientId=${encodeURIComponent(ID_CLIENTE)}`);
    await new Promise((ok, falha) => {
      const t = setTimeout(() => falha(new Error('ws')), 5000);
      ws.onopen = () => { clearTimeout(t); ok(); };
      ws.onerror = () => { clearTimeout(t); falha(new Error('ws')); };
    });
    ws.onmessage = (m) => {
      if (typeof m.data !== 'string') return; // prévias binárias
      let msg;
      try { msg = JSON.parse(m.data); } catch { return; }
      const d = msg.data ?? {};
      if (idPrompt && d.prompt_id && d.prompt_id !== idPrompt) return;
      if (msg.type === 'executing' && d.node) eventos.executados.push(d.node);
      if (msg.type === 'executing' && d.node === null && d.prompt_id === idPrompt) eventos.fim = true;
      if (msg.type === 'execution_success') eventos.fim = true;
      if (msg.type === 'execution_cached') eventos.cache.push(...(d.nodes ?? []));
      if (msg.type === 'progress') {
        eventos.progresso = { valor: d.value, max: d.max, no: d.node };
        aoProgresso?.({ valor: d.value, max: d.max, no: d.node });
      }
      if (msg.type === 'execution_error') eventos.erro = `${d.node_type ?? 'nó'} ${d.node_id ?? ''}: ${d.exception_message ?? 'erro'}`.trim();
      if (msg.type === 'execution_interrupted') eventos.erro = 'execução interrompida';
    };
  } catch {
    try { ws?.close(); } catch { /* */ }
    ws = null;
  }

  try {
    const r = await fetch(`${base(cfg)}/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: workflow, client_id: ID_CLIENTE }),
      signal: AbortSignal.timeout(30000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) {
      const nos = Object.entries(j.node_errors ?? {}).map(([id, e]) => `${id}: ${(e.errors ?? []).map((x) => x.details || x.message).join(', ')}`).join(' | ');
      const e = new Error(`ComfyUI recusou o workflow: ${j.error?.message ?? `HTTP ${r.status}`}${nos ? ` (${nos})` : ''}`);
      e.semRepetir = true; // workflow inválido: tentar de novo não adianta
      throw e;
    }
    idPrompt = j.prompt_id;

    const inicio = Date.now();
    const limite = inicio + timeoutSeg * 1000;
    let ultimaConsulta = 0;
    for (;;) {
      if (eventos.erro) throw new Error(eventos.erro);
      // pelo ws (rápido) ou a cada 3 s pelo histórico (reserva)
      if (eventos.fim || !ws || Date.now() - ultimaConsulta > 3000) {
        ultimaConsulta = Date.now();
        const h = await historico(cfg, idPrompt).catch(() => null);
        if (h?.status?.status_str === 'error') {
          const msg = h.status.messages?.find((x) => x[0] === 'execution_error')?.[1];
          throw new Error(msg ? `${msg.node_type} ${msg.node_id}: ${msg.exception_message}` : 'o ComfyUI terminou com erro');
        }
        if (h?.status?.completed || (h && Object.keys(h.outputs ?? {}).length && eventos.fim)) {
          return {
            prompt_id: idPrompt,
            saidas: saidasDoHistorico(h),
            executados: [...new Set(eventos.executados)],
            cache: eventos.cache,
            segundos: Math.round((Date.now() - inicio) / 100) / 10,
          };
        }
      }
      if (Date.now() > limite) {
        await interromper(cfg);
        throw new Error(`tempo esgotado (${timeoutSeg} s) — job interrompido`);
      }
      await esperar(ws ? 300 : 1000);
    }
  } finally {
    try { ws?.close(); } catch { /* */ }
  }
}

// fila única da GPU
let fila = Promise.resolve();

/**
 * Executa um workflow (formato API) na fila única da GPU.
 * tipo: "imagem" | "video" (define o timeout). Até `cfg.comfy.tentativas` tentativas.
 * Retorna { prompt_id, saidas: [{ no, filename, subfolder, type }], executados, segundos, tentativas }.
 */
export function executarWorkflow(cfg, workflow, { tipo = 'imagem', aoProgresso, aoLinha = () => {} } = {}) {
  const timeoutSeg = cfg.comfy.timeouts_seg?.[tipo] ?? 600;
  const maxTentativas = Math.max(1, cfg.comfy.tentativas ?? 2);
  const job = async () => {
    let ultimo;
    for (let t = 1; t <= maxTentativas; t++) {
      try {
        const r = await executarUmaVez(cfg, workflow, { timeoutSeg, aoProgresso });
        return { ...r, tentativas: t };
      } catch (e) {
        ultimo = e;
        if (e.semRepetir || t === maxTentativas) break;
        aoLinha(`ComfyUI: ${e.message} — tentando de novo (${t + 1}/${maxTentativas})`);
        await esperar(3000);
      }
    }
    throw ultimo;
  };
  const resultado = fila.then(job, job);
  fila = resultado.catch(() => {});
  return resultado;
}
