// Coisas do Windows usadas pela interface: abrir a pasta no Explorer (com o arquivo selecionado) e ler a GPU real.
import { spawn, execFile } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * Argumentos do explorer.exe para mostrar `alvo`: arquivo → abre a pasta com ele selecionado (/select,"…");
 * pasta → abre a pasta. O caminho vai SEMPRE com barras do Windows (com "/" o Explorer abre "Documentos").
 */
export function argumentosExplorer(alvo) {
  const p = path.win32.normalize(String(alvo).replace(/\//g, '\\'));
  const ehPasta = existsSync(p) && statSync(p).isDirectory();
  return ehPasta ? [`"${p}"`] : [`/select,"${p}"`];
}

/** Abre o Explorer no arquivo (selecionado) ou na pasta. Lança erro humano se não existir. */
export function abrirNoExplorer(alvo) {
  if (!alvo || !existsSync(alvo)) throw new Error('Não achei este arquivo. Se ele está no HD externo, conecte o HD e tente de novo.');
  if (process.platform !== 'win32') throw new Error('Abrir pasta só funciona no Windows.');
  const filho = spawn('explorer.exe', argumentosExplorer(alvo), { detached: true, stdio: 'ignore', windowsVerbatimArguments: true });
  filho.on('error', () => {});
  filho.unref();
  return { ok: true };
}

let gpuCache = { em: 0, valor: null };
/**
 * Placa de vídeo real pelo nvidia-smi: { nome, memoria_total_gb, memoria_usada_gb, memoria_livre_gb, uso_pct } ou null.
 * Guardado por 10 s (a tela pergunta a cada poucos segundos).
 */
export function lerGpu({ cacheMs = 10000 } = {}) {
  if (Date.now() - gpuCache.em < cacheMs) return Promise.resolve(gpuCache.valor);
  return new Promise((resolve) => {
    execFile('nvidia-smi', ['--query-gpu=name,memory.total,memory.used,utilization.gpu', '--format=csv,noheader,nounits'],
      { windowsHide: true, timeout: 5000 }, (erro, saida) => {
        let valor = null;
        if (!erro) valor = interpretarNvidiaSmi(saida);
        gpuCache = { em: Date.now(), valor };
        resolve(valor);
      });
  });
}

/** "NVIDIA GeForce RTX 5070, 12227, 8719, 3" → { nome: "RTX 5070", ... } (só a 1ª placa). */
export function interpretarNvidiaSmi(texto) {
  const linha = String(texto ?? '').split(/\r?\n/).find((l) => l.trim());
  if (!linha) return null;
  const [nome, total, usada, uso] = linha.split(',').map((x) => x.trim());
  const gb = (mb) => Math.round((Number(mb) / 1024) * 10) / 10;
  if (!nome || !Number(total)) return null;
  return {
    nome: nome.replace(/^NVIDIA\s+/i, '').replace(/^GeForce\s+/i, ''),
    memoria_total_gb: gb(total),
    memoria_usada_gb: gb(usada),
    memoria_livre_gb: gb(Number(total) - Number(usada)),
    uso_pct: Number(uso) || 0,
  };
}
