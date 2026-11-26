// Executa o Claude Code em modo não interativo (claude -p) para "gerar roteiros do dia".
// Permissões mínimas: ler o projeto, escrever/editar só em saida/, e rodar só o validar.js.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { RAIZ } from './config.js';

export const FERRAMENTAS_PERMITIDAS = [
  'Read',
  'Glob',
  'Grep',
  'Write(saida/**)',
  'Edit(saida/**)',
  'Bash(node src/validar.js:*)',
];

/**
 * Onde está o claude? 1) config.json → claude.caminho  2) PATH  3) extensão do VS Code (mais nova).
 * Retorna o caminho ou null.
 */
export function localizarClaude(cfg) {
  const configurado = cfg?.claude?.caminho;
  if (configurado && existsSync(configurado)) return configurado;

  const noPath = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { encoding: 'utf8' });
  const primeiro = noPath.status === 0 ? noPath.stdout.split(/\r?\n/).find((l) => l.trim()) : null;
  if (primeiro && existsSync(primeiro.trim())) return primeiro.trim();

  const pastaExt = path.join(os.homedir(), '.vscode', 'extensions');
  if (existsSync(pastaExt)) {
    const candidatos = readdirSync(pastaExt)
      .filter((n) => n.startsWith('anthropic.claude-code-'))
      .map((n) => path.join(pastaExt, n, 'resources', 'native-binary', process.platform === 'win32' ? 'claude.exe' : 'claude'))
      .filter((p) => existsSync(p))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    if (candidatos[0]) return candidatos[0];
  }
  return null;
}

/** Transforma uma linha do stream-json em texto legível para o log (ou null para ignorar). */
export function descreverEvento(ev) {
  if (ev.type === 'system' && ev.subtype === 'init') return `Claude iniciado (modelo ${ev.model ?? '?'})`;
  if (ev.type === 'assistant') {
    return (ev.message?.content ?? []).map((c) => {
      if (c.type === 'text' && c.text?.trim()) return c.text.trim();
      if (c.type === 'tool_use') {
        const i = c.input ?? {};
        const alvo = i.file_path ?? i.path ?? i.pattern ?? i.command ?? '';
        return `→ ${c.name}${alvo ? `: ${String(alvo).replace(RAIZ, '.')}` : ''}`;
      }
      return null;
    }).filter(Boolean).join('\n') || null;
  }
  if (ev.type === 'user') {
    const erros = (ev.message?.content ?? []).filter((c) => c.type === 'tool_result' && c.is_error);
    return erros.length ? erros.map((e) => `  ✘ ${String(typeof e.content === 'string' ? e.content : JSON.stringify(e.content)).slice(0, 300)}`).join('\n') : null;
  }
  if (ev.type === 'result') {
    const custo = ev.total_cost_usd != null ? ` · custo ~US$ ${ev.total_cost_usd.toFixed(3)}` : '';
    return `${ev.is_error ? '✘ Terminou com erro' : '✔ Terminou'} (${Math.round((ev.duration_ms ?? 0) / 1000)}s${custo})`;
  }
  return null;
}

/**
 * Roda `claude -p <pedido>` na raiz do projeto (para carregar o CLAUDE.md).
 * aoLinha(texto) recebe o andamento. Retorna { ok, codigo, resultado }.
 */
export function executarClaude({ cfg, pedido, aoLinha = () => {} }) {
  const exe = localizarClaude(cfg);
  if (!exe) {
    return Promise.reject(new Error('Claude Code não encontrado. Instale a CLI ou defina "claude.caminho" no config.json.'));
  }
  const args = [
    '-p', pedido,
    '--output-format', 'stream-json', '--verbose',
    '--permission-mode', 'default',
    '--allowedTools', ...FERRAMENTAS_PERMITIDAS,
  ];
  return new Promise((resolve, reject) => {
    const proc = spawn(exe, args, { cwd: RAIZ, windowsHide: true, env: process.env });
    let resto = '';
    let resultado = null;
    let erroTxt = '';
    proc.stdout.on('data', (d) => {
      resto += d.toString('utf8');
      const linhas = resto.split('\n');
      resto = linhas.pop();
      for (const l of linhas) {
        if (!l.trim()) continue;
        try {
          const ev = JSON.parse(l);
          if (ev.type === 'result') resultado = ev;
          const txt = descreverEvento(ev);
          if (txt) aoLinha(txt);
        } catch {
          aoLinha(l);
        }
      }
    });
    proc.stderr.on('data', (d) => { erroTxt += d.toString('utf8'); });
    proc.on('error', reject);
    proc.on('close', (codigo) => {
      if (erroTxt.trim()) aoLinha(erroTxt.trim().split('\n').slice(-5).join('\n'));
      resolve({ ok: codigo === 0 && !resultado?.is_error, codigo, resultado: resultado?.result ?? null });
    });
  });
}
